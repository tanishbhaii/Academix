# Framion Academix — Website

Framion Academix ki website ka Node server. Ek hi process poori study site serve karta hai — Next Toppers
batches, baaki study sections, lecture player — sab kuch, apni branding ke saath.

- **Zero dependencies** — sirf Node built-ins (`http`, `https`, `zlib`, `fs`). `npm install` ki zaroorat nahi.
- **Node 18.17+** chahiye.
- Header ka naam, subtitle (`By Tanish Prasad`), logo aur Telegram popup — sab server se control hote hain.

---

## 1. Chalana

```bash
node server.js        # ya: npm start
```

Site ready: **http://localhost:3000** — `/` khulte hi Next Toppers page aata hai.

Port badalna ho:

```bash
PORT=8080 node server.js
```

Production: `pm2 start server.js --name framion`

## 2. Pages

| Route | Page |
|---|---|
| `/` | Next Toppers batches (main page) |
| `/study/...` | Baaki study sections (vibrant, sway, pi, scienceandfun, missionjeet etc.) |
| `/study/*/player` | Lecture player |
| `/healthz` | Server health (JSON) — deploy platform ke health check ke liye |

Saare pages, images, fonts, video streams aur API calls automatically handle hote hain — route list
update karne ki zaroorat nahi.

## 3. Header + popup (jo inject hota hai)

- Header ke **left me logo + naam**, uske neeche chhota subtitle **"By Tanish Prasad"**.
- Site ka purana **Back button hide** ho jata hai (uski jagah logo aata hai). Theme button waise hi kaam karta hai.
- **Har page visit par Telegram popup** — logo, "Join Framion Academix on Telegram" aur Join button
  (link: `https://t.me/+wwRPTS20B0dlNjNl`). Close karne ke liye `×`, "Maybe later", backdrop click ya `Esc`.

Design ka live preview: **`preview.html`** (browser me kholo).

## 4. Brand assets (logo)

| File | Size | Kahan |
|---|---|---|
| `public/brand/framion-logo.webp` | 1600×1600 | Header logo, popup logo, share preview |
| `public/brand/framion-mark.webp` | 512×512 | Emblem |
| `public/brand/framion-mark-192.webp` | 192×192 | Favicon / app icon |
| `public/brand/framion-lockup.webp` | 1103×1187 | Lockup (stacked) |
| `public/brand/framion-lockup-wide.webp` | 1250×400 | Wide lockup |

Server inhe `/brand/*`, `/favicon.ico`, `/icon.png`, `/apple-icon.png` par serve karta hai.
Naya logo: file `public/brand/` me daalo (`.webp`/`.png`/`.jpg`/`.svg`), base name wahi rakho —
restart ki zaroorat nahi (3 second me pick ho jata hai), browser me hard reload.

## 5. Settings (environment variables)

`.env` file already bani hui hai; hosting platform par ye dashboard ke **Environment** section me daalo.

| Variable | Default | Kaam |
|---|---|---|
| `PORT` | `3000` | Server port |
| `CONTENT_ORIGIN` | *(built-in)* | Content service ka base address |
| `BASE_PATH` | `/study/nexttoppers` | `/` par kaunsa section khule |
| `BRAND_NAME` | `Framion Academix` | Header ka naam + site title |
| `BRAND_BYLINE` | `By Tanish Prasad` | Naam ke neeche subtitle |
| `TELEGRAM_URL` | `https://t.me/+wwRPTS20B0dlNjNl` | Popup ka join link |
| `TELEGRAM_POPUP` | `true` | `false` karne par popup band |
| `POPUP_DELAY_MS` | `1200` | Popup kitni der baad dikhe |
| `PUBLIC_ORIGIN` | *(khali)* | Public URL (`https://framionacademix.com`) — share preview ke liye |
| `BRAND_DIR` | `./public/brand` | Logo folder |
| `BRAND_TEXT_SYNC` | `true` | `false` karne par brand text sync nahi hoga |
| `REQUEST_TIMEOUT_MS` | `45000` | Content fetch timeout |
| `LOG_REQUESTS` | `true` | Request logs |

## 6. Deploy

### Render / Railway / Koyeb
1. New **Web Service** → repo connect
2. Build command: *(khali)* · Start command: `npm start`
3. Health check path: `/healthz`
4. Env: `PUBLIC_ORIGIN=https://framionacademix.com`

### VPS + Nginx
```bash
pm2 start server.js --name framion
```
```nginx
server {
  listen 443 ssl http2;
  server_name framionacademix.com;

  location / {
    proxy_pass         http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header   Host              $host;
    proxy_set_header   X-Forwarded-Host  $host;
    proxy_set_header   X-Forwarded-Proto $scheme;
    proxy_set_header   X-Forwarded-For   $proxy_add_x_forwarded_for;
    proxy_read_timeout 300s;
    proxy_buffering    off;
  }
}
```
HTTPS rakho — warna browser security warnings aur mixed-content issues aayenge.

### Cloudflare
Orange cloud theek hai. **Rocket Loader / Auto Minify (JS)** off rakho, warna injected script toot sakta hai.

## 7. Check karne ke liye

```bash
curl -s localhost:3000/ | grep -o '<title>[^<]*</title>'   # Framion Academix
curl -s localhost:3000/ | grep -c 'fx-brand'                # 1 (header injected)
curl -s localhost:3000/ | grep -c 'fx-pop'                  # popup injected
curl -sI localhost:3000/favicon.ico                         # 200 image/webp (apna logo)
curl -s localhost:3000/healthz
```

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| Header me logo/naam nahi dikh raha | Hard reload (Ctrl+Shift+R). Player page par header client-side render hota hai — 1-2 second me aa jata hai |
| Popup baar-baar aa raha hai | Ye design se hai (har visit par). Band karna ho to `TELEGRAM_POPUP=false` |
| Purana logo dikh raha hai | Browser cache — hard reload; file naam exact check karo |
| Share preview me logo nahi | `PUBLIC_ORIGIN` set karo |
| Video nahi chalta | Nginx/Cloudflare me buffering off karo |
| 502 / 504 page | Content service slow — `REQUEST_TIMEOUT_MS` badhao, logs dekho |
| Popup/header design change karna hai | `server.js` me `UI_CSS` aur `buildInjectedScript()` edit karo (ya `preview.html` me design check karo) |
