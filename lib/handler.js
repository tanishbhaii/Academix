'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { URL } = require('node:url');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(path.join(__dirname, '..', '.env'));
loadEnvFile(path.join(__dirname, '.env'));
if (process.cwd() !== __dirname) loadEnvFile(path.join(process.cwd(), '.env'));

const CONFIG = {
  port: Number(process.env.PORT || 3000),
  origin: (process.env.CONTENT_ORIGIN || 'https://platform.studyparcham.in').replace(/\/+$/, ''),
  basePath: '/' + String(process.env.BASE_PATH || '/study').replace(/^\/+|\/+$/g, ''),
  brandName: process.env.BRAND_NAME || 'Framion Academix',
  byline: process.env.BRAND_BYLINE || 'Created by Tanish Prasad',
  telegramUrl: process.env.TELEGRAM_URL || 'https://t.me/+wwRPTS20B0dlNjNl',
  telegramPopup: process.env.TELEGRAM_POPUP !== 'false',
  popupDelay: Number(process.env.POPUP_DELAY_MS || 1200),
  publicOrigin: (process.env.PUBLIC_ORIGIN || '').replace(/\/+$/, ''),
  brandDir: process.env.BRAND_DIR || path.join(__dirname, '..', 'public', 'brand'),
  legacyBrandName: process.env.LEGACY_BRAND_NAME || 'Study Parcham',
  syncBrandText: process.env.BRAND_TEXT_SYNC !== 'false',
  logRequests: process.env.LOG_REQUESTS !== 'false',
  requestTimeout: Number(process.env.REQUEST_TIMEOUT_MS || 45000),
  directMedia: process.env.DIRECT_MEDIA === 'true',
  mediaPattern: /\.(mp4|m3u8|m4s|ts|pdf|zip|mp3|webm|mkv)$/i,
};

const ORIGIN = new URL(CONFIG.origin);
const ORIGIN_ORIGIN = ORIGIN.origin;
const ORIGIN_HOST = ORIGIN.host;

function assetUrl(file) {
  return (CONFIG.publicOrigin || '') + '/brand/' + file;
}

const LOGO_URL = assetUrl('framion-logo.webp');

const MIME = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
};

const BRAND_ASSET_SOURCES = {
  '/favicon.ico': ['framion-mark-192', 'framion-mark', 'framion-logo', 'logo'],
  '/icon.png': ['framion-mark-192', 'framion-mark', 'framion-logo', 'logo'],
  '/icon.svg': ['framion-mark', 'framion-logo', 'logo'],
  '/apple-icon.png': ['framion-mark-192', 'framion-mark', 'framion-logo', 'logo'],
  '/apple-touch-icon.png': ['framion-mark-192', 'framion-mark', 'framion-logo', 'logo'],
  '/logo.png': ['framion-logo', 'framion-mark', 'logo'],
};

const BRAND_EXTS = ['.webp', '.png', '.jpg', '.jpeg', '.avif', '.svg', '.ico'];
const ASSET_CACHE_TTL = 3000;

let assetCache = new Map();
let assetCacheAt = 0;

function refreshAssetCache() {
  assetCache = new Map();
  assetCacheAt = Date.now();
  if (!fs.existsSync(CONFIG.brandDir)) return;

  for (const [assetPath, bases] of Object.entries(BRAND_ASSET_SOURCES)) {
    for (const base of bases) {
      let found = null;
      for (const ext of BRAND_EXTS) {
        const full = path.join(CONFIG.brandDir, base + ext);
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          found = full;
          break;
        }
      }
      if (found) {
        assetCache.set(assetPath, found);
        break;
      }
    }
  }
}

function lookupBrandAsset(pathname) {
  if (Date.now() - assetCacheAt > ASSET_CACHE_TTL) refreshAssetCache();
  const mapped = assetCache.get(pathname);
  if (mapped) return mapped;

  if (pathname.startsWith('/brand/')) {
    const name = path.basename(pathname);
    if (!name || name.includes('\0') || name.startsWith('.')) return null;
    const full = path.join(CONFIG.brandDir, name);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
  }
  return null;
}

function serveLocalFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'public, max-age=300',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

function buildRewriteTable() {
  const pairs = [];
  const add = (from, to) => {
    if (!from || to === undefined || to === null || from === to) return;
    pairs.push([from, to]);
  };

  if (CONFIG.syncBrandText) {
    const legacy = CONFIG.legacyBrandName;
    add(legacy, CONFIG.brandName);
    add(legacy.toUpperCase(), CONFIG.brandName.toUpperCase());
    add(legacy.toLowerCase(), CONFIG.brandName);
    add(legacy.replace(/\s+/g, ''), CONFIG.brandName);
    add('study-parcham-logo.png', 'framion-logo.webp');
    add('https://example.com/framion-logo.webp', LOGO_URL);
  }

  add('https://example.com/study-parcham-logo.png', LOGO_URL);
  add('https://example.com/study-parcham-logo.webp', LOGO_URL);

  const legacyTelegram = (process.env.LEGACY_TELEGRAM_URL || '').trim();
  if (legacyTelegram) add(legacyTelegram, CONFIG.telegramUrl);

  return pairs.sort((a, b) => b[0].length - a[0].length);
}

const REWRITE_TABLE = buildRewriteTable();

function rewriteText(input) {
  let out = input;
  for (let i = 0; i < REWRITE_TABLE.length; i++) {
    const [from, to] = REWRITE_TABLE[i];
    if (out.indexOf(from) !== -1) out = out.split(from).join(to);
  }
  return out;
}

const UI_CSS = `
header button:has(svg.lucide-chevron-left){display:none!important}
#fx-brand{display:flex;align-items:center;gap:10px;margin-right:4px}
#fx-brand .fx-logo{height:40px;width:40px;border-radius:11px;object-fit:cover;box-shadow:0 2px 10px rgba(37,99,235,.35)}
#fx-brand .fx-txt{display:flex;flex-direction:column;line-height:1.2;min-width:0}
#fx-brand .fx-name{font-size:15px;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}
#fx-brand .fx-by{font-size:10.5px;font-weight:500;opacity:.6;white-space:nowrap}
@media (max-width:520px){
  #fx-brand{gap:8px}
  #fx-brand .fx-logo{height:34px;width:34px;border-radius:9px}
  #fx-brand .fx-name{font-size:13.5px;max-width:40vw}
  #fx-brand .fx-by{font-size:9.5px}
}
#fx-pop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;
  padding:18px;background:rgba(3,6,18,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
  opacity:0;pointer-events:none;transition:opacity .22s ease}
#fx-pop.on{opacity:1;pointer-events:auto}
#fx-pop .fx-card{position:relative;width:100%;max-width:340px;border-radius:20px;padding:24px 20px 18px;
  text-align:center;background:linear-gradient(165deg,#101a33 0%,#070b17 78%);
  border:1px solid rgba(120,160,255,.22);box-shadow:0 26px 70px rgba(0,0,0,.6);
  transform:translateY(14px) scale(.97);transition:transform .24s ease;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#fx-pop.on .fx-card{transform:translateY(0) scale(1)}
#fx-pop .fx-x{position:absolute;top:8px;right:10px;width:30px;height:30px;border:0;border-radius:50%;
  background:rgba(255,255,255,.06);color:#cfd8f5;font-size:17px;line-height:1;cursor:pointer}
#fx-pop .fx-mark{width:58px;height:58px;border-radius:16px;object-fit:cover;margin:0 auto 12px;display:block;
  box-shadow:0 8px 24px rgba(37,99,235,.45)}
#fx-pop h3{margin:0 0 6px;font-size:17px;font-weight:700;color:#f2f5ff;letter-spacing:-.01em}
#fx-pop p{margin:0 0 16px;font-size:12.5px;line-height:1.55;color:#9fadd4}
#fx-pop .fx-join{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;
  padding:12px 16px;border-radius:12px;background:linear-gradient(135deg,#2aabee,#229ed9);color:#fff;
  font-size:14px;font-weight:700;text-decoration:none;box-shadow:0 10px 24px rgba(34,158,217,.35)}
#fx-pop .fx-later{display:block;width:100%;margin-top:8px;padding:9px;border:0;background:transparent;
  color:#8a97bd;font-size:12px;font-weight:600;cursor:pointer}
`;


// This stylesheet is injected only on the platform directory (/study and the
// default / route). All selectors are namespaced so course/player pages retain
// their upstream styles and colour system.
const STUDY_CSS = `
html.fxs-dark{color-scheme:dark}
html.fxs-light{color-scheme:light}
html.fxs-dark body.fxs-study-page{background:#070b16!important;color:#eef3ff!important}
html.fxs-light body.fxs-study-page{background:#f4f7ff!important;color:#111a2d!important}
body.fxs-study-page{min-height:100vh;position:relative;isolation:isolate;overflow-x:hidden}
body.fxs-study-page:before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;
  background:radial-gradient(ellipse at 12% 8%,rgba(92,77,255,.22),transparent 34%),
  radial-gradient(ellipse at 88% 22%,rgba(0,204,255,.14),transparent 32%),
  radial-gradient(ellipse at 52% 100%,rgba(255,91,163,.10),transparent 42%)}
html.fxs-light body.fxs-study-page:before{background:radial-gradient(ellipse at 12% 8%,rgba(111,91,255,.13),transparent 34%),
  radial-gradient(ellipse at 88% 22%,rgba(0,174,219,.11),transparent 32%),
  radial-gradient(ellipse at 52% 100%,rgba(255,126,164,.08),transparent 42%)}
body.fxs-study-page header{background:rgba(8,13,27,.78)!important;border-bottom:1px solid rgba(151,170,220,.16)!important;
  box-shadow:0 8px 30px rgba(0,0,0,.16)!important;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
html.fxs-light body.fxs-study-page header{background:rgba(255,255,255,.82)!important;border-bottom-color:rgba(79,99,145,.14)!important}
body.fxs-study-page #fx-brand .fx-name{color:inherit!important;font-weight:800;letter-spacing:-.035em}
body.fxs-study-page #fx-brand .fx-by{opacity:.72}
#fxs-intro{position:relative;isolation:isolate;overflow:hidden;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:24px;align-items:center;
  margin:clamp(18px,3vw,34px) auto 22px;padding:clamp(24px,4vw,48px);max-width:1440px;width:calc(100% - 40px);
  border:1px solid rgba(154,174,235,.22);border-radius:30px;
  background:linear-gradient(118deg,rgba(18,28,55,.96),rgba(18,19,48,.84) 54%,rgba(25,37,69,.72));
  box-shadow:0 24px 80px rgba(0,0,0,.24),inset 0 1px rgba(255,255,255,.08)}
#fxs-intro:before{content:"";position:absolute;inset:-40%;z-index:-1;pointer-events:none;
  background:conic-gradient(from 210deg at 68% 45%,transparent 0 28%,rgba(111,94,255,.22),transparent 48%,rgba(0,211,255,.16),transparent 70%);
  filter:blur(22px);animation:fxs-aura 18s linear infinite}
#fxs-intro:after{content:"";position:absolute;right:-75px;top:-130px;width:330px;height:330px;border-radius:50%;z-index:-1;
  border:1px solid rgba(158,177,255,.22);box-shadow:0 0 0 28px rgba(147,164,255,.035),0 0 0 58px rgba(147,164,255,.025),inset 0 0 70px rgba(112,102,255,.12)}
html.fxs-light #fxs-intro{background:linear-gradient(118deg,rgba(255,255,255,.97),rgba(239,242,255,.94) 54%,rgba(231,247,255,.9));
  border-color:rgba(90,105,170,.18);box-shadow:0 24px 70px rgba(53,73,130,.12),inset 0 1px #fff}
#fxs-intro-copy{min-width:0;position:relative;z-index:1}
#fxs-kicker{display:inline-flex;align-items:center;gap:9px;padding:7px 12px;border:1px solid rgba(157,171,255,.24);border-radius:999px;
  color:#b9c7ff;background:rgba(113,105,255,.11);font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase}
html.fxs-light #fxs-kicker{color:#5144b8;background:rgba(111,91,255,.08)}
#fxs-kicker:before{content:"";width:7px;height:7px;border-radius:50%;background:#7e8cff;box-shadow:0 0 14px #8c8cff}
#fxs-title{margin:17px 0 10px;max-width:760px;font-size:clamp(34px,5vw,62px);line-height:.99;letter-spacing:-.065em;font-weight:850;color:#f6f8ff}
html.fxs-light #fxs-title{color:#111a32}
#fxs-title span{background:linear-gradient(95deg,#a99aff 0%,#66d9ff 48%,#ff9bc8 100%);background-clip:text;-webkit-background-clip:text;color:transparent}
#fxs-description{margin:0;max-width:600px;color:#aab7d5;font-size:clamp(14px,1.5vw,17px);line-height:1.7}
html.fxs-light #fxs-description{color:#586681}
#fxs-signature{margin-top:20px;display:flex;align-items:center;gap:10px;color:#9eabd0;font-size:12px;font-weight:650}
#fxs-signature strong{color:#e7eaff;font-weight:850}
html.fxs-light #fxs-signature{color:#64708b}html.fxs-light #fxs-signature strong{color:#29345b}
#fxs-signature img{width:25px;height:25px;object-fit:cover;border-radius:8px;box-shadow:0 0 18px rgba(110,120,255,.28)}
#fxs-tools{display:flex;align-items:center;gap:10px;justify-content:flex-end;flex-wrap:wrap;position:relative;z-index:2}
#fxs-search-wrap{display:flex;align-items:center;gap:10px;min-width:min(310px,38vw);padding:12px 15px;border:1px solid rgba(169,185,237,.22);border-radius:15px;
  background:rgba(4,9,25,.34);color:#9eacd0;backdrop-filter:blur(12px)}
html.fxs-light #fxs-search-wrap{background:rgba(255,255,255,.72);border-color:rgba(84,104,163,.18);color:#6b7690}
#fxs-search{width:100%;min-width:0;border:0;outline:0;background:transparent;color:#f5f7ff;font:inherit;font-size:13px}
html.fxs-light #fxs-search{color:#1a2440}#fxs-search::placeholder{color:#8795b8}
#fxs-theme{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;padding:0 15px;border-radius:14px;
  border:1px solid rgba(169,185,237,.24);background:rgba(255,255,255,.07);color:#eaf0ff;font-size:12px;font-weight:800;cursor:pointer;
  transition:transform .2s ease,border-color .2s ease,background .2s ease}
html.fxs-light #fxs-theme{background:#fff;color:#263255;border-color:rgba(84,104,163,.2)}
#fxs-theme:hover{transform:translateY(-2px);border-color:rgba(144,139,255,.7)}
#fxs-section-head{display:flex;align-items:end;justify-content:space-between;gap:16px;max-width:1440px;width:calc(100% - 40px);margin:0 auto 14px}
#fxs-section-head h2{margin:0;color:inherit;font-size:clamp(18px,2.2vw,24px);font-weight:820;letter-spacing:-.04em}
#fxs-section-head p{margin:5px 0 0;color:#8997b9;font-size:12px}
html.fxs-light #fxs-section-head p{color:#71809d}
#fxs-count{padding:7px 11px;border:1px solid rgba(143,161,220,.2);border-radius:999px;color:#aab9e8;background:rgba(111,125,205,.09);font-size:11px;font-weight:750}
html.fxs-light #fxs-count{color:#4f5c8a;background:rgba(111,125,205,.07)}
.fxs-platform-grid{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr))!important;gap:clamp(12px,1.7vw,20px)!important;
  max-width:1440px!important;width:calc(100% - 40px)!important;margin:0 auto 48px!important;align-items:stretch!important}
.fxs-platform-grid> :not(.fxs-platform-item){grid-column:1/-1}
.fxs-platform-item{position:relative!important;min-width:0!important;overflow:hidden!important;border-radius:22px!important;
  border:1px solid rgba(144,164,226,.2)!important;background:linear-gradient(145deg,rgba(25,34,63,.88),rgba(14,21,42,.92))!important;
  box-shadow:0 12px 34px rgba(0,0,0,.16),inset 0 1px rgba(255,255,255,.055)!important;
  transition:transform .32s cubic-bezier(.2,.8,.2,1),box-shadow .32s ease,border-color .32s ease!important;transform-style:preserve-3d}
html.fxs-light .fxs-platform-item{background:linear-gradient(145deg,rgba(255,255,255,.98),rgba(239,244,255,.96))!important;
  border-color:rgba(88,109,168,.17)!important;box-shadow:0 12px 32px rgba(54,75,130,.09),inset 0 1px #fff!important}
.fxs-platform-item:before{content:"";position:absolute;inset:0;pointer-events:none;z-index:1;border-radius:inherit;
  background:radial-gradient(360px circle at var(--fxs-x,50%) var(--fxs-y,0%),rgba(131,143,255,.18),transparent 48%);opacity:0;transition:opacity .25s ease}
.fxs-platform-item:hover{transform:translateY(-7px) rotateX(1.2deg)!important;border-color:rgba(142,151,255,.58)!important;
  box-shadow:0 22px 52px rgba(0,0,0,.28),0 0 0 1px rgba(143,139,255,.08),inset 0 1px rgba(255,255,255,.1)!important}
html.fxs-light .fxs-platform-item:hover{box-shadow:0 22px 48px rgba(61,79,148,.16),0 0 0 1px rgba(143,139,255,.1)!important}
.fxs-platform-item:hover:before{opacity:1}
.fxs-platform-card{position:relative!important;display:block!important;width:100%!important;height:100%!important;min-height:190px!important;
  padding:clamp(17px,2vw,24px)!important;color:inherit!important;text-decoration:none!important;isolation:isolate;outline-offset:4px}
.fxs-platform-card img{max-width:100%;height:auto;object-fit:contain;filter:drop-shadow(0 8px 18px rgba(0,0,0,.16));transition:transform .4s cubic-bezier(.2,.8,.2,1),filter .4s ease}
.fxs-platform-item:hover .fxs-platform-card img{transform:translateY(-3px) scale(1.045);filter:drop-shadow(0 13px 22px rgba(0,0,0,.24))}
.fxs-platform-card h2,.fxs-platform-card h3,.fxs-platform-card h4{color:inherit!important;letter-spacing:-.035em}
.fxs-platform-card p{color:#aab7d5}html.fxs-light .fxs-platform-card p{color:#65728f}
.fxs-platform-item[hidden]{display:none!important}
#fxs-empty{display:none;max-width:1440px;width:calc(100% - 40px);margin:20px auto;padding:28px;text-align:center;border:1px dashed rgba(140,157,215,.28);border-radius:18px;color:#9ba9ca}
@keyframes fxs-aura{to{transform:rotate(360deg)}}
@media (max-width:760px){
  #fxs-intro{grid-template-columns:1fr;gap:22px;width:calc(100% - 24px);margin:14px auto 18px;padding:24px 20px;border-radius:24px}
  #fxs-intro:after{width:210px;height:210px;right:-90px;top:-95px}
  #fxs-title{font-size:clamp(36px,10vw,52px)}
  #fxs-tools{justify-content:stretch}
  #fxs-search-wrap{min-width:0;flex:1}
  #fxs-theme{flex:0 0 auto}
  #fxs-section-head,.fxs-platform-grid{width:calc(100% - 24px)!important}
  .fxs-platform-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))!important;gap:12px!important}
  .fxs-platform-card{min-height:160px!important;padding:17px!important}
}
@media (max-width:460px){
  #fxs-intro{padding:21px 17px}
  #fxs-tools{display:grid;grid-template-columns:1fr auto}
  #fxs-search-wrap{grid-column:1/-1}
  .fxs-platform-grid{grid-template-columns:1fr!important}
  #fxs-section-head{align-items:center}
}
@media (prefers-reduced-motion:reduce){
  #fxs-intro:before{animation:none!important}
  .fxs-platform-item,.fxs-platform-card img,#fxs-theme{transition:none!important}
}
`;

function buildInjectedScript() {
  const data = {
    brand: CONFIG.brandName,
    byline: CONFIG.byline,
    telegram: CONFIG.telegramUrl,
    logo: LOGO_URL,
    popup: CONFIG.telegramPopup,
    delay: CONFIG.popupDelay,
  };

  return `
(function(){
  if (window.__FX_UI__) return;
  window.__FX_UI__ = 1;
  var D = ${JSON.stringify(data)};

  function findBackButton(){
    var buttons = document.querySelectorAll('header button');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (b.querySelector('svg.lucide-chevron-left') && /back/i.test(b.textContent || '')) return b;
    }
    return null;
  }

  function mountBrand(){
    if (document.getElementById('fx-brand')) return true;
    var header = document.querySelector('header');
    if (!header) return false;
    var back = findBackButton();
    var host = (back && back.parentElement) || header.firstElementChild;
    if (!host) return false;
    var wrap = document.createElement('div');
    wrap.id = 'fx-brand';
    var img = document.createElement('img');
    img.className = 'fx-logo';
    img.src = D.logo;
    img.alt = D.brand;
    var txt = document.createElement('div');
    txt.className = 'fx-txt';
    var name = document.createElement('div');
    name.className = 'fx-name';
    name.textContent = D.brand;
    var by = document.createElement('div');
    by.className = 'fx-by';
    by.textContent = D.byline;
    txt.appendChild(name);
    txt.appendChild(by);
    wrap.appendChild(img);
    wrap.appendChild(txt);
    host.insertBefore(wrap, host.firstChild);
    return true;
  }

  function hideBack(){
    var back = findBackButton();
    if (back) {
      back.style.display = 'none';
      back.setAttribute('aria-hidden', 'true');
      back.setAttribute('tabindex', '-1');
    }
  }

  function keep(){
    hideBack();
    mountBrand();
  }

  function buildPopup(){
    if (!D.popup || document.getElementById('fx-pop')) return;
    var root = document.createElement('div');
    root.id = 'fx-pop';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.innerHTML =
      '<div class="fx-card">' +
        '<button class="fx-x" type="button" aria-label="Close">\\u00d7</button>' +
        '<img class="fx-mark" src="' + D.logo + '" alt="' + D.brand + '">' +
        '<h3>Join ' + D.brand + ' on Telegram</h3>' +
        '<p>New batches, notes aur updates sabse pehle Telegram par milte hain.</p>' +
        '<a class="fx-join" href="' + D.telegram + '" target="_blank" rel="noopener noreferrer">Join Telegram</a>' +
        '<button class="fx-later" type="button">Maybe later</button>' +
      '</div>';
    document.body.appendChild(root);

    function close(){
      root.classList.remove('on');
      setTimeout(function(){ if (root.parentNode) root.parentNode.removeChild(root); }, 250);
    }
    root.querySelector('.fx-x').addEventListener('click', close);
    root.querySelector('.fx-later').addEventListener('click', close);
    root.addEventListener('click', function(e){ if (e.target === root) close(); });
    document.addEventListener('keydown', function(e){ if (e.key === 'Escape') close(); });

    setTimeout(function(){ root.classList.add('on'); }, 60);
  }

  function start(){
    keep();
    if (D.popup) setTimeout(buildPopup, D.delay);
    try {
      var obs = new MutationObserver(function(){
        if (!document.getElementById('fx-brand')) mountBrand();
        var back = findBackButton();
        if (back && back.style.display !== 'none') hideBack();
      });
      obs.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
  }

  function boot(){
    setTimeout(start, 250);
  }

  if (document.readyState === 'complete') {
    boot();
  } else {
    window.addEventListener('load', boot);
  }
})();
`;
}

function buildStudyScript() {
  return `
(function(){
  if (window.__FXS_STUDY_UI__) return;
  window.__FXS_STUDY_UI__ = true;
  var html = document.documentElement;
  var known = [
    {key:'nexttoppers',label:'Next Toppers'},
    {key:'missionjeet',label:'Mission Jeet'},
    {key:'vibrant',label:'Vibrant Academy'},
    {key:'scienceandfun',label:'Science & Fun'},
    {key:'sway',label:'Sway'},
    {key:'pi',label:'PI'}
  ];
  var candidates = [];

  function visible(el){
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function platformMatch(el){
    var href = el.getAttribute && (el.getAttribute('href') || '');
    var text = (el.innerText || el.textContent || '').trim().replace(/\\s+/g,' ');
    var image = el.querySelector && el.querySelector('img');
    var hay = (href + ' ' + text + ' ' + (image ? image.getAttribute('alt') || '' : '') + ' ' + (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || '') || '')).toLowerCase();
    var compact = hay.replace(/[^a-z0-9]/g,'');
    for (var i=0;i<known.length;i++) {
      if (known[i].key === 'pi') { if (/(^|\\/)pi(\\/|$)/i.test(href) || /^pi$/i.test(text)) return known[i]; }
      else if (compact.indexOf(known[i].key.toLowerCase()) !== -1) return known[i];
    }
    return null;
  }
  function collect(){
    var nodes = document.querySelectorAll('a[href],button,[role="link"],[onclick]');
    var found = [];
    for (var i=0;i<nodes.length;i++) {
      var el = nodes[i];
      var match = platformMatch(el);
      if (!match || !visible(el)) continue;
      // Prefer the actual navigable element; do not replace or clone it.
      if (el.closest('header,nav,[role="navigation"]')) continue;
      if (found.some(function(x){return x.el===el || x.el.contains(el) || el.contains(x.el);})) continue;
      found.push({el:el,match:match});
    }
    return found;
  }
  function commonGrid(items){
    if (items.length < 2) return null;
    var first = items[0].el;
    for (var depth=1;depth<=7;depth++) {
      var ancestor = first;
      for (var d=0;d<depth && ancestor;d++) ancestor=ancestor.parentElement;
      if (!ancestor || ancestor===document.body || ancestor===document.documentElement) continue;
      var branches=[]; var valid=true;
      for (var i=0;i<items.length;i++) {
        var node=items[i].el;
        while(node && node.parentElement!==ancestor) node=node.parentElement;
        if (!node || branches.indexOf(node)!==-1) {valid=false;break;}
        branches.push(node);
      }
      if (valid && branches.length>=2 && ancestor.children.length<=18) return {parent:ancestor,branches:branches};
    }
    return null;
  }
  function makeIntro(count){
    if (document.getElementById('fxs-intro')) return;
    var hero=document.createElement('section'); hero.id='fxs-intro';
    hero.innerHTML='<div id="fxs-intro-copy">'+
      '<div id="fxs-kicker">FRAMION ACADEMIX · LEARNING HUB</div>'+
      '<h1 id="fxs-title">Your next chapter<br><span>starts here.</span></h1>'+
      '<p id="fxs-description">One destination for every classroom, every goal and every possibility. Choose a platform and pick up where your ambition takes you.</p>'+
      '<div id="fxs-signature"><img src="'+${JSON.stringify(LOGO_URL)}+'" alt="Framion Academix"><span>Curated by <strong>Tanish Prasad</strong> · Learn without limits</span></div>'+
      '</div><div id="fxs-tools"><label id="fxs-search-wrap" aria-label="Search learning platforms"><span aria-hidden="true">⌕</span><input id="fxs-search" type="search" placeholder="Find your learning platform…" autocomplete="off"></label>'+
      '<button id="fxs-theme" type="button" aria-label="Switch colour theme"><span class="fxs-theme-icon">☼</span><span class="fxs-theme-label">Light mode</span></button></div>';
    var head=document.createElement('div'); head.id='fxs-section-head';
    head.innerHTML='<div><h2>Explore your platforms</h2><p>Pick the space that matches your next goal.</p></div><span id="fxs-count">'+count+' destinations</span>';
    return {hero:hero,head:head};
  }
  function setupTheme(){
    var saved='dark';
    try { saved=localStorage.getItem('fxs-study-theme') || 'dark'; } catch(e) {}
    function apply(theme){
      html.classList.toggle('fxs-dark',theme==='dark');
      html.classList.toggle('fxs-light',theme==='light');
      document.body.classList.add('fxs-study-page');
      var btn=document.getElementById('fxs-theme');
      if(btn){btn.querySelector('.fxs-theme-icon').textContent=theme==='dark'?'☼':'☾';btn.querySelector('.fxs-theme-label').textContent=theme==='dark'?'Light mode':'Dark mode';btn.setAttribute('aria-pressed',theme==='light'?'true':'false');}
      try { localStorage.setItem('fxs-study-theme',theme); } catch(e) {}
    }
    apply(saved);
    var btn=document.getElementById('fxs-theme');
    if(btn && !btn.__fxsBound){btn.__fxsBound=true;btn.addEventListener('click',function(){apply(html.classList.contains('fxs-dark')?'light':'dark');});}
  }
  function isStudyPath(){return location.pathname==='/' || location.pathname==='/study' || location.pathname==='/study/';}
  function clearStudyUi(){
    if(document.body) document.body.classList.remove('fxs-study-page');
    html.classList.remove('fxs-dark','fxs-light');
    ['fxs-intro','fxs-section-head','fxs-empty'].forEach(function(id){var node=document.getElementById(id);if(node)node.remove();});
    document.querySelectorAll('.fxs-platform-grid,.fxs-platform-item,.fxs-platform-card').forEach(function(node){node.classList.remove('fxs-platform-grid','fxs-platform-item','fxs-platform-card');node.hidden=false;node.removeAttribute('data-fxs-platform');});
  }
  function enhance(){
    if (!document.body || !isStudyPath()) return false;
    var items=collect();
    if (items.length<2) return false;
    var grid=commonGrid(items);
    if (!grid) return false;
    var ui=makeIntro(items.length);
    if (!ui) return true;
    grid.parent.classList.add('fxs-platform-grid');
    grid.branches.forEach(function(branch,index){
      branch.classList.add('fxs-platform-item');
      var item=items[index];
      item.el.classList.add('fxs-platform-card');
      item.el.setAttribute('data-fxs-platform',item.match.label);
    });
    grid.parent.parentElement.insertBefore(ui.hero,grid.parent);
    grid.parent.parentElement.insertBefore(ui.head,grid.parent);
    var search=document.getElementById('fxs-search');
    var count=document.getElementById('fxs-count');
    var empty=document.createElement('div');empty.id='fxs-empty';empty.textContent='No platform matches that search. Try another name.';
    grid.parent.parentElement.insertBefore(empty,grid.parent.nextSibling);
    if(search) search.addEventListener('input',function(){
      var q=search.value.trim().toLowerCase(),shown=0;
      items.forEach(function(item){var match=(item.el.innerText||item.el.textContent||'').toLowerCase().indexOf(q)!==-1;
        var branch=item.el.closest('.fxs-platform-item'); if(branch){branch.hidden=!match;if(match)shown++;}});
      if(count)count.textContent=shown+' destinations';
      empty.style.display=shown?'none':'block';
    });
    setupTheme();
    items.forEach(function(item){
      var card=item.el.closest('.fxs-platform-item');
      if(!card || card.__fxsPointer) return; card.__fxsPointer=true;
      card.addEventListener('pointermove',function(e){var r=card.getBoundingClientRect();card.style.setProperty('--fxs-x',(e.clientX-r.left)+'px');card.style.setProperty('--fxs-y',(e.clientY-r.top)+'px');},{passive:true});
    });
    try {
      var observer=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting){entry.target.classList.add('fxs-visible');observer.unobserve(entry.target);}});},{threshold:.08});
      items.forEach(function(item){var card=item.el.closest('.fxs-platform-item');if(card)observer.observe(card);});
    } catch(e) {}
    return true;
  }
  function boot(){
    var tries=0;
    function attempt(){
      if(!isStudyPath()) return;
      if(enhance()) return;
      tries++;
      if(tries<24) setTimeout(attempt,350);
    }
    attempt();
    try {var mo=new MutationObserver(function(){if(isStudyPath() && !document.getElementById('fxs-intro')) enhance();});mo.observe(document.body,{childList:true,subtree:true});} catch(e){}
    function syncRoute(){setTimeout(function(){if(isStudyPath()){if(!document.getElementById('fxs-intro')) enhance();}else clearStudyUi();},80);}
    window.addEventListener('popstate',syncRoute);
    window.addEventListener('hashchange',syncRoute);
    ['pushState','replaceState'].forEach(function(method){var original=history[method];if(typeof original==='function'&&!original.__fxsWrapped){var wrapped=function(){var result=original.apply(this,arguments);syncRoute();return result;};wrapped.__fxsWrapped=true;history[method]=wrapped;}});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot,{once:true}); else boot();
})();`;
}

function injectUi(html, requestPath) {
  const isStudyLanding = requestPath === '/' || requestPath === '/study' || requestPath === '/study/';
  const css = `<style id="fx-style">${UI_CSS}</style>` + (isStudyLanding ? `<style id="fx-study-style">${STUDY_CSS}</style>` : '');
  const js = `<script id="fx-ui">${buildInjectedScript()}</script>` + (isStudyLanding ? `<script id="fx-study-ui">${buildStudyScript()}</script>` : '');
  let out = html;

  if (out.includes('</head>')) out = out.replace('</head>', css + '</head>');
  else out = css + out;

  if (out.includes('</body>')) out = out.replace('</body>', js + '</body>');
  else out = out + js;

  return out;
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const REQ_SKIP = new Set([...HOP_BY_HOP, 'host', 'accept-encoding', 'origin', 'referer']);

function isHtmlType(contentType) {
  return String(contentType || '').toLowerCase().includes('text/html');
}

function isRewritableType(contentType) {
  if (!contentType) return false;
  const ct = contentType.toLowerCase();
  return (
    ct.includes('text/html') ||
    ct.includes('text/css') ||
    ct.includes('text/plain') ||
    ct.includes('text/x-component') ||
    ct.includes('application/javascript') ||
    ct.includes('text/javascript') ||
    ct.includes('application/json') ||
    ct.includes('application/xml') ||
    ct.includes('text/xml') ||
    ct.includes('application/xhtml') ||
    ct.includes('image/svg')
  );
}

function decompress(buf, encoding) {
  const enc = (encoding || '').toLowerCase().trim();
  try {
    if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buf);
    if (enc === 'deflate') return zlib.inflateSync(buf);
    if (enc === 'br') return zlib.brotliDecompressSync(buf);
  } catch (_) {
    return buf;
  }
  return buf;
}

function clientAccepts(req, encoding) {
  return String(req.headers['accept-encoding'] || '').toLowerCase().includes(encoding);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function statusPage(status, message) {
  const brand = escapeHtml(CONFIG.brandName);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${status} \u00b7 ${brand}</title>
<style>
  html,body{height:100%;margin:0;background:#05060f;color:#e8ecff;
    font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:grid;place-items:center}
  .card{max-width:520px;padding:36px 32px;border-radius:20px;text-align:center;
    background:radial-gradient(120% 140% at 50% 0%,#101a3a 0%,#070b18 70%);
    border:1px solid #1d2a4d;box-shadow:0 24px 60px rgba(0,0,0,.55)}
  h1{margin:0 0 10px;font-size:22px;letter-spacing:-.02em}
  p{margin:0;color:#94a1c9;font-size:14px}
  img{width:52px;height:52px;border-radius:14px;margin-bottom:14px}
</style></head><body><div class="card"><img src="/brand/framion-logo.webp" alt="${brand}">
<h1>${escapeHtml(message)}</h1><p>${brand}</p></div></body></html>`;
}

function selfHostOf(req) {
  return String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
}

function isSecureRequest(req) {
  return (
    Boolean(req.socket && req.socket.encrypted) ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'
  );
}

function mapToOrigin(value, selfHost) {
  if (!value || !selfHost) return value;
  try {
    const u = new URL(value);
    if (u.host === selfHost) return ORIGIN_ORIGIN + u.pathname + u.search + u.hash;
  } catch (_) {
    return value;
  }
  return value;
}

const originAgent = new https.Agent({ keepAlive: true, maxSockets: 96, keepAliveMsecs: 1000 });

function buildRequestHeaders(req) {
  const selfHost = selfHostOf(req);
  const headers = {};

  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (REQ_SKIP.has(key.toLowerCase())) continue;
    headers[key] = value;
  }

  headers['host'] = ORIGIN_HOST;
  headers['accept-encoding'] = 'identity';
  headers['x-forwarded-host'] = selfHost || ORIGIN_HOST;
  headers['x-forwarded-proto'] = isSecureRequest(req) ? 'https' : 'http';

  const forwardedFor = req.headers['x-forwarded-for'];
  headers['x-forwarded-for'] = forwardedFor
    ? `${forwardedFor}, ${req.socket.remoteAddress || ''}`
    : String(req.socket.remoteAddress || '');

  const origin = mapToOrigin(req.headers.origin, selfHost);
  if (origin) headers['origin'] = origin;

  const referer = mapToOrigin(req.headers.referer, selfHost);
  if (referer) headers['referer'] = referer;

  return headers;
}

function rewriteLocation(location) {
  if (!location) return location;
  if (location.startsWith(ORIGIN_ORIGIN)) {
    const rest = location.slice(ORIGIN_ORIGIN.length);
    return CONFIG.publicOrigin ? CONFIG.publicOrigin + rest : (rest || '/');
  }
  return location;
}

function copyResponseHeaders(originRes, req) {
  const out = {};
  const secure = isSecureRequest(req);

  for (let i = 0; i < originRes.rawHeaders.length; i += 2) {
    const key = originRes.rawHeaders[i];
    const value = originRes.rawHeaders[i + 1];
    const lower = key.toLowerCase();

    if (HOP_BY_HOP.has(lower)) continue;
    if (lower === 'content-length') continue;
    if (lower === 'set-cookie') continue;
    if (lower === 'content-security-policy') continue;
    if (lower === 'strict-transport-security' && !secure) continue;
    if (lower === 'location') {
      out['location'] = rewriteLocation(value);
      continue;
    }

    if (out[key] === undefined) {
      out[key] = value;
    } else if (Array.isArray(out[key])) {
      out[key].push(value);
    } else {
      out[key] = [out[key], value];
    }
  }

  const cookies = typeof originRes.headers['set-cookie'] === 'string'
    ? [originRes.headers['set-cookie']]
    : originRes.headers['set-cookie'] || [];

  const fixedCookies = cookies.map((cookie) => {
    let fixed = cookie.replace(/;\s*domain=[^;]*/gi, '');
    if (!secure) {
      fixed = fixed.replace(/;\s*secure/gi, '');
      fixed = fixed.replace(/;\s*samesite=none/gi, '; SameSite=Lax');
    }
    return fixed;
  });
  if (fixedCookies.length) out['set-cookie'] = fixedCookies;

  if (isHtmlType(originRes.headers['content-type'])) out['cache-control'] = 'no-store';

  return out;
}

function sendBuffer(req, res, status, headers, body) {
  const out = Object.assign({}, headers);

  if (body && body.length > 1400 && !out['content-encoding'] && clientAccepts(req, 'gzip')) {
    body = zlib.gzipSync(body, { level: 6 });
    out['content-encoding'] = 'gzip';
    out['vary'] = 'Accept-Encoding';
  }

  out['content-length'] = Buffer.byteLength(body);
  res.writeHead(status, out);
  if (req.method === 'HEAD' || !body) return res.end();
  res.end(body);
}

function endWithPlain(res, status, text) {
  if (res.headersSent) {
    try { res.destroy(); } catch (_) {}
    return;
  }
  res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
  res.end(text || 'Unavailable');
}

function resolvePath(pathname) {
  if (pathname === '/' || pathname === '') return CONFIG.basePath;
  if (pathname === '/index.html') return CONFIG.basePath;
  return pathname;
}

function handleRequest(req, res) {
  const startedAt = Date.now();
  const parsed = new URL(req.url, 'http://localhost');
  const upstreamPath = resolvePath(parsed.pathname) + (parsed.search || '');

  const options = {
    protocol: ORIGIN.protocol,
    hostname: ORIGIN.hostname,
    port: ORIGIN.port || 443,
    method: req.method,
    path: upstreamPath,
    headers: buildRequestHeaders(req),
    agent: originAgent,
  };

  const contentReq = https.request(options, (contentRes) => {
    const contentType = String(contentRes.headers['content-type'] || '');
    const status = contentRes.statusCode || 200;
    const noBody = req.method === 'HEAD' || status === 204 || status === 304;

    if (CONFIG.logRequests) {
      console.log(`[req] ${req.method} ${upstreamPath} ${status} ${Date.now() - startedAt}ms`);
    }

    if (isRewritableType(contentType) && !noBody) {
      const chunks = [];
      contentRes.on('data', (chunk) => chunks.push(chunk));
      contentRes.on('error', () => endWithPlain(res, 502));

      contentRes.on('end', () => {
        const raw = decompress(Buffer.concat(chunks), contentRes.headers['content-encoding']);
        let text = rewriteText(raw.toString('utf8'));
        if (isHtmlType(contentType)) text = injectUi(text, parsed.pathname);

        const headers = copyResponseHeaders(contentRes, req);
        delete headers['content-encoding'];
        sendBuffer(req, res, status, headers, Buffer.from(text, 'utf8'));
      });
      return;
    }

    const headers = copyResponseHeaders(contentRes, req);

    if (req.method === 'HEAD' || noBody) {
      res.writeHead(status, headers);
      return res.end();
    }

    res.writeHead(status, headers);
    contentRes.pipe(res);
    contentRes.on('error', () => { try { res.destroy(); } catch (_) {} });
  });

  contentReq.setTimeout(CONFIG.requestTimeout, () => {
    contentReq.destroy(new Error('timeout'));
  });

  contentReq.on('error', (err) => {
    if (CONFIG.logRequests) console.error(`[req] ${req.method} ${upstreamPath} failed: ${err && err.message}`);

    if (res.headersSent) {
      try { res.destroy(); } catch (_) {}
      return;
    }

    const timeout = String(err && err.message).includes('timeout');
    const page = Buffer.from(
      statusPage(timeout ? 504 : 502, timeout ? 'Thoda time lag raha hai' : 'Service se connect nahi ho paya'),
      'utf8'
    );
    res.writeHead(timeout ? 504 : 502, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': page.length,
      'Cache-Control': 'no-store',
    });
    res.end(page);
  });

  res.on('close', () => {
    if (!res.writableEnded) contentReq.destroy();
  });

  if (req.method === 'GET' || req.method === 'HEAD') {
    contentReq.end();
  } else {
    req.pipe(contentReq);
  }
}

async function handler(req, res) {
  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (_) {
    return endWithPlain(res, 400);
  }

  if (pathname === '/healthz' || pathname === '/__health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({
      ok: true,
      site: CONFIG.brandName,
      uptime: Math.round(process.uptime()),
    }));
  }

  if (CONFIG.directMedia && (req.method === 'GET' || req.method === 'HEAD') && CONFIG.mediaPattern.test(pathname)) {
    const location = ORIGIN_ORIGIN + pathname + (new URL(req.url, 'http://localhost').search || '');
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
    return res.end();
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const localAsset = lookupBrandAsset(pathname);
    if (localAsset) {
      try {
        return serveLocalFile(req, res, localAsset);
      } catch (err) {
        if (CONFIG.logRequests) console.error('[brand] asset failed:', err.message);
      }
    }
  }

  handleRequest(req, res)
}

module.exports = handler;
