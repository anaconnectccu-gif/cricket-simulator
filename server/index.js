/**
 * Express + Socket.IO Server Entrypoint
 * - Serves REST APIs for the Universal Searchable Cricket Player Database & Franchises
 * - Manages Real-Time Private-Room-Only Multiplayer over Socket.IO
 * - Serves built Vite frontend in production from client/dist
 */

import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import cors from 'cors';
import { Server } from 'socket.io';

// Load local git-ignored .env variables (e.g. GROQ_API_KEY) without extra packages
try {
  const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
} catch {
  // Ignore missing/unreadable local .env
}

import { IPL_FRANCHISES, CUSTOM_STATE_PRESETS } from './data/franchises.js';
import { playerDb } from './db/importer.js';
import { RoomManager, normalizeRoomCode } from './roomManager.js';
import { analyzeAuctionLot, analyzeMatchTactics, isGroqEnabled } from './services/groqAI.js';
import { getDeliveriesForBowler } from './engine/matchEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// ===========================================================================
// REST API — Universal Cricket Player Database & Franchises
// (NOTE: Intentionally NO public rooms/lobby listing endpoint — Private Rooms Only!)
// ===========================================================================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, totalPlayers: playerDb.getAllPlayers().length, groqEnabled: isGroqEnabled() });
});

app.get('/api/franchises', (_req, res) => {
  res.json({
    iplFranchises: IPL_FRANCHISES,
    customStatePresets: CUSTOM_STATE_PRESETS
  });
});

app.get('/api/players/sections', (_req, res) => {
  res.json({
    sections: playerDb.getSectionsSummary(),
    totalPlayers: playerDb.getAllPlayers().length
  });
});

app.get('/api/players/report', (_req, res) => {
  res.json(playerDb.importReport);
});

app.get('/api/players', (req, res) => {
  const {
    q = '',
    section = 'All Players',
    role = 'all',
    nationality = 'all',
    includeLegends = 'true',
    limit = '60',
    offset = '0'
  } = req.query;

  const result = playerDb.search({
    q: String(q),
    section: String(section),
    role: String(role),
    nationality: String(nationality),
    includeLegends: includeLegends !== 'false',
    limit: Math.min(2000, Math.max(1, Number(limit) || 120)),
    offset: Math.max(0, Number(offset) || 0)
  });

  res.json(result);
});

app.get('/api/players/:id', (req, res) => {
  const player = playerDb.getPlayerById(req.params.id);
  if (!player) return res.status(404).json({ error: 'Player not found' });
  res.json(player);
});

app.post('/api/players/custom', (req, res) => {
  try {
    const created = playerDb.addCustomPlayer(req.body);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/players/import', (req, res) => {
  try {
    const { records, sourceUrl } = req.body;
    if (!Array.isArray(records)) return res.status(400).json({ error: 'records array required' });
    const report = playerDb.importBatch(records, sourceUrl || 'Manual JSON Import');
    res.json(report);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Serve static production client build if present
const distDir = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// ===========================================================================
// Socket.IO Real-Time Private-Room Multiplayer
// ===========================================================================
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 25000,
  pingTimeout: 120000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 10 * 60 * 1000
  }
});

const roomManager = new RoomManager(io, { enablePersistence: true });
const cleanupInterval = setInterval(() => roomManager.cleanupStaleRooms(), 15 * 60 * 1000);

io.on('connection', (socket) => {
  let activeRoomCode = null;

  const getRoom = (codeArg) => {
    const code = normalizeRoomCode(codeArg || activeRoomCode);
    if (code && roomManager.rooms.has(code)) {
      const r = roomManager.rooms.get(code);
      r.lastActivityAt = Date.now();
      return r;
    }
    for (const r of roomManager.rooms.values()) {
      if (r.players.some((p) => p.socketId === socket.id && !p.leftServer)) {
        activeRoomCode = r.code;
        socket.join(r.code);
        r.lastActivityAt = Date.now();
        return r;
      }
    }
    return null;
  };

  socket.on('create_room', ({ displayName }, cb) => {
    const { room, player } = roomManager.createRoom({ displayName, socketId: socket.id });
    activeRoomCode = room.code;
    socket.join(room.code);
    if (cb) {
      cb({
        ok: true,
        code: room.code,
        playerId: player.playerId,
        sessionToken: player.sessionToken,
        teamId: player.franchiseId,
        username: player.displayName,
        roomState: roomManager.getPublicRoomState(room)
      });
    }
  });

  socket.on('join_room', ({ code, displayName }, cb) => {
    const res = roomManager.joinRoom({ rawCode: code, displayName, socketId: socket.id });
    if (res.error) {
      if (cb) cb({ ok: false, error: res.error });
      return;
    }
    activeRoomCode = res.room.code;
    socket.join(res.room.code);
    roomManager.broadcastRoom(res.room);
    if (cb) {
      cb({
        ok: true,
        code: res.room.code,
        playerId: res.player.playerId,
        sessionToken: res.player.sessionToken,
        teamId: res.player.franchiseId,
        username: res.player.displayName,
        roomState: roomManager.getPublicRoomState(res.room)
      });
    }
  });

  socket.on('client_ping', (_, cb) => {
    cb?.({ ok: true, ts: Date.now() });
  });

  socket.on('reconnect_room', ({ code, sessionToken, playerId, recoverySnapshot }, cb) => {
    const res = roomManager.reconnect({ rawCode: code, sessionToken, playerId, recoverySnapshot, socketId: socket.id });
    if (res.error) {
      if (cb) {
        cb({
          ok: false,
          error: res.error,
          permanent: Boolean(res.permanent),
          canRecoverFromSnapshot: Boolean(res.canRecoverFromSnapshot)
        });
      }
      return;
    }
    activeRoomCode = res.room.code;
    socket.join(res.room.code);
    if (cb) {
      cb({
        ok: true,
        code: res.room.code,
        playerId: res.player.playerId,
        sessionToken: res.player.sessionToken,
        teamId: res.player.franchiseId,
        username: res.player.displayName,
        roomState: roomManager.getPublicRoomState(res.room)
      });
    }
  });

  socket.on('leave_room', (_, cb) => {
    const room = getRoom();
    if (room) socket.leave(room.code);
    activeRoomCode = null;
    const res = roomManager.leaveRoom(socket.id);
    if (cb) cb(res);
  });

  socket.on('update_config', (patch) => {
    const room = getRoom();
    if (room) roomManager.updateConfig(room, socket.id, patch);
  });

  socket.on('select_franchise', (payload, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.selectFranchise(room, socket.id, payload);
    if (cb) cb(res);
  });

  socket.on('toggle_ready', () => {
    const room = getRoom();
    if (room) roomManager.toggleReady(room, socket.id);
  });

  socket.on('kick_player', ({ targetPlayerId }) => {
    const room = getRoom();
    if (room) roomManager.kickPlayer(room, socket.id, targetPlayerId);
  });

  socket.on('start_auction', (_, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.startAuction(room, socket.id);
    if (cb) cb(res);
  });

  // Auction Controls
  socket.on('auction_bid', ({ customAmount } = {}, cb) => {
    const room = getRoom();
    if (!room || !room.auction) return;
    const p = roomManager.getPlayerBySocket(room, socket.id);
    if (!p) return;
    const res = room.auction.placeBid(p.franchiseId, customAmount);
    if (cb) cb(res);
  });

  socket.on('auction_pass', () => {
    const room = getRoom();
    if (!room || !room.auction) return;
    const p = roomManager.getPlayerBySocket(room, socket.id);
    if (p) room.auction.passPlayer(p.franchiseId);
  });

  socket.on('auction_host_action', ({ action }) => {
    const room = getRoom();
    if (!room || !room.auction) return;
    const p = roomManager.getPlayerBySocket(room, socket.id);
    if (!p || !p.isHost) return;
    if (action === 'toggle_pause') room.auction.togglePause();
    else if (action === 'next_set') room.auction.skipToNextSet();
    else if (action === 'accelerated') room.auction.startAcceleratedRound();
    else if (action === 'force_hammer') room.auction.forceHammer();
    else if (action === 'autofill_finish') {
      room.auction.autoFillRemainingSquads();
      roomManager.transitionToSquadSetup(room);
    }
  });

  // Non-chatbot AI Auction Lot Scout Report
  socket.on('auction_scout_report', async (_, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    const st = room?.auction?.state;
    if (!p || !st || !st.currentPlayer) return cb?.({ ok: false, reason: 'No active lot' });
    const team = st.teams[p.franchiseId];
    const chk = room.auction.canTeamBid(p.franchiseId, st.nextBidAmount);
    const report = await analyzeAuctionLot({
      team,
      player: st.currentPlayer,
      currentBid: st.currentBid,
      nextBidAmount: st.nextBidAmount,
      maxAllowedBid: chk.maxAllowedBid ?? team.purseRemaining,
      maxSquadSize: st.maxSquadSize,
      maxOverseas: st.maxOverseas
    });
    cb?.({ ok: true, report });
  });

  // Two-Way Player Transfer Desk
  socket.on('transfer_sell', (payload, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false, reason: 'Room not found' });
    const res = roomManager.listPlayerForSale(room, socket.id, payload || {});
    cb?.(res);
  });

  socket.on('transfer_accept_listing', (payload, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false, reason: 'Room not found' });
    const res = roomManager.acceptTransferListing(room, socket.id, payload || {});
    cb?.(res);
  });

  socket.on('transfer_decline_listing', (payload, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false });
    const res = roomManager.declineOrCancelListing(room, socket.id, payload || {});
    cb?.(res);
  });

  socket.on('transfer_request', (payload, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false, reason: 'Room not found' });
    const res = roomManager.requestPlayerTransfer(room, socket.id, payload || {});
    cb?.(res);
  });

  socket.on('transfer_respond_request', (payload, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false, reason: 'Room not found' });
    const res = roomManager.respondTransferRequest(room, socket.id, payload || {});
    cb?.(res);
  });

  socket.on('squad_quick_fill', (_, cb) => {
    const room = getRoom();
    if (!room) return cb?.({ ok: false, reason: 'Room not found' });
    const res = roomManager.quickFillMyTeam(room, socket.id);
    cb?.(res);
  });

  // Chat & Reactions
  socket.on('room_chat', ({ text }) => {
    const room = getRoom();
    if (room) roomManager.addChatMessage(room, socket.id, text);
  });

  socket.on('room_reaction', ({ emoji }) => {
    const room = getRoom();
    if (room) roomManager.sendReaction(room, socket.id, emoji);
  });

  // Squad Setup & Tournament
  socket.on('update_squad_setup', (payload, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.updateSquadSetup(room, socket.id, payload);
    if (cb) cb(res);
  });

  socket.on('start_match', (payload, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.startSingleMatch(room, socket.id, payload || {});
    if (cb) cb(res);
  });

  socket.on('start_tournament', ({ mode } = {}, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.startLeagueTournament(room, socket.id, mode || 'LEAGUE');
    if (cb) cb(res);
  });

  socket.on('launch_fixture', ({ fixtureId }, cb) => {
    const room = getRoom();
    if (!room) return;
    const res = roomManager.launchTournamentFixture(room, socket.id, fixtureId);
    if (cb) cb(res);
  });

  socket.on('return_tournament', () => {
    const room = getRoom();
    if (room) roomManager.returnToTournament(room, socket.id);
  });

  socket.on('return_squad_setup', () => {
    const room = getRoom();
    if (room) roomManager.returnToSquadSetup(room, socket.id);
  });

  socket.on('return_lobby', () => {
    const room = getRoom();
    if (room) roomManager.returnToLobby(room, socket.id);
  });

  // Match Simulation Controls
  socket.on('toss_call', ({ call }, cb) => {
    try {
      const room = getRoom();
      const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
      if (!room?.match || !p) {
        if (cb) cb({ ok: false, reason: 'Session reconnecting — please retry in a second.' });
        return;
      }
      const res = room.match.callToss(p.franchiseId, call, { allowHostFallback: Boolean(p.isHost) });
      if (cb) cb(res);
    } catch (err) {
      if (cb) cb({ ok: false, reason: err.message });
    }
  });

  socket.on('toss_decide', ({ decision }, cb) => {
    try {
      const room = getRoom();
      const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
      if (!room?.match || !p) {
        if (cb) cb({ ok: false, reason: 'Session reconnecting — please retry in a second.' });
        return;
      }
      const res = room.match.decideToss(p.franchiseId, decision, { allowHostFallback: Boolean(p.isHost) });
      if (cb) cb(res);
    } catch (err) {
      if (cb) cb({ ok: false, reason: err.message });
    }
  });

  socket.on('match_batting_intent', ({ intent, zone }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.setBattingIntent(p.franchiseId, intent, zone);
      cb?.(res);
    }
  });

  socket.on('match_batting_zone', ({ zone }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.setBattingZone(p.franchiseId, zone);
      cb?.(res);
    }
  });

  socket.on('match_bowling_delivery', ({ delivery, fieldPreset }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.setBowlingDelivery(p.franchiseId, delivery, fieldPreset);
      cb?.(res);
    }
  });

  socket.on('match_field_preset', ({ fieldPreset }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.setFieldPreset(p.franchiseId, fieldPreset);
      cb?.(res);
    }
  });

  socket.on('match_select_batter', ({ batterId }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.selectNextBatter(p.franchiseId, batterId);
      cb?.(res);
    }
  });

  socket.on('match_select_bowler', ({ bowlerId }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.selectNextBowler(p.franchiseId, bowlerId);
      cb?.(res);
    }
  });

  socket.on('match_bowl_now', () => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p?.isHost) room.match.bowlNextBall();
  });

  socket.on('match_sim_over', () => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p?.isHost) room.match.simOver();
  });

  socket.on('match_sim_innings', () => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p?.isHost) room.match.simInnings();
  });

  socket.on('match_drs_review', (_, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.requestDrsReview(p.franchiseId);
      cb?.(res);
    }
  });

  socket.on('match_drs_dismiss', () => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) room.match.dismissDrsPrompt();
  });

  socket.on('match_impact_sub', ({ subOutId, subInId }, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    if (room?.match && p) {
      const res = room.match.applyImpactSub(p.franchiseId, subOutId, subInId);
      cb?.(res);
    }
  });

  // Non-chatbot AI Pre-Ball Tactical Coach
  socket.on('match_tactical_advice', async (_, cb) => {
    const room = getRoom();
    const p = room ? roomManager.getPlayerBySocket(room, socket.id) : null;
    const mState = room?.match?.state;
    const inn = mState?.innings?.[mState.currentInningsNum - 1];
    if (!p || !mState || !inn) return cb?.({ ok: false, reason: 'Live match unavailable' });
    const bowlTeam = inn.bowlingTeamId === mState.homeTeam.franchiseId ? mState.homeTeam : mState.awayTeam;
    const bowler = bowlTeam.xi.find((x) => x.id === inn.currentBowlerId);
    const advice = await analyzeMatchTactics({
      matchState: mState,
      franchiseId: p.franchiseId,
      legalDeliveries: getDeliveriesForBowler(bowler)
    });
    cb?.({ ok: Boolean(advice), advice });
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id);
  });
});

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`Cricket Auction & Match Simulator running on http://${HOST}:${PORT}`);
  console.log(`Loaded ${playerDb.getAllPlayers().length} unique unassigned players across all collections.`);
});

function gracefulShutdown(signal) {
  console.log(`Received ${signal}, shutting down cleanly...`);
  clearInterval(cleanupInterval);
  roomManager.shutdownAll();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
