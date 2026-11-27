# Online Multiplayer Cricket Auction & Match Simulation Web App

Real-time **private-room-only** multiplayer IPL-style cricket auction, Playing XI tactical setup, ball-by-ball cricket simulation engine, and IPL-style league + playoffs tournament web application.

> **Real Players Only (Zero Bots):** Rooms require **2 to 10 real human players** connected in a private `X-X-X-X-X-X` room. No AI bot managers fill empty slots.

## Local Development

```bash
# Install root & client dependencies
npm install
npm --prefix client install

# Run test suite
npm test

# Build frontend & start production server
npm run build
npm start
```

Or run both Vite dev server (`5173`) and backend Socket.IO server (`3001`):

```bash
npm run dev
```

## Deploying to a Live Server

### Option 1: Render (via `render.yaml`)
1. Push this repository to GitHub/GitLab.
2. Create a new **Blueprint** or **Web Service** on Render pointing to the repo.
3. Build command: `npm install && npm run build:prod`
4. Start command: `npm start`
5. Health check path: `/api/health`

### Option 2: Docker (Fly.io, Railway, Cloud Run, DigitalOcean, VPS)
```bash
docker build -t cricket-simulator .
docker run -p 3001:3001 -e PORT=3001 cricket-simulator
```

### Option 3: VPS / Reverse Proxy (Nginx + PM2)
Ensure WebSocket upgrades (`Upgrade` & `Connection` headers) are forwarded to `127.0.0.1:3001` so Socket.IO runs over WebSockets smoothly in production.
