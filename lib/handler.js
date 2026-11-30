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

/* Framion Study directory redesign: scoped exclusively to /study landing. */
const STUDY_CSS = `
html.fxs-dark{color-scheme:dark}html.fxs-light{color-scheme:light}
body.fxs-study-page{--fxs-bg:#080b16;--fxs-panel:rgba(19,25,47,.84);--fxs-panel2:rgba(25,33,61,.92);--fxs-text:#f4f6ff;--fxs-muted:#a4aec9;--fxs-line:rgba(159,176,235,.18);--fxs-accent:#8d7cff;--fxs-accent2:#42d9ef;background:var(--fxs-bg)!important;color:var(--fxs-text)!important;min-height:100vh;overflow-x:hidden;position:relative;isolation:isolate}
html.fxs-light body.fxs-study-page{--fxs-bg:#f3f6ff;--fxs-panel:rgba(255,255,255,.88);--fxs-panel2:rgba(246,248,255,.98);--fxs-text:#17213b;--fxs-muted:#68748f;--fxs-line:rgba(76,94,153,.17);--fxs-accent:#6957e8;--fxs-accent2:#009fbd}
body.fxs-study-page:before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(ellipse at 8% 5%,rgba(111,91,255,.23),transparent 33%),radial-gradient(ellipse at 91% 19%,rgba(0,207,232,.15),transparent 30%),radial-gradient(ellipse at 48% 100%,rgba(238,91,173,.12),transparent 40%)}
html.fxs-light body.fxs-study-page:before{background:radial-gradient(ellipse at 8% 5%,rgba(111,91,255,.11),transparent 33%),radial-gradient(ellipse at 91% 19%,rgba(0,177,209,.10),transparent 30%),radial-gradient(ellipse at 48% 100%,rgba(238,91,173,.07),transparent 40%)}
body.fxs-study-page header{background:var(--fxs-panel)!important;color:var(--fxs-text)!important;border-color:var(--fxs-line)!important;backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px)}
body.fxs-study-page #fx-brand .fx-name{font-weight:850;letter-spacing:-.035em}body.fxs-study-page #fx-brand .fx-by{opacity:.82}
#fxs-shell{max-width:1480px;width:calc(100% - 48px);margin:clamp(20px,4vw,48px) auto 22px;position:relative;isolation:isolate;overflow:hidden;border:1px solid var(--fxs-line);border-radius:30px;padding:clamp(24px,4vw,54px);background:linear-gradient(120deg,rgba(26,31,67,.96),rgba(16,27,51,.91) 52%,rgba(18,42,59,.88));box-shadow:0 28px 90px rgba(0,0,0,.25),inset 0 1px rgba(255,255,255,.09)}
html.fxs-light #fxs-shell{background:linear-gradient(120deg,rgba(255,255,255,.97),rgba(239,242,255,.96) 52%,rgba(231,249,252,.94));box-shadow:0 24px 70px rgba(63,78,137,.12),inset 0 1px #fff}
#fxs-shell:before{content:"";position:absolute;z-index:-1;inset:-55%;background:conic-gradient(from 200deg at 70% 50%,transparent 0 25%,rgba(132,108,255,.26),transparent 47%,rgba(0,215,235,.18),transparent 70%);filter:blur(32px);animation:fxs-orbit 22s linear infinite}
#fxs-shell:after{content:"";position:absolute;z-index:-1;width:310px;height:310px;right:-95px;top:-145px;border:1px solid rgba(164,179,255,.25);border-radius:50%;box-shadow:0 0 0 30px rgba(151,165,255,.035),0 0 0 65px rgba(151,165,255,.025),inset 0 0 80px rgba(112,102,255,.14)}
#fxs-topline{display:flex;align-items:center;justify-content:space-between;gap:18px;position:relative;z-index:1}
#fxs-identity{display:flex;align-items:center;gap:12px;min-width:0}#fxs-identity img{width:48px;height:48px;object-fit:cover;border-radius:15px;box-shadow:0 8px 24px rgba(80,91,210,.32)}
#fxs-brandtext{display:flex;flex-direction:column;gap:3px}#fxs-brandtext b{font-size:15px;letter-spacing:-.025em;color:var(--fxs-text)}#fxs-brandtext span{font-size:11px;color:var(--fxs-muted)}
#fxs-controls{display:flex;align-items:center;gap:10px}#fxs-theme{border:1px solid var(--fxs-line);border-radius:13px;background:rgba(255,255,255,.08);color:var(--fxs-text);font:700 12px inherit;padding:11px 14px;cursor:pointer;transition:transform .2s,border-color .2s}html.fxs-light #fxs-theme{background:rgba(255,255,255,.75)}#fxs-theme:hover{transform:translateY(-2px);border-color:var(--fxs-accent)}
#fxs-heading{margin-top:clamp(28px,4vw,48px);max-width:780px;position:relative;z-index:1}#fxs-kicker{display:inline-flex;align-items:center;gap:9px;padding:7px 12px;border:1px solid rgba(154,144,255,.3);border-radius:999px;background:rgba(129,110,255,.12);color:#c8c0ff;font-size:10px;font-weight:850;letter-spacing:.14em;text-transform:uppercase}html.fxs-light #fxs-kicker{color:#5545c2}
#fxs-heading h1{margin:16px 0 10px;font-size:clamp(36px,5.6vw,68px);line-height:.99;letter-spacing:-.065em;font-weight:900;color:var(--fxs-text)}#fxs-heading h1 span{background:linear-gradient(95deg,#a99aff,#58d9f2 54%,#ff9dc8);background-clip:text;-webkit-background-clip:text;color:transparent}
#fxs-heading p{margin:0;max-width:650px;color:var(--fxs-muted);font-size:clamp(13px,1.5vw,16px);line-height:1.75}#fxs-signature{margin-top:18px;color:var(--fxs-muted);font-size:11px;font-weight:650}#fxs-signature strong{color:var(--fxs-text);font-weight:900}
#fxs-toolbar{max-width:1480px;width:calc(100% - 48px);margin:0 auto 26px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}#fxs-section-title{display:flex;flex-direction:column;gap:4px}#fxs-section-title b{font-size:clamp(18px,2.2vw,25px);font-weight:850;letter-spacing:-.04em;color:var(--fxs-text)}#fxs-section-title span{font-size:12px;color:var(--fxs-muted)}
#fxs-searchbox{display:flex;align-items:center;gap:10px;min-width:min(340px,100%);padding:0 14px;height:46px;border:1px solid var(--fxs-line);border-radius:15px;background:var(--fxs-panel);box-shadow:0 8px 26px rgba(0,0,0,.08);color:var(--fxs-muted)}#fxs-search{width:100%;border:0;outline:0;background:transparent;color:var(--fxs-text);font:inherit;font-size:13px}#fxs-search::placeholder{color:var(--fxs-muted)}#fxs-count{padding:8px 11px;border-radius:999px;background:rgba(130,115,255,.11);border:1px solid var(--fxs-line);font-size:11px;font-weight:800;color:var(--fxs-muted)}
.fxs-platform-grid{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,255px),1fr))!important;gap:clamp(13px,1.8vw,21px)!important;max-width:1480px!important;width:calc(100% - 48px)!important;margin:0 auto 52px!important;align-items:stretch!important}
.fxs-platform-item{position:relative!important;min-width:0!important;overflow:hidden!important;border:1px solid var(--fxs-line)!important;border-radius:24px!important;background:linear-gradient(145deg,var(--fxs-panel2),var(--fxs-panel))!important;box-shadow:0 14px 38px rgba(0,0,0,.15),inset 0 1px rgba(255,255,255,.08)!important;transform:translateZ(0);transition:transform .32s cubic-bezier(.2,.8,.2,1),box-shadow .32s,border-color .32s!important;isolation:isolate}
.fxs-platform-item:before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;border-radius:inherit;background:radial-gradient(320px circle at var(--fxs-x,50%) var(--fxs-y,0%),rgba(130,145,255,.22),transparent 52%);opacity:0;transition:opacity .25s}
.fxs-platform-item:after{content:"";position:absolute;left:18px;right:18px;top:0;height:2px;background:linear-gradient(90deg,transparent,var(--fxs-accent),var(--fxs-accent2),transparent);opacity:.65}
.fxs-platform-item:hover{transform:translateY(-8px) rotateX(1.1deg)!important;border-color:rgba(143,139,255,.58)!important;box-shadow:0 26px 60px rgba(0,0,0,.24),0 0 0 1px rgba(143,139,255,.1)!important}.fxs-platform-item:hover:before{opacity:1}
.fxs-platform-card{position:relative!important;z-index:1;display:block!important;width:100%!important;height:100%!important;min-height:180px!important;padding:clamp(17px,2vw,24px)!important;color:var(--fxs-text)!important;text-decoration:none!important;outline-offset:4px}
.fxs-platform-card img{max-width:100%;object-fit:contain;transition:transform .38s cubic-bezier(.2,.8,.2,1),filter .38s;filter:drop-shadow(0 8px 18px rgba(0,0,0,.16))}.fxs-platform-item:hover .fxs-platform-card img{transform:translateY(-4px) scale(1.045);filter:drop-shadow(0 13px 22px rgba(0,0,0,.23))}
.fxs-platform-card h1,.fxs-platform-card h2,.fxs-platform-card h3,.fxs-platform-card h4{color:var(--fxs-text)!important;letter-spacing:-.035em}.fxs-platform-card p{color:var(--fxs-muted)!important}.fxs-platform-item[hidden]{display:none!important}
#fxs-empty{display:none;max-width:1480px;width:calc(100% - 48px);margin:20px auto;padding:28px;text-align:center;border:1px dashed var(--fxs-line);border-radius:18px;color:var(--fxs-muted)}
@keyframes fxs-orbit{to{transform:rotate(360deg)}}
@media(max-width:760px){#fxs-shell{width:calc(100% - 24px);padding:23px 19px;border-radius:24px;margin:14px auto 18px}#fxs-toolbar,.fxs-platform-grid{width:calc(100% - 24px)!important}#fxs-toolbar{align-items:stretch}#fxs-searchbox{min-width:0;flex:1}#fxs-controls{gap:6px}#fxs-identity img{width:41px;height:41px}#fxs-heading h1{font-size:clamp(36px,10vw,54px)}.fxs-platform-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr))!important;gap:12px!important}}
@media(max-width:480px){#fxs-topline{align-items:flex-start}#fxs-brandtext b{font-size:13px}#fxs-brandtext span{font-size:10px}#fxs-theme{padding:10px}#fxs-toolbar{display:grid;grid-template-columns:1fr}#fxs-searchbox{width:100%}.fxs-platform-grid{grid-template-columns:1fr!important}.fxs-platform-card{min-height:145px!important}}
@media(prefers-reduced-motion:reduce){#fxs-shell:before{animation:none!important}.fxs-platform-item,.fxs-platform-card img,#fxs-theme{transition:none!important}}
`;

function buildStudyScript() {
  return `
(function(){
  if(window.__FXS_STUDY_V2__) return; window.__FXS_STUDY_V2__=true;
  var html=document.documentElement, known=['nexttoppers','missionjeet','vibrant','scienceandfun','science and fun','digitalbooks','digital books','spokenenglish','englishspeaking','alena','sway','pi','pw','physicswallah','rolex'];
  function isLanding(){return location.pathname==='/'||location.pathname==='/study'||location.pathname==='/study/';}
  function visible(el){if(!el||!el.getBoundingClientRect)return false;var r=el.getBoundingClientRect();return r.width>70&&r.height>35;}
  function textOf(el){return (el.innerText||el.textContent||'').replace(/\\s+/g,' ').trim();}
  function isPlatformLink(a){
    if(!a||a.tagName!=='A'||!visible(a))return false;
    var href=a.getAttribute('href')||'', txt=textOf(a), img=a.querySelector('img');
    if(a.closest('header,nav,[role="navigation"],footer'))return false;
    if(!txt&&!img)return false;
    var pathMatch=/^\\/study\\/[^?#]+/i.test(href) && !/\\/(player|batch|lecture|video|pdf)(\\/|$)/i.test(href);
    var hay=(href+' '+txt+' '+(img?(img.getAttribute('alt')||''):'')).toLowerCase();
    var knownMatch=known.some(function(k){return hay.indexOf(k)!==-1;});
    return pathMatch||knownMatch;
  }
  function cardFor(a){
    var node=a, best=a, bestArea=Infinity;
    for(var i=0;i<5&&node&&node.parentElement;i++){
      node=node.parentElement; if(node===document.body||node===document.documentElement)break;
      var r=node.getBoundingClientRect(), area=r.width*r.height, hasImg=!!node.querySelector('img'), txt=textOf(node);
      if(hasImg&&txt.length>2&&r.width>120&&r.height>70&&area<bestArea){best=node;bestArea=area;}
      if(r.width>innerWidth*.98&&r.height>innerHeight*1.3)break;
    }
    return best;
  }
  function collect(){
    var links=Array.prototype.slice.call(document.querySelectorAll('a[href]')).filter(isPlatformLink), out=[];
    links.forEach(function(a){var card=cardFor(a);if(!card)return;var old=out.find(function(x){return x.card===card||x.card.contains(card)||card.contains(x.card);});if(!old)out.push({link:a,card:card});});
    return out;
  }
  function gridFor(items){
    if(items.length<2)return null;var first=items[0].card;
    for(var depth=1;depth<=5;depth++){
      var parent=first;for(var d=0;d<depth&&parent;d++)parent=parent.parentElement;
      if(!parent||parent===document.body||parent===document.documentElement)continue;
      var branches=[],ok=true;
      items.forEach(function(it){var n=it.card;while(n&&n.parentElement!==parent)n=n.parentElement;if(!n||branches.indexOf(n)!==-1)ok=false;else branches.push(n);});
      if(ok&&branches.length===items.length&&branches.length>=2&&parent.children.length<=branches.length+4)return {parent:parent,branches:branches};
    }return null;
  }
  function makeShell(){
    if(document.getElementById('fxs-shell'))return null;
    var shell=document.createElement('section');shell.id='fxs-shell';
    shell.innerHTML='<div id="fxs-topline"><div id="fxs-identity"><img src="'+${JSON.stringify(LOGO_URL)}+'" alt="Framion Academix"><div id="fxs-brandtext"><b>Framion Academix</b><span>Created by Tanish Prasad</span></div></div><div id="fxs-controls"><button id="fxs-theme" type="button" aria-label="Toggle colour theme">☼ &nbsp; Light theme</button></div></div><div id="fxs-heading"><div id="fxs-kicker">YOUR LEARNING UNIVERSE</div><h1>Choose your <span>next destination.</span></h1><p>Every platform, every subject and every ambition — all connected in one place. Find the space that moves you forward.</p><div id="fxs-signature">Designed with purpose · <strong>Tanish Prasad</strong></div></div>';
    return shell;
  }
  function setupTheme(){
    var theme='dark';try{theme=localStorage.getItem('fxs-study-theme')||'dark'}catch(e){}
    function apply(t){html.classList.toggle('fxs-dark',t==='dark');html.classList.toggle('fxs-light',t==='light');document.body.classList.add('fxs-study-page');var b=document.getElementById('fxs-theme');if(b){b.textContent=t==='dark'?'☼  Light theme':'☾  Dark theme';b.setAttribute('aria-pressed',t==='light'?'true':'false')}try{localStorage.setItem('fxs-study-theme',t)}catch(e){}}
    apply(theme);var b=document.getElementById('fxs-theme');if(b&&!b.__fxsBound){b.__fxsBound=true;b.addEventListener('click',function(){apply(html.classList.contains('fxs-dark')?'light':'dark')})}
  }
  function enhance(){
    if(!isLanding()||!document.body)return false;
    var items=collect();if(items.length<2)return false;
    var grid=gridFor(items);if(!grid)return false;
    var shell=makeShell();if(!shell)return true;
    var parent=grid.parent, host=parent.parentElement||document.body;host.insertBefore(shell,parent);
    var toolbar=document.createElement('div');toolbar.id='fxs-toolbar';toolbar.innerHTML='<div id="fxs-section-title"><b>Explore your platforms</b><span>Find the right place for your next goal</span></div><label id="fxs-searchbox"><span aria-hidden="true">⌕</span><input id="fxs-search" type="search" placeholder="Search platforms…" autocomplete="off"></label><span id="fxs-count">'+items.length+' platforms</span>';
    host.insertBefore(toolbar,parent);
    parent.classList.add('fxs-platform-grid');grid.branches.forEach(function(branch){branch.classList.add('fxs-platform-item')});
    items.forEach(function(it){it.link.classList.add('fxs-platform-card')});
    var empty=document.createElement('div');empty.id='fxs-empty';empty.textContent='No platform found. Try another search.';host.insertBefore(empty,parent.nextSibling);
    var search=document.getElementById('fxs-search'),count=document.getElementById('fxs-count');
    search.addEventListener('input',function(){var q=search.value.trim().toLowerCase(),shown=0;items.forEach(function(it){var match=textOf(it.card).toLowerCase().indexOf(q)!==-1;it.card.hidden=!match;if(match)shown++});count.textContent=shown+' platforms';empty.style.display=shown?'none':'block'});
    items.forEach(function(it){var c=it.card;if(c.__fxsMove)return;c.__fxsMove=true;c.addEventListener('pointermove',function(e){var r=c.getBoundingClientRect();c.style.setProperty('--fxs-x',(e.clientX-r.left)+'px');c.style.setProperty('--fxs-y',(e.clientY-r.top)+'px')},{passive:true})});
    setupTheme();return true;
  }
  function boot(){var tries=0;function run(){if(!isLanding())return;if(enhance())return;if(++tries<35)setTimeout(run,300)}run();
    var mo=new MutationObserver(function(){if(isLanding()&&!document.getElementById('fxs-shell'))run()});mo.observe(document.body,{childList:true,subtree:true});
    function route(){setTimeout(function(){if(!isLanding()){document.body.classList.remove('fxs-study-page');html.classList.remove('fxs-dark','fxs-light')}else if(!document.getElementById('fxs-shell'))run()},100)}
    addEventListener('popstate',route);addEventListener('hashchange',route);
    ['pushState','replaceState'].forEach(function(k){var f=history[k];if(typeof f==='function'&&!f.__fxsWrapped){var w=function(){var v=f.apply(this,arguments);route();return v};w.__fxsWrapped=true;history[k]=w}});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();`;
}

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
