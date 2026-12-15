import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { ClientMessage } from './shared/types/protocol';
import { GameRoom } from './server/GameRoom';
import { Matchmaker } from './server/Matchmaker';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const STANDALONE = process.env.STANDALONE_SERVER === 'true';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  // Optional CORS for independently deployed backend
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.length === 0 || allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  const matchmaker = new Matchmaker();

  // REST API for health checks and friend/public room inspection
  app.get('/api/health', (_req, res) => {
    const rooms = matchmaker.listPublicRooms();
    res.json({
      status: 'ok',
      game: 'Dropzone: Last Survivor',
      activeRooms: rooms.length,
      onlinePlayers: rooms.reduce((sum, r) => sum + r.humanCount, 0),
    });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: matchmaker.listPublicRooms() });
  });

  app.post('/api/rooms/create', (_req, res) => {
    const info = matchmaker.createFriendRoom();
    res.status(201).json({ room: info });
  });

  // Frontend serving (Vite dev middleware in dev, static dist/ in prod, skipped if standalone backend)
  if (!STANDALONE) {
    if (!IS_PROD) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);

  // Authoritative Multiplayer WebSocket Server on /ws
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 4096,
  });

  wss.on('connection', (ws: WebSocket) => {
    let activeRoom: GameRoom | null = null;
    let activePlayerId: string | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'join') {
        if (activeRoom && activePlayerId) {
          activeRoom.handleClientMessage(activePlayerId, { type: 'leave' });
          activeRoom = null;
          activePlayerId = null;
        }
        const joined = matchmaker.joinMatch(ws, msg);
        if (!joined) {
          ws.send(JSON.stringify({ type: 'error', message: 'Match room is full. Please try again.' }));
          return;
        }
        activeRoom = joined.room;
        activePlayerId = joined.playerId;
        return;
      }

      if (activeRoom && activePlayerId) {
        activeRoom.handleClientMessage(activePlayerId, msg);
      }
    });

    ws.on('close', () => {
      if (activeRoom && activePlayerId) {
        activeRoom.handleDisconnect(activePlayerId);
      }
    });

    ws.on('error', () => {
      if (activeRoom && activePlayerId) {
        activeRoom.handleDisconnect(activePlayerId);
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Dropzone Server] Listening on http://0.0.0.0:${PORT} (WS: /ws)`);
  });
}

bootstrap().catch((err) => {
  console.error('[Dropzone Server] Fatal startup error:', err);
  process.exit(1);
});
