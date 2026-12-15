# Backend & Frontend Deployment Guide

CrazyGames hosts **static HTML5 frontend files only** (the contents of `dist/`). Your authoritative WebSocket multiplayer server (`server.ts`) must be deployed independently on a Node.js host that supports persistent WebSocket connections.

---

## 1. Environment Variables

### Backend (`server.ts`)
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP & WebSocket listen port |
| `NODE_ENV` | `development` | Set to `production` when deployed |
| `STANDALONE_SERVER` | `false` | Set to `true` when hosting ONLY the multiplayer backend (skips static frontend serving) |
| `ALLOWED_ORIGINS` | `""` | Comma-separated frontend origins allowed for `/api/*` (e.g., `https://games.crazygames.com,https://your-domain.com`) |
| `MAX_PLAYERS_PER_ROOM` | `20` | Maximum combatants per room |
| `LOBBY_COUNTDOWN_SECONDS` | `5` | Pre-match staging timer before airdrop |

### Frontend (Vite build time)
| Variable | Purpose |
|---|---|
| `VITE_WS_URL` | Full secure WebSocket URL of your deployed multiplayer server, e.g. `wss://dropzone-mp.fly.dev/ws` |

---

## 2. Recommended Standalone Backend Hosting Options

> **Cost Transparency**: None of these resources are automatically provisioned. You will need to create your own account and select a plan before going live.

1. **Fly.io (Recommended for low-latency global WebSockets)**
   - Supports multi-region Edge deployment (e.g., `iad`, `ams`, `sin`) with native WebSockets and automatic TLS (`wss://`).
   - Typical cost: ~$3–$7/month per 256MB–512MB shared-CPU VM (enough for ~10–25 concurrent 20-player rooms per instance).
   - Deploy using the included `Dockerfile`:
     ```bash
     fly launch --no-deploy
     fly secrets set STANDALONE_SERVER=true NODE_ENV=production ALLOWED_ORIGINS=https://games.crazygames.com
     fly deploy
     ```

2. **Railway / Render**
   - Connect your repository, set start command `npm start`, and configure `STANDALONE_SERVER=true` and `NODE_ENV=production`.
   - Typical cost: ~$5–$7/month for an always-on instance (avoid sleep-on-idle tiers for real-time multiplayer).

3. **DigitalOcean / Hetzner VPS + Caddy/Nginx**
   - Best price-to-performance at scale (~$5–$12/month for 2 vCPU / 2–4GB RAM).
   - Proxy `/ws` with `Upgrade` and `Connection: upgrade` headers and TLS termination via Let's Encrypt.

---

## 3. Building the CrazyGames Frontend Zip

Once your multiplayer backend is live at `wss://your-server.example.com/ws`:

```bash
VITE_WS_URL="wss://your-server.example.com/ws" npm run build
```

Zip the contents of `dist/` (so `index.html` is at the root of the archive):
```bash
cd dist && zip -r ../dropzone-crazygames-build.zip .
```

Upload `dropzone-crazygames-build.zip` to the CrazyGames Developer Portal.
