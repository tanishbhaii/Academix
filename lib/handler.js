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
  byline: process.env.BRAND_BYLINE || 'By Tanish Prasad',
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

/*
 * Framion Study landing-page visual layer.
 * This layer is deliberately presentation-only: it does not replace upstream
 * cards, links, forms, API calls, authentication, or media/player elements.
 */
const STUDY_PAGE_CSS = `
:root{
  --fx-bg:#080b18;--fx-surface:rgba(18,24,46,.76);--fx-surface-2:rgba(24,32,59,.68);
  --fx-text:#f4f6ff;--fx-muted:#a6b0ca;--fx-line:rgba(158,174,220,.17);
  --fx-a:#7c6cff;--fx-b:#28d7d0;--fx-c:#ff8bcb;--fx-glow:rgba(108,91,255,.25);
  color-scheme:dark;
}
html[data-fx-theme="light"]{
  --fx-bg:#f3f6ff;--fx-surface:rgba(255,255,255,.82);--fx-surface-2:rgba(246,248,255,.92);
  --fx-text:#151b31;--fx-muted:#68738e;--fx-line:rgba(76,91,137,.16);
  --fx-a:#6254e7;--fx-b:#079eaa;--fx-c:#e65ca8;--fx-glow:rgba(98,84,231,.14);
  color-scheme:light;
}
html,body{background:var(--fx-bg)!important;color:var(--fx-text)!important;transition:background .35s ease,color .35s ease}
body{position:relative;isolation:isolate;overflow-x:hidden}
body:before{content:"";position:fixed;inset:0;z-index:-2;pointer-events:none;
 background:radial-gradient(ellipse at 12% 8%,color-mix(in srgb,var(--fx-a) 22%,transparent),transparent 36%),
 radial-gradient(ellipse at 88% 18%,color-mix(in srgb,var(--fx-b) 15%,transparent),transparent 32%),
 radial-gradient(ellipse at 55% 95%,color-mix(in srgb,var(--fx-c) 12%,transparent),transparent 38%),var(--fx-bg)}
body:after{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.22;
 background-image:linear-gradient(var(--fx-line) 1px,transparent 1px),linear-gradient(90deg,var(--fx-line) 1px,transparent 1px);
 background-size:54px 54px;mask-image:linear-gradient(to bottom,black,transparent 82%)}
#fx-study-orb{position:fixed;width:340px;height:340px;border-radius:50%;pointer-events:none;z-index:0;left:-180px;top:25vh;
 background:radial-gradient(circle, color-mix(in srgb,var(--fx-a) 20%,transparent),transparent 68%);filter:blur(18px);opacity:.8;transform:translate3d(0,0,0)}
#fx-study-grain{position:fixed;inset:0;pointer-events:none;z-index:0;opacity:.12;
 background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.22'/%3E%3C/svg%3E")}
#fx-theme-toggle{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:42px;height:40px;padding:0 13px;
 border:1px solid var(--fx-line);border-radius:14px;background:var(--fx-surface);color:var(--fx-text);font:600 12px/1 system-ui;cursor:pointer;
 box-shadow:0 8px 26px rgba(0,0,0,.12);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);transition:transform .2s,border-color .2s,background .3s}
#fx-theme-toggle:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--fx-a) 65%,var(--fx-line))}
#fx-theme-toggle .fx-theme-icon{font-size:17px;line-height:1}
#fx-study-topline{height:3px;position:fixed;top:0;left:0;width:0;z-index:2147482000;background:linear-gradient(90deg,var(--fx-a),var(--fx-b),var(--fx-c));box-shadow:0 0 18px var(--fx-glow)}
/* Keep the upstream layout and content intact; enhance only existing surfaces. */
main{position:relative;z-index:1}
main [class*="grid"]>*,main article,main [class*="card"],main [class*="Card"]{
 border-color:var(--fx-line)!important;border-radius:20px!important;
 background:linear-gradient(145deg,var(--fx-surface),var(--fx-surface-2))!important;
 color:var(--fx-text)!important;box-shadow:0 12px 38px rgba(0,0,0,.10),inset 0 1px 0 rgba(255,255,255,.07)!important;
 backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);transition:transform .28s cubic-bezier(.2,.8,.2,1),box-shadow .28s,border-color .28s!important;transform-style:preserve-3d;will-change:transform}
main [class*="grid"]>*:hover,main article:hover,main [class*="card"]:hover,main [class*="Card"]:hover{
 transform:perspective(900px) translateY(-5px) rotateX(var(--fx-tilt-x,0deg)) rotateY(var(--fx-tilt-y,0deg));border-color:color-mix(in srgb,var(--fx-a) 48%,var(--fx-line))!important;
 box-shadow:0 20px 48px rgba(0,0,0,.17),0 0 28px var(--fx-glow),inset 0 1px 0 rgba(255,255,255,.10)!important}
main h1,main h2,main h3{color:var(--fx-text)!important;letter-spacing:-.035em}
main p,main label{color:var(--fx-muted)}
main input,main select,main textarea{background:var(--fx-surface)!important;color:var(--fx-text)!important;border-color:var(--fx-line)!important;border-radius:13px!important}
main button{transition:transform .2s,filter .2s,box-shadow .2s!important}
main button:hover{filter:saturate(1.18);transform:translateY(-1px)}
main img{border-radius:14px;transition:transform .45s cubic-bezier(.2,.8,.2,1),filter .3s}
main [class*="grid"]>*:hover img{transform:scale(1.025);filter:saturate(1.08)}
header{background:color-mix(in srgb,var(--fx-bg) 78%,transparent)!important;border-bottom:1px solid var(--fx-line)!important;backdrop-filter:blur(20px)!important;-webkit-backdrop-filter:blur(20px)!important}
#fx-brand .fx-name{color:var(--fx-text)}#fx-brand .fx-by{color:var(--fx-muted)}
#fx-pop .fx-card{border-color:var(--fx-line)}
@media(max-width:640px){
 main [class*="grid"]>* ,main article,main [class*="card"],main [class*="Card"]{border-radius:17px!important}
 #fx-theme-toggle{height:36px;min-width:38px;padding:0 10px}
 body:after{background-size:38px 38px}
}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;animation-duration:.01ms!important;transition-duration:.01ms!important}}
`;

function buildStudyPageScript() {
  return `(function(){
    if(window.__FX_STUDY_VISUAL__)return;window.__FX_STUDY_VISUAL__=true;
    var root=document.documentElement;
    var saved='dark';try{saved=localStorage.getItem('fx-study-theme')||'dark'}catch(e){}
    root.setAttribute('data-fx-theme',saved==='light'?'light':'dark');
    function mount(){
      if(!document.body)return;
      if(!document.getElementById('fx-study-orb')){var orb=document.createElement('div');orb.id='fx-study-orb';document.body.appendChild(orb)}
      if(!document.getElementById('fx-study-grain')){var grain=document.createElement('div');grain.id='fx-study-grain';document.body.appendChild(grain)}
      if(!document.getElementById('fx-study-topline')){var line=document.createElement('div');line.id='fx-study-topline';document.body.appendChild(line)}
      var header=document.querySelector('header');
      if(header&&!document.getElementById('fx-theme-toggle')){
        var btn=document.createElement('button');btn.id='fx-theme-toggle';btn.type='button';btn.setAttribute('aria-label','Switch colour theme');
        btn.innerHTML='<span class="fx-theme-icon" aria-hidden="true">'+(root.getAttribute('data-fx-theme')==='dark'?'☼':'☾')+'</span><span class="fx-theme-label">'+(root.getAttribute('data-fx-theme')==='dark'?'Light mode':'Dark mode')+'</span>';
        btn.addEventListener('click',function(){var next=root.getAttribute('data-fx-theme')==='dark'?'light':'dark';root.setAttribute('data-fx-theme',next);try{localStorage.setItem('fx-study-theme',next)}catch(e){};btn.querySelector('.fx-theme-icon').textContent=next==='dark'?'☼':'☾';btn.querySelector('.fx-theme-label').textContent=next==='dark'?'Light mode':'Dark mode'});
        var host=header.querySelector(':scope > div')||header;host.appendChild(btn);
      }
    }
    var raf=0,lastPointer=null;function pointer(e){lastPointer=e;if(raf)return;raf=requestAnimationFrame(function(){raf=0;var orb=document.getElementById('fx-study-orb');if(orb){var x=(lastPointer.clientX/window.innerWidth-.5)*90;var y=(lastPointer.clientY/window.innerHeight-.5)*90;orb.style.transform='translate3d('+x+'px,'+y+'px,0)'}})}
    function cardTilt(e){var card=e.target&&e.target.closest&&e.target.closest('main [class*=\"grid\"]>*,main article,main [class*=\"card\"],main [class*=\"Card\"]');if(!card||e.pointerType==='touch')return;var r=card.getBoundingClientRect();var px=(e.clientX-r.left)/r.width-.5;var py=(e.clientY-r.top)/r.height-.5;card.style.setProperty('--fx-tilt-x',(-py*3.2).toFixed(2)+'deg');card.style.setProperty('--fx-tilt-y',(px*3.2).toFixed(2)+'deg')}
    function clearTilt(e){var card=e.target&&e.target.closest&&e.target.closest('main [class*=\"grid\"]>*,main article,main [class*=\"card\"],main [class*=\"Card\"]');if(card){card.style.setProperty('--fx-tilt-x','0deg');card.style.setProperty('--fx-tilt-y','0deg')}}
    function scroll(){var el=document.getElementById('fx-study-topline');if(el){var max=document.documentElement.scrollHeight-window.innerHeight;el.style.width=(max>0?(window.scrollY/max*100):0)+'%'}}
    function boot(){mount();window.addEventListener('pointermove',pointer,{passive:true});document.addEventListener('pointermove',cardTilt,{passive:true});document.addEventListener('pointerout',clearTilt,{passive:true});window.addEventListener('scroll',scroll,{passive:true});scroll();
      try{new MutationObserver(function(){if(!document.getElementById('fx-theme-toggle'))mount()}).observe(document.body,{childList:true,subtree:true})}catch(e){}
    }
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
  })();`;
}

function injectUi(html, routePath) {
  const isStudyLanding = routePath === '/study' || routePath === '/study/';
  const css = `<style id="fx-style">${UI_CSS}</style>` +
    (isStudyLanding ? `<style id="fx-study-style">${STUDY_PAGE_CSS}</style>` : '');
  const js = `<script id="fx-ui">${buildInjectedScript()}</script>` +
    (isStudyLanding ? `<script id="fx-study-ui">${buildStudyPageScript()}</script>` : '');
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
        if (isHtmlType(contentType)) text = injectUi(text, parsed.pathname === '/' || parsed.pathname === '/index.html' ? '/study' : parsed.pathname);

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
