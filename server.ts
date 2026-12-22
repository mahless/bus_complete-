import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import type { ClientWSMessage } from './src/engine/types.ts';
import type { TitleId } from './src/data/titlesConfig.ts';
import { RoomManager } from './src/server/roomManager.ts';
import { TitlesStore, verifyFirebaseRequestAuth } from './src/server/titlesStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  const titlesStore = new TitlesStore({ persistEnabled: true });
  const roomManager = new RoomManager({ titlesStore });

  // Never allow proxies or PWA service workers to cache dynamic API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  // ==================== REST API ====================

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverNow: Date.now() });
  });

  // Always serve fresh build version metadata so connected clients detect deployments immediately
  app.get('/version.json', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const distVersionPath = path.resolve(__dirname, 'dist', 'version.json');
    if (IS_PRODUCTION && fs.existsSync(distVersionPath)) {
      try {
        const raw = fs.readFileSync(distVersionPath, 'utf-8');
        res.type('application/json').send(raw);
        return;
      } catch {
        // Fall through to default payload
      }
    }
    res.json({ version: 'dev', builtAt: new Date().toISOString() });
  });

  // ==================== Titles API (Server-Authoritative) ====================

  app.get('/api/titles/me', async (req, res) => {
    try {
      const authUser = await verifyFirebaseRequestAuth(req.headers);
      if (!authUser) {
        res.status(401).json({ error: 'يجب تسجيل الدخول بحسابك لعرض الألقاب المحفوظة.' });
        return;
      }
      res.json(titlesStore.getOwnerPayload(authUser.uid));
    } catch (error) {
      console.error('Error in GET /api/titles/me:', error);
      res.status(500).json({ error: 'تعذر تحميل بيانات الألقاب من الخادم.' });
    }
  });

  app.post('/api/titles/equip', async (req, res) => {
    try {
      const authUser = await verifyFirebaseRequestAuth(req.headers);
      if (!authUser) {
        res.status(401).json({ error: 'يجب تسجيل الدخول لتغيير اللقب.' });
        return;
      }
      const rawTitleId = req.body?.titleId;
      const titleId: TitleId | null =
        rawTitleId === null || rawTitleId === undefined || rawTitleId === '' ? null : rawTitleId;
      const result = titlesStore.equipTitle(authUser.uid, titleId);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      roomManager.refreshTitleBadgeForUid(authUser.uid);
      res.json({ badge: result.badge, summary: result.summary });
    } catch (error) {
      console.error('Error in POST /api/titles/equip:', error);
      res.status(500).json({ error: 'تعذر تحديث اللقب على الخادم.' });
    }
  });

  app.post('/api/titles/ack-unlock', async (req, res) => {
    try {
      const authUser = await verifyFirebaseRequestAuth(req.headers);
      if (!authUser) {
        res.status(401).json({ error: 'غير مصرّح.' });
        return;
      }
      const eventIds = Array.isArray(req.body?.eventIds) ? req.body.eventIds : [];
      res.json(titlesStore.acknowledgeUnlocks(authUser.uid, eventIds));
    } catch (error) {
      console.error('Error in POST /api/titles/ack-unlock:', error);
      res.status(500).json({ error: 'تعذر تأكيد الإشعار على الخادم.' });
    }
  });

  app.get('/api/titles/player/:code/:playerId', (req, res) => {
    const summary = roomManager.getPlayerPublicTitles(req.params.code, req.params.playerId);
    if (!summary) {
      res.status(404).json({ error: 'تعذر العثور على بيانات ألقاب هذا اللاعب.' });
      return;
    }
    res.json({ summary });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomManager.listActiveRooms() });
  });

  app.get('/api/rooms/:code/status', (req, res) => {
    const summary = roomManager.getRoomSummary(req.params.code);
    res.json(summary);
  });

  app.delete('/api/rooms/:code', (req, res) => {
    const { playerId, sessionToken } = req.body ?? {};
    const result = roomManager.deleteRoom(req.params.code, {
      playerId: typeof playerId === 'string' ? playerId : undefined,
      sessionToken: typeof sessionToken === 'string' ? sessionToken : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/rooms', async (req, res) => {
    const authUser = await verifyFirebaseRequestAuth(req.headers);
    const { playerName, avatarId, totalRounds, initialUsedLetters } = req.body ?? {};
    const result = roomManager.createRoom({
      playerName,
      avatarId,
      totalRounds,
      initialUsedLetters,
      verifiedUid: authUser?.uid,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      room: result.room,
      playerId: result.playerId,
      sessionToken: result.sessionToken,
    });
  });

  app.post('/api/rooms/:code/join', async (req, res) => {
    const authUser = await verifyFirebaseRequestAuth(req.headers);
    const { playerName, avatarId } = req.body ?? {};
    const result = roomManager.joinRoom({
      code: req.params.code,
      playerName,
      avatarId,
      verifiedUid: authUser?.uid,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      room: result.room,
      playerId: result.playerId,
      sessionToken: result.sessionToken,
    });
  });

  app.post('/api/rooms/:code/reconnect', async (req, res) => {
    const authUser = await verifyFirebaseRequestAuth(req.headers);
    const { playerId, sessionToken } = req.body ?? {};
    if (typeof playerId !== 'string' || typeof sessionToken !== 'string') {
      res.status(400).json({ error: 'بيانات الجلسة غير مكتملة.' });
      return;
    }
    const result = roomManager.reconnectPlayer({
      code: req.params.code,
      playerId,
      sessionToken,
      verifiedUid: authUser?.uid,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ room: result.room });
  });

  app.post('/api/rooms/:code/bind-auth', async (req, res) => {
    const authUser = await verifyFirebaseRequestAuth(req.headers);
    if (!authUser) {
      res.status(401).json({ error: 'تعذر التحقق من حساب المستخدم.' });
      return;
    }
    const { playerId, sessionToken } = req.body ?? {};
    if (typeof playerId !== 'string' || typeof sessionToken !== 'string') {
      res.status(400).json({ error: 'بيانات الجلسة غير مكتملة.' });
      return;
    }
    const result = roomManager.bindVerifiedUid({
      code: req.params.code,
      playerId,
      sessionToken,
      verifiedUid: authUser.uid,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ room: result.room });
  });

  // Explicit JSON 404 for unknown /api routes so they never fall through to Vite/SPA HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: 'المسار المطلوب غير متوفر على الخادم.',
      path: req.path,
    });
  });

  // ==================== Frontend Serving ====================

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const NO_CACHE_FILES = new Set([
      'index.html',
      'sw.js',
      'registerSW.js',
      'manifest.webmanifest',
      'version.json',
    ]);
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (NO_CACHE_FILES.has(baseName)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // ==================== HTTP + WebSocket Server ====================

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as ClientWSMessage;
        if (!parsed || typeof parsed.type !== 'string') return;

        switch (parsed.type) {
          case 'ping':
            if (ws.readyState === ws.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'pong',
                  clientTime: parsed.clientTime,
                  serverNow: Date.now(),
                }),
              );
            }
            break;
          case 'auth:subscribe':
            roomManager.subscribeSocket(ws, parsed.roomCode, parsed.playerId, parsed.sessionToken);
            break;
          case 'player:toggle_ready':
            roomManager.handleToggleReady(ws);
            break;
          case 'player:update_profile':
            roomManager.handleUpdateProfile(ws, parsed.name, parsed.avatarId);
            break;
          case 'room:update_settings':
            roomManager.handleUpdateSettings(ws, {
              totalRounds: parsed.totalRounds,
              categories: parsed.categories,
            });
            break;
          case 'room:start_round':
          case 'room:next_round':
            roomManager.handleStartRound(ws);
            break;
          case 'round:sync_answers':
            roomManager.handleSyncAnswers(ws, parsed.answers);
            break;
          case 'round:autobus_complete':
            roomManager.handleAutobusComplete(ws, parsed.answers);
            break;
          case 'review:cast_vote':
            roomManager.handleCastVote(ws, parsed.answerKey, parsed.approve);
            break;
          case 'review:cast_bulk_votes':
            roomManager.handleCastBulkVotes(ws, parsed.votes);
            break;
          case 'review:set_duplicate':
            roomManager.handleSetDuplicate(ws, parsed.answerKey, parsed.isDuplicate);
            break;
          case 'review:finalize_voting':
            roomManager.handleFinalizeVoting(ws);
            break;
          case 'room:claim_host':
            roomManager.handleClaimHost(ws);
            break;
          case 'room:play_again':
            roomManager.handlePlayAgain(ws);
            break;
          case 'room:leave':
            roomManager.handleLeaveRoom(ws);
            break;
          case 'challenge:submit_answer':
            roomManager.handleSubmitChallengeAnswer(ws, parsed.answer);
            break;
          case 'challenge:review_submission':
            roomManager.handleReviewChallengeSubmission(ws, parsed.playerId, parsed.approve);
            break;
          case 'challenge:close_no_winner':
            roomManager.handleCloseChallengeNoWinner(ws);
            break;
          case 'challenge:dismiss':
            roomManager.handleDismissChallenge(ws);
            break;
        }
      } catch (error) {
        console.error('WebSocket message handling error:', error);
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });

    ws.on('error', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Autobus Complete server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
