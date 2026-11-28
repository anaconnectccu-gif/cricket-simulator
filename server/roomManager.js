/**
 * Private-Room-Only Multiplayer Room Manager
 * - Strictly private rooms accessed ONLY via unique 6-digit hyphenated code (X-X-X-X-X-X)
 * - Lobby requires 2 to 10 real human players (zero lobby bots)
 * - Enforces hard 11-player squad cap (MAX_SQUAD_SIZE = 11)
 * - Atomic Two-Way Transfer Desk (Sell Listings + Buy Requests + Counter-Offers)
 * - Persists up to 100 chat messages across all phases + explicit Leave Server AI takeover
 */

import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { IPL_FRANCHISES, CUSTOM_STATE_PRESETS } from './data/franchises.js';
import { playerDb } from './db/importer.js';
import { AuctionEngine, MAX_SQUAD_SIZE, MIN_BASE_RESERVE_LAKHS, formatLakhs, recomputeTeamCounters } from './engine/auctionEngine.js';
import { MatchEngine, autoSelectPlayingXI } from './engine/matchEngine.js';
import { TournamentEngine } from './engine/tournamentEngine.js';

const DEFAULT_SNAPSHOT_PATH = new URL('./data/roomsSnapshot.json', import.meta.url);

function generateHyphenatedCode(existingSet) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const digits = Array.from({ length: 6 }, () => Math.floor(Math.random() * 10)).join('-');
    if (!existingSet.has(digits)) return digits;
  }
  return String(Date.now()).slice(-6).split('').join('-');
}

export function normalizeRoomCode(raw) {
  const digitsOnly = String(raw || '').replace(/[^0-9]/g, '');
  if (digitsOnly.length !== 6) return null;
  return digitsOnly.split('').join('-');
}

export class RoomManager {
  constructor(io, { enablePersistence = false, snapshotPath = DEFAULT_SNAPSHOT_PATH } = {}) {
    this.io = io;
    this.rooms = new Map();
    this.enablePersistence = enablePersistence;
    this.snapshotPath = snapshotPath;
    this.persistTimer = null;
    if (this.enablePersistence) {
      this.loadSnapshots();
    }
  }

  schedulePersist(delayMs = 1200) {
    if (!this.enablePersistence || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.saveSnapshotNow();
    }, delayMs);
    this.persistTimer.unref?.();
  }

  serializeRoom(room) {
    return {
      code: room.code,
      phase: room.phase,
      locked: room.locked,
      createdAt: room.createdAt,
      lastActivityAt: room.lastActivityAt,
      config: room.config,
      players: room.players.map((p) => ({ ...p, connected: false, socketId: null })),
      kickedTokens: Array.from(room.kickedTokens || []),
      chatMessages: room.chatMessages || [],
      franchises: room.franchises || [],
      playerPool: room.auction ? [] : (room.playerPool || []),
      transfers: room.transfers || { listings: [], requests: [] },
      squadsSetup: room.squadsSetup || {},
      activeFixtureId: room.activeFixtureId || null,
      auction: room.auction ? room.auction.toSnapshot() : null,
      match: room.match ? room.match.toSnapshot() : null,
      tournament: room.tournament ? room.tournament.toSnapshot() : null
    };
  }

  saveSnapshotNow() {
    if (!this.enablePersistence || !this.snapshotPath) return;
    try {
      const targetUrl = this.snapshotPath instanceof URL ? this.snapshotPath : path.resolve(String(this.snapshotPath));
      const payload = {
        savedAt: Date.now(),
        rooms: Array.from(this.rooms.values()).map((r) => this.serializeRoom(r))
      };
      const tmpPath = this.snapshotPath instanceof URL
        ? new URL(`${this.snapshotPath.href}.tmp`)
        : `${targetUrl}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpPath, targetUrl);
    } catch {
      // Non-fatal persistence safeguard
    }
  }

  loadSnapshots() {
    if (!this.snapshotPath) return;
    try {
      const targetUrl = this.snapshotPath instanceof URL ? this.snapshotPath : path.resolve(String(this.snapshotPath));
      if (!fs.existsSync(targetUrl)) return;
      const raw = JSON.parse(fs.readFileSync(targetUrl, 'utf8'));
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      for (const s of raw.rooms || []) {
        if (!s?.code || (s.lastActivityAt || s.createdAt || 0) < cutoff) continue;
        const room = {
          code: s.code,
          phase: s.phase || 'LOBBY',
          locked: Boolean(s.locked),
          createdAt: s.createdAt || Date.now(),
          lastActivityAt: s.lastActivityAt || Date.now(),
          config: s.config,
          players: (s.players || []).map((p) => ({ ...p, connected: false, socketId: null })),
          kickedTokens: new Set(s.kickedTokens || []),
          chatMessages: s.chatMessages || [],
          franchises: s.franchises || [],
          playerPool: s.playerPool || [],
          auction: null,
          transfers: s.transfers || { listings: [], requests: [] },
          squadsSetup: s.squadsSetup || {},
          match: null,
          activeFixtureId: s.activeFixtureId || null,
          tournament: null
        };
        if (s.auction) {
          room.auction = AuctionEngine.fromSnapshot(room, s.auction, () => {
            if (room.auction?.state?.status === 'COMPLETED' && room.phase === 'AUCTION') {
              this.transitionToSquadSetup(room);
            } else {
              this.broadcastRoom(room);
            }
          });
        }
        if (s.tournament) {
          room.tournament = TournamentEngine.fromSnapshot(s.tournament);
        }
        if (s.match) {
          room.match = MatchEngine.fromSnapshot(s.match, () => {
            if (room.match?.state?.phaseStatus === 'COMPLETED' && room.activeFixtureId && room.tournament) {
              room.tournament.recordMatchResult(room.activeFixtureId, room.match.state);
            }
            this.broadcastRoom(room);
          }, true);
        }
        this.rooms.set(room.code, room);
      }
      if (this.rooms.size > 0) {
        console.log(`Restored ${this.rooms.size} active room(s) from snapshot.`);
      }
    } catch {
      // Ignore corrupt snapshot gracefully
    }
  }

  syncPresenceTimers(room) {
    const anyHumanOnline = room.players.some((p) => !p.leftServer && p.connected);
    if (room.auction && room.phase === 'AUCTION') {
      room.auction.setSystemPaused(!anyHumanOnline);
    }
    if (room.match && room.phase === 'MATCH') {
      room.match.setSystemPaused(!anyHumanOnline);
    }
  }

  createRoom({ displayName, socketId }) {
    const code = generateHyphenatedCode(this.rooms);
    const playerId = uuidv4();
    const sessionToken = uuidv4();
    const defaultFranchise = IPL_FRANCHISES[0];

    const host = {
      playerId,
      sessionToken,
      socketId,
      displayName: (displayName || 'Host').trim().slice(0, 24),
      isHost: true,
      ready: true,
      connected: true,
      leftServer: false,
      franchiseId: defaultFranchise.id,
      customTeam: null
    };

    const room = {
      code,
      phase: 'LOBBY', // LOBBY | AUCTION | SQUAD_SETUP | MATCH | TOURNAMENT
      locked: false,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      config: {
        matchOvers: 20,
        startingPurseLakhs: 12500,
        minSquadSize: MAX_SQUAD_SIZE,
        maxSquadSize: MAX_SQUAD_SIZE,
        includeLegends: true,
        impactPlayerRule: true,
        dewFactor: true,
        poolScope: 'ipl_universe'
      },
      players: [host],
      kickedTokens: new Set(),
      chatMessages: [],
      franchises: [],
      playerPool: [],
      auction: null,
      transfers: {
        listings: [], // { id, playerId, playerName, primaryRole, isOverseas, overall, sellerFranchiseId, sellerShortName, targetFranchiseId ('ALL'|fid), priceLakhs, createdAt }
        requests: []  // { id, playerId, playerName, primaryRole, isOverseas, overall, buyerFranchiseId, buyerShortName, sellerFranchiseId, sellerShortName, offerPriceLakhs, counterPriceLakhs, status ('PENDING'|'COUNTERED'), createdAt }
      },
      squadsSetup: {},
      match: null,
      activeFixtureId: null,
      tournament: null
    };

    this.rooms.set(code, room);
    this.saveSnapshotNow();
    return { room, player: host };
  }

  joinRoom({ rawCode, displayName, socketId }) {
    const code = normalizeRoomCode(rawCode);
    if (!code || !this.rooms.has(code)) {
      return { error: 'Invalid or expired private room code. Check the 6-digit X-X-X-X-X-X code.' };
    }
    const room = this.rooms.get(code);
    if (room.locked) return { error: 'Room is locked by the host.' };
    if (room.phase !== 'LOBBY') return { error: 'Auction or match has already started in this room.' };
    if (room.players.length >= 10) return { error: 'Room is full (maximum 10 human managers).' };

    const cleanName = (displayName || `Manager ${room.players.length + 1}`).trim().slice(0, 24);
    if (room.players.some((p) => p.displayName.toLowerCase() === cleanName.toLowerCase())) {
      return { error: 'Display name already taken in this room.' };
    }

    const usedIds = new Set(room.players.map((p) => p.franchiseId));
    const availableFranchise = IPL_FRANCHISES.find((f) => !usedIds.has(f.id)) || IPL_FRANCHISES[room.players.length % 10];

    const player = {
      playerId: uuidv4(),
      sessionToken: uuidv4(),
      socketId,
      displayName: cleanName,
      isHost: false,
      ready: false,
      connected: true,
      leftServer: false,
      franchiseId: availableFranchise.id,
      customTeam: null
    };
    room.players.push(player);
    room.lastActivityAt = Date.now();
    this.addSystemChat(room, `${cleanName} joined the private table as ${availableFranchise.shortName}.`);
    return { room, player };
  }

  rehydrateFromClientSnapshot({ code, sessionToken, playerId, recoverySnapshot, socketId }) {
    if (!recoverySnapshot || normalizeRoomCode(recoverySnapshot.code) !== code) return null;
    const rawPlayers = Array.isArray(recoverySnapshot.players) ? recoverySnapshot.players : [];
    const meIdx = rawPlayers.findIndex((p) => p.playerId === playerId);
    if (meIdx === -1 || rawPlayers.length === 0) return null;

    const config = recoverySnapshot.config || {
      matchOvers: 20,
      startingPurseLakhs: 12500,
      minSquadSize: MAX_SQUAD_SIZE,
      maxSquadSize: MAX_SQUAD_SIZE,
      includeLegends: true,
      impactPlayerRule: true,
      dewFactor: true,
      poolScope: 'ipl_universe'
    };

    const players = rawPlayers.map((p) => {
      const isMe = p.playerId === playerId;
      return {
        playerId: p.playerId,
        sessionToken: isMe ? (sessionToken || uuidv4()) : null,
        pendingClaim: !isMe,
        socketId: isMe ? socketId : null,
        displayName: p.displayName || 'Manager',
        isHost: Boolean(p.isHost),
        ready: Boolean(p.ready),
        connected: isMe,
        leftServer: false,
        franchiseId: p.franchiseId,
        customTeam: p.customTeam || null
      };
    });

    const aSnap = recoverySnapshot.auction;
    const teamsMap = aSnap?.teams || {};
    const franchises = Object.values(teamsMap).map((t) => ({
      id: t.franchiseId,
      franchiseId: t.franchiseId,
      name: t.name,
      shortName: t.shortName,
      primaryColor: t.primaryColor,
      secondaryColor: t.secondaryColor,
      state: t.state,
      venue: t.venue,
      pitchProfile: t.pitchProfile,
      ownerId: t.ownerId,
      ownerName: t.ownerName,
      isAI: Boolean(t.isAI)
    }));

    const room = {
      code,
      phase: recoverySnapshot.phase || 'LOBBY',
      locked: Boolean(recoverySnapshot.locked),
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      config,
      players,
      kickedTokens: new Set(),
      chatMessages: Array.isArray(recoverySnapshot.chatMessages) ? recoverySnapshot.chatMessages.slice(-100) : [],
      franchises,
      playerPool: [],
      auction: null,
      transfers: recoverySnapshot.transfers || { listings: [], requests: [] },
      squadsSetup: recoverySnapshot.squadsSetup || {},
      match: null,
      activeFixtureId: recoverySnapshot.activeFixtureId || null,
      tournament: null
    };

    if (aSnap) {
      const resolveIds = (ids) => (Array.isArray(ids) ? ids.map((id) => playerDb.getPlayerById(id)).filter(Boolean) : []);
      let queue = resolveIds(aSnap.queueIds);
      if (queue.length === 0) {
        queue = playerDb.buildAuctionPool({
          includeLegends: config.includeLegends,
          poolScope: config.poolScope
        });
      }
      const unsoldPool = resolveIds(aSnap.unsoldIds);
      const auctionState = {
        status: aSnap.status || 'LIVE',
        round: aSnap.round || 'MAIN',
        queue,
        currentIndex: typeof aSnap.currentIndex === 'number' ? aSnap.currentIndex : 0,
        currentPlayer: aSnap.currentPlayer || queue[0] || null,
        currentBid: aSnap.currentBid || 0,
        nextBidAmount: aSnap.nextBidAmount || 0,
        highestBidderId: aSnap.highestBidderId || null,
        highestBidderName: aSnap.highestBidderName || null,
        passedTeams: aSnap.passedTeams || [],
        bidHistory: aSnap.bidHistory || [],
        unsoldPool,
        soldLog: aSnap.soldLog || [],
        teams: teamsMap,
        timeLeftMs: aSnap.timeLeftMs ?? 10000,
        gavelStage: aSnap.gavelStage || 'OPEN',
        lastEvent: aSnap.lastEvent || null,
        minSquadSize: aSnap.minSquadSize || MAX_SQUAD_SIZE,
        maxSquadSize: aSnap.maxSquadSize || MAX_SQUAD_SIZE,
        maxOverseas: aSnap.maxOverseas || 8
      };
      room.auction = AuctionEngine.fromSnapshot(room, auctionState, () => {
        if (room.auction?.state?.status === 'COMPLETED' && room.phase === 'AUCTION') {
          this.transitionToSquadSetup(room);
        } else {
          this.broadcastRoom(room);
        }
      });
    }

    if (recoverySnapshot.tournament) {
      room.tournament = TournamentEngine.fromSnapshot(recoverySnapshot.tournament, config.matchOvers);
    }

    if (recoverySnapshot.match) {
      const m = recoverySnapshot.match;
      room.match = MatchEngine.fromSnapshot({
        matchId: m.matchId,
        totalOvers: m.totalOvers,
        maxBowlerOvers: m.maxBowlerOvers,
        isSuperOver: m.isSuperOver,
        impactPlayerRule: m.impactPlayerRule,
        dewFactor: m.dewFactor,
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        state: m
      }, () => {
        if (room.match?.state?.phaseStatus === 'COMPLETED' && room.activeFixtureId && room.tournament) {
          room.tournament.recordMatchResult(room.activeFixtureId, room.match.state);
        }
        this.broadcastRoom(room);
      }, false);
    }

    this.rooms.set(code, room);
    this.syncPresenceTimers(room);
    this.saveSnapshotNow();
    return { room, player: players[meIdx] };
  }

  reconnect({ rawCode, sessionToken, playerId, recoverySnapshot, socketId }) {
    const code = normalizeRoomCode(rawCode);
    if (!code) return { error: 'Invalid room code', permanent: true };
    if (!this.rooms.has(code)) {
      if (recoverySnapshot) {
        const restored = this.rehydrateFromClientSnapshot({ code, sessionToken, playerId, recoverySnapshot, socketId });
        if (restored) {
          this.broadcastRoom(restored.room);
          return restored;
        }
      }
      return { error: 'Room not currently active on server.', canRecoverFromSnapshot: true, permanent: false };
    }
    const room = this.rooms.get(code);
    if (room.kickedTokens.has(sessionToken)) return { error: 'You were removed from this room.', permanent: true };
    let player = room.players.find((p) => p.sessionToken === sessionToken && !p.leftServer);
    if (!player && playerId) {
      // Allow re-claiming seat in a snapshot-restored room by original playerId
      player = room.players.find((p) => p.pendingClaim && p.playerId === playerId && !p.leftServer);
      if (player) {
        player.sessionToken = sessionToken || uuidv4();
        player.pendingClaim = false;
      }
    }
    if (!player) return { error: 'Session expired or already left.', permanent: true };

    player.socketId = socketId;
    player.connected = true;
    room.lastActivityAt = Date.now();
    this.syncPresenceTimers(room);
    this.saveSnapshotNow();
    this.broadcastRoom(room);
    return { room, player };
  }

  handleDisconnect(socketId) {
    for (const room of this.rooms.values()) {
      const p = room.players.find((x) => x.socketId === socketId);
      if (p && !p.leftServer) {
        p.connected = false;
        this.syncPresenceTimers(room);
        this.schedulePersist(400);
        this.broadcastRoom(room);
      }
    }
  }

  leaveRoom(socketId) {
    for (const [code, room] of this.rooms.entries()) {
      const idx = room.players.findIndex((x) => x.socketId === socketId);
      if (idx === -1) continue;
      const p = room.players[idx];
      const wasHost = p.isHost;

      if (room.phase === 'LOBBY') {
        room.players.splice(idx, 1);
        if (room.players.length === 0) {
          this.rooms.delete(code);
          return { ok: true };
        }
        if (wasHost) {
          room.players[0].isHost = true;
          room.players[0].ready = true;
        }
        this.addSystemChat(room, `${p.displayName} left the lobby.`);
        this.broadcastRoom(room);
        return { ok: true };
      }

      // Mid-game Leave Server: hand team to AI Manager so remaining friends never deadlock
      p.leftServer = true;
      p.connected = false;
      p.socketId = null;
      p.isHost = false;

      if (wasHost) {
        const nextHuman = room.players.find((x) => !x.leftServer);
        if (nextHuman) {
          nextHuman.isHost = true;
        }
      }

      if (room.auction?.state?.teams?.[p.franchiseId]) {
        const t = room.auction.state.teams[p.franchiseId];
        t.isAI = true;
        t.ownerName = `${p.displayName} (AI)`;
        room.auction.scheduleAITakeoverBid();
      }
      if (room.squadsSetup?.[p.franchiseId]) {
        room.squadsSetup[p.franchiseId].ready = true;
      }
      if (room.match) {
        room.match.markTeamAI(p.franchiseId, true);
      }

      this.addSystemChat(room, `${p.displayName} left the server — AI Manager took over ${p.franchiseId}.`);
      this.broadcastRoom(room);
      return { ok: true };
    }
    return { ok: false };
  }

  getPlayerBySocket(room, socketId) {
    return room.players.find((p) => p.socketId === socketId && !p.leftServer);
  }

  addSystemChat(room, text) {
    room.chatMessages.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: 'SYSTEM',
      teamShort: 'INFO',
      teamColor: '#FACC15',
      isSystem: true,
      text: String(text || '').slice(0, 200),
      timestamp: Date.now()
    });
    if (room.chatMessages.length > 100) room.chatMessages.shift();
  }

  updateConfig(room, socketId, patch) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || !p.isHost || room.phase !== 'LOBBY') return;
    if ([5, 10, 20].includes(Number(patch.matchOvers))) room.config.matchOvers = Number(patch.matchOvers);
    if (patch.startingPurseLakhs >= 5000 && patch.startingPurseLakhs <= 30000) {
      room.config.startingPurseLakhs = Number(patch.startingPurseLakhs);
    }
    // Hard 11-player cap
    room.config.minSquadSize = MAX_SQUAD_SIZE;
    room.config.maxSquadSize = MAX_SQUAD_SIZE;
    if (typeof patch.includeLegends === 'boolean') room.config.includeLegends = patch.includeLegends;
    if (typeof patch.impactPlayerRule === 'boolean') room.config.impactPlayerRule = patch.impactPlayerRule;
    if (typeof patch.dewFactor === 'boolean') room.config.dewFactor = patch.dewFactor;
    if (['ipl_universe', 'ipl_register_only'].includes(patch.poolScope)) room.config.poolScope = patch.poolScope;
    if (typeof patch.locked === 'boolean') room.locked = patch.locked;
    room.lastActivityAt = Date.now();
    this.broadcastRoom(room);
  }

  addChatMessage(room, socketId, text) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || !text || !text.trim()) return;
    const fMeta = p.customTeam || IPL_FRANCHISES.find((f) => f.id === p.franchiseId);
    room.chatMessages.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: p.displayName,
      teamShort: fMeta?.shortName || p.franchiseId,
      teamColor: fMeta?.primaryColor || '#FACC15',
      isSystem: false,
      text: text.trim().slice(0, 180),
      timestamp: Date.now()
    });
    if (room.chatMessages.length > 100) room.chatMessages.shift();
    room.lastActivityAt = Date.now();
    this.broadcastRoom(room);
  }

  sendReaction(room, socketId, emoji) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || !emoji) return;
    this.io.to(room.code).emit('room_reaction', {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: p.displayName,
      emoji
    });
  }

  selectFranchise(room, socketId, { franchiseId, customState }) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || room.phase !== 'LOBBY') return { ok: false, reason: 'Cannot change team after start' };

    if (customState) {
      const preset = CUSTOM_STATE_PRESETS.find((c) => c.state === customState.state) || CUSTOM_STATE_PRESETS[0];
      const customId = `CUST_${preset.shortName}_${p.playerId.slice(0, 4).toUpperCase()}`;
      p.franchiseId = customId;
      p.customTeam = {
        id: customId,
        name: (customState.teamName || preset.defaultName).trim().slice(0, 28),
        shortName: (customState.shortName || preset.shortName).trim().toUpperCase().slice(0, 4),
        state: preset.state,
        venue: preset.venue,
        pitchSummary: preset.pitchSummary,
        primaryColor: customState.primaryColor || preset.primaryColor,
        secondaryColor: preset.secondaryColor,
        accentGlow: 'rgba(16, 185, 129, 0.25)',
        pitchProfile: preset.pitchProfile
      };
    } else {
      const takenBy = room.players.find((other) => other.playerId !== p.playerId && other.franchiseId === franchiseId);
      if (takenBy) return { ok: false, reason: `Already claimed by ${takenBy.displayName}` };
      const valid = IPL_FRANCHISES.find((f) => f.id === franchiseId);
      if (!valid) return { ok: false, reason: 'Invalid franchise' };
      p.franchiseId = valid.id;
      p.customTeam = null;
    }

    this.broadcastRoom(room);
    return { ok: true };
  }

  toggleReady(room, socketId) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || room.phase !== 'LOBBY') return;
    p.ready = !p.ready;
    this.broadcastRoom(room);
  }

  kickPlayer(room, hostSocketId, targetPlayerId) {
    const host = this.getPlayerBySocket(room, hostSocketId);
    if (!host || !host.isHost) return;
    const idx = room.players.findIndex((p) => p.playerId === targetPlayerId && !p.isHost);
    if (idx === -1) return;
    const [removed] = room.players.splice(idx, 1);
    room.kickedTokens.add(removed.sessionToken);
    if (removed.socketId) {
      this.io.to(removed.socketId).emit('kicked', { reason: 'Removed by host' });
    }
    this.addSystemChat(room, `${removed.displayName} was removed by the host.`);
    this.broadcastRoom(room);
  }

  startAuction(room, socketId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return { ok: false, reason: 'Only host can start' };
    if (room.players.length < 2) {
      return { ok: false, reason: 'At least 2 real human players are required to start. Share your 6-digit code!' };
    }
    const disconnected = room.players.filter((p) => !p.connected);
    if (disconnected.length > 0) {
      return { ok: false, reason: `Waiting for disconnected player(s): ${disconnected.map((d) => d.displayName).join(', ')}` };
    }
    const unready = room.players.filter((p) => !p.isHost && !p.ready);
    if (unready.length > 0) {
      return { ok: false, reason: `Waiting for ready-up: ${unready.map((u) => u.displayName).join(', ')}` };
    }

    const franchises = [];
    for (const human of room.players) {
      if (human.customTeam) {
        franchises.push({
          ...human.customTeam,
          ownerId: human.playerId,
          ownerName: human.displayName,
          isAI: false
        });
      } else {
        const base = IPL_FRANCHISES.find((f) => f.id === human.franchiseId);
        franchises.push({
          ...base,
          ownerId: human.playerId,
          ownerName: human.displayName,
          isAI: false
        });
      }
    }

    room.franchises = franchises;
    room.playerPool = playerDb.buildAuctionPool({
      includeLegends: room.config.includeLegends,
      poolScope: room.config.poolScope
    });
    room.transfers = { listings: [], requests: [] };
    room.phase = 'AUCTION';
    room.auction = new AuctionEngine(room, () => {
      if (room.auction?.state?.status === 'COMPLETED' && room.phase === 'AUCTION') {
        this.transitionToSquadSetup(room);
      } else {
        this.broadcastRoom(room);
      }
    });
    room.auction.start();
    this.addSystemChat(room, 'LIVE AUCTION STARTED! Cap is strictly 11 players per squad.');
    this.broadcastRoom(room);
    return { ok: true };
  }

  // =========================================================================
  // Two-Way Player Transfer Desk (Sell Listings + Buy Requests + Counter-Offer)
  // =========================================================================
  canBuyerAcquirePlayer(room, buyerTeam, player, priceLakhs) {
    if (!buyerTeam) return { ok: false, reason: 'Buyer team not found' };
    if (buyerTeam.squad.length >= MAX_SQUAD_SIZE) {
      return { ok: false, reason: 'Your squad is full (11/11). Sell a player to open a slot.' };
    }
    if (player.isOverseas && buyerTeam.overseasCount >= 8) {
      return { ok: false, reason: 'Overseas limit reached (max 8 overseas players)' };
    }
    const price = Number(priceLakhs);
    if (!Number.isInteger(price) || price < 10) {
      return { ok: false, reason: 'Price must be an integer >= ₹10 L' };
    }
    const slotsAfter = Math.max(0, MAX_SQUAD_SIZE - (buyerTeam.squad.length + 1));
    const minReserve = slotsAfter * MIN_BASE_RESERVE_LAKHS;
    const maxAllowed = buyerTeam.purseRemaining - minReserve;
    if (price > buyerTeam.purseRemaining) {
      return { ok: false, reason: 'Insufficient purse balance' };
    }
    if (price > maxAllowed) {
      return { ok: false, reason: `Purse reserve guard: keep ${formatLakhs(minReserve)} for remaining ${slotsAfter} slot(s)` };
    }
    return { ok: true, price };
  }

  executeAtomicTransfer(room, sellerFid, buyerFid, playerId, priceLakhs) {
    const teams = room.auction?.state?.teams;
    if (!teams) return { ok: false, reason: 'Teams unavailable' };
    const seller = teams[sellerFid];
    const buyer = teams[buyerFid];
    if (!seller || !buyer || sellerFid === buyerFid) return { ok: false, reason: 'Invalid teams' };

    const playerIdx = seller.squad.findIndex((p) => p.id === playerId);
    if (playerIdx === -1) return { ok: false, reason: 'Seller no longer owns this player' };
    const player = seller.squad[playerIdx];

    const chk = this.canBuyerAcquirePlayer(room, buyer, player, priceLakhs);
    if (!chk.ok) return chk;

    // Atomic move
    seller.squad.splice(playerIdx, 1);
    const movedPlayer = {
      ...player,
      franchiseId: buyer.franchiseId,
      currentOwner: buyer.shortName,
      squadMembership: buyer.name,
      soldPrice: chk.price,
      auctionStatus: 'transferred'
    };
    buyer.squad.push(movedPlayer);
    buyer.purseRemaining -= chk.price;
    seller.purseRemaining += chk.price;
    recomputeTeamCounters(seller);
    recomputeTeamCounters(buyer);

    // Clear all pending listings & requests involving this player
    room.transfers.listings = room.transfers.listings.filter((l) => l.playerId !== playerId);
    room.transfers.requests = room.transfers.requests.filter((r) => r.playerId !== playerId);

    // Refresh SquadSetup if active so traded players stay synchronized
    if (room.phase === 'SQUAD_SETUP') {
      for (const t of [seller, buyer]) {
        const auto = autoSelectPlayingXI(t.squad);
        room.squadsSetup[t.franchiseId] = {
          franchiseId: t.franchiseId,
          xiIds: auto ? auto.xiIds : t.squad.slice(0, 11).map((x) => x.id),
          captainId: auto ? auto.captainId : t.squad[0]?.id,
          wkId: auto ? auto.wkId : t.squad[0]?.id,
          ready: Boolean(t.isAI)
        };
      }
    }

    this.addSystemChat(room, `TRANSFER: ${seller.shortName} sold ${movedPlayer.fullName} to ${buyer.shortName} for ${formatLakhs(chk.price)}.`);
    room.lastActivityAt = Date.now();
    this.broadcastRoom(room);
    return { ok: true };
  }

  listPlayerForSale(room, socketId, { playerId, targetFranchiseId = 'ALL', askingPriceLakhs }) {
    const p = this.getPlayerBySocket(room, socketId);
    const teams = room.auction?.state?.teams;
    if (!p || !teams || !['AUCTION', 'SQUAD_SETUP'].includes(room.phase)) {
      return { ok: false, reason: 'Transfers only allowed during Auction or Squad Transfer Window' };
    }
    const seller = teams[p.franchiseId];
    const owned = seller?.squad.find((x) => x.id === playerId);
    if (!owned) return { ok: false, reason: 'You do not own this player' };
    const price = Math.round(Number(askingPriceLakhs));
    if (!Number.isFinite(price) || price < 10) return { ok: false, reason: 'Asking price must be at least ₹10 L' };
    if (targetFranchiseId !== 'ALL' && (!teams[targetFranchiseId] || targetFranchiseId === p.franchiseId)) {
      return { ok: false, reason: 'Invalid target franchise' };
    }

    room.transfers.listings = room.transfers.listings.filter((l) => !(l.playerId === playerId && l.sellerFranchiseId === seller.franchiseId));
    const listing = {
      id: `lst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      playerId: owned.id,
      playerName: owned.fullName,
      primaryRole: owned.primaryRole,
      isOverseas: owned.isOverseas,
      overall: owned.ratings?.overall || 75,
      sellerFranchiseId: seller.franchiseId,
      sellerShortName: seller.shortName,
      targetFranchiseId,
      priceLakhs: price,
      createdAt: Date.now()
    };
    room.transfers.listings.unshift(listing);
    const tgtLabel = targetFranchiseId === 'ALL' ? 'Open Market' : teams[targetFranchiseId].shortName;
    this.addSystemChat(room, `LISTED: ${seller.shortName} put ${owned.fullName} on transfer (${tgtLabel}) for ${formatLakhs(price)}.`);
    this.broadcastRoom(room);

    // If targeted to an AI takeover team, evaluate in 2s
    if (targetFranchiseId !== 'ALL' && teams[targetFranchiseId]?.isAI) {
      setTimeout(() => {
        const currentListing = room.transfers.listings.find((l) => l.id === listing.id);
        const aiBuyer = teams[targetFranchiseId];
        if (!currentListing || !aiBuyer) return;
        const fairVal = Math.max(owned.basePrice, (owned.ratings?.overall || 75) * 6);
        const chk = this.canBuyerAcquirePlayer(room, aiBuyer, owned, currentListing.priceLakhs);
        if (chk.ok && currentListing.priceLakhs <= fairVal * 1.25) {
          this.executeAtomicTransfer(room, seller.franchiseId, aiBuyer.franchiseId, owned.id, currentListing.priceLakhs);
        } else {
          room.transfers.listings = room.transfers.listings.filter((l) => l.id !== currentListing.id);
          this.addSystemChat(room, `DECLINED: ${aiBuyer.shortName} (AI) declined transfer offer for ${owned.fullName}.`);
          this.broadcastRoom(room);
        }
      }, 2000);
    }

    return { ok: true };
  }

  acceptTransferListing(room, socketId, { listingId }) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p) return { ok: false, reason: 'Player not found' };
    const listing = room.transfers.listings.find((l) => l.id === listingId);
    if (!listing) return { ok: false, reason: 'Listing no longer available' };
    if (listing.sellerFranchiseId === p.franchiseId) return { ok: false, reason: 'Cannot buy your own listing' };
    if (listing.targetFranchiseId !== 'ALL' && listing.targetFranchiseId !== p.franchiseId) {
      return { ok: false, reason: 'This private offer is for another team' };
    }
    return this.executeAtomicTransfer(room, listing.sellerFranchiseId, p.franchiseId, listing.playerId, listing.priceLakhs);
  }

  declineOrCancelListing(room, socketId, { listingId }) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p) return { ok: false };
    const idx = room.transfers.listings.findIndex((l) => l.id === listingId);
    if (idx === -1) return { ok: false };
    const l = room.transfers.listings[idx];
    if (l.sellerFranchiseId !== p.franchiseId && l.targetFranchiseId !== p.franchiseId) {
      return { ok: false, reason: 'Not authorized' };
    }
    room.transfers.listings.splice(idx, 1);
    this.broadcastRoom(room);
    return { ok: true };
  }

  requestPlayerTransfer(room, socketId, { sellerFranchiseId, playerId, offerPriceLakhs }) {
    const p = this.getPlayerBySocket(room, socketId);
    const teams = room.auction?.state?.teams;
    if (!p || !teams || !['AUCTION', 'SQUAD_SETUP'].includes(room.phase)) {
      return { ok: false, reason: 'Transfer requests unavailable right now' };
    }
    const buyer = teams[p.franchiseId];
    const seller = teams[sellerFranchiseId];
    if (!buyer || !seller || buyer.franchiseId === seller.franchiseId) return { ok: false, reason: 'Invalid target team' };
    const targetPlayer = seller.squad.find((x) => x.id === playerId);
    if (!targetPlayer) return { ok: false, reason: 'Player not in target squad' };

    const chk = this.canBuyerAcquirePlayer(room, buyer, targetPlayer, Math.round(Number(offerPriceLakhs)));
    if (!chk.ok) return chk;

    const reqObj = {
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      playerId: targetPlayer.id,
      playerName: targetPlayer.fullName,
      primaryRole: targetPlayer.primaryRole,
      isOverseas: targetPlayer.isOverseas,
      overall: targetPlayer.ratings?.overall || 75,
      buyerFranchiseId: buyer.franchiseId,
      buyerShortName: buyer.shortName,
      sellerFranchiseId: seller.franchiseId,
      sellerShortName: seller.shortName,
      offerPriceLakhs: chk.price,
      counterPriceLakhs: null,
      status: 'PENDING',
      createdAt: Date.now()
    };
    room.transfers.requests.unshift(reqObj);
    this.addSystemChat(room, `REQUEST: ${buyer.shortName} offered ${formatLakhs(chk.price)} to ${seller.shortName} for ${targetPlayer.fullName}.`);
    this.broadcastRoom(room);

    // If seller is AI-controlled (after Leave Server), evaluate within 2s
    if (seller.isAI) {
      setTimeout(() => {
        const liveReq = room.transfers.requests.find((r) => r.id === reqObj.id);
        if (!liveReq || liveReq.status !== 'PENDING') return;
        const fairVal = Math.max(targetPlayer.soldPrice || targetPlayer.basePrice, (targetPlayer.ratings?.overall || 75) * 6);
        if (seller.squad.length > 1 && liveReq.offerPriceLakhs >= fairVal * 0.95) {
          this.executeAtomicTransfer(room, seller.franchiseId, buyer.franchiseId, targetPlayer.id, liveReq.offerPriceLakhs);
        } else {
          room.transfers.requests = room.transfers.requests.filter((r) => r.id !== liveReq.id);
          this.addSystemChat(room, `DECLINED: ${seller.shortName} (AI) rejected bid for ${targetPlayer.fullName}.`);
          this.broadcastRoom(room);
        }
      }, 2000);
    }

    return { ok: true };
  }

  respondTransferRequest(room, socketId, { requestId, action, counterPriceLakhs }) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p) return { ok: false, reason: 'Player not found' };
    const reqObj = room.transfers.requests.find((r) => r.id === requestId);
    if (!reqObj) return { ok: false, reason: 'Request expired or already handled' };

    if (action === 'ACCEPT') {
      if (reqObj.status === 'PENDING' && reqObj.sellerFranchiseId === p.franchiseId) {
        return this.executeAtomicTransfer(room, reqObj.sellerFranchiseId, reqObj.buyerFranchiseId, reqObj.playerId, reqObj.offerPriceLakhs);
      }
      if (reqObj.status === 'COUNTERED' && reqObj.buyerFranchiseId === p.franchiseId) {
        return this.executeAtomicTransfer(room, reqObj.sellerFranchiseId, reqObj.buyerFranchiseId, reqObj.playerId, reqObj.counterPriceLakhs);
      }
      return { ok: false, reason: 'Not authorized to accept this offer' };
    }

    if (action === 'COUNTER') {
      if (reqObj.sellerFranchiseId !== p.franchiseId) return { ok: false, reason: 'Only seller can counter-offer' };
      const cp = Math.round(Number(counterPriceLakhs));
      if (!Number.isInteger(cp) || cp < 10) return { ok: false, reason: 'Invalid counter price' };
      reqObj.counterPriceLakhs = cp;
      reqObj.status = 'COUNTERED';
      this.addSystemChat(room, `COUNTER-OFFER: ${reqObj.sellerShortName} countered ${reqObj.buyerShortName} at ${formatLakhs(cp)} for ${reqObj.playerName}.`);
      this.broadcastRoom(room);
      return { ok: true };
    }

    if (action === 'DECLINE') {
      if (reqObj.sellerFranchiseId !== p.franchiseId && reqObj.buyerFranchiseId !== p.franchiseId) {
        return { ok: false, reason: 'Not authorized' };
      }
      room.transfers.requests = room.transfers.requests.filter((r) => r.id !== requestId);
      this.broadcastRoom(room);
      return { ok: true };
    }

    return { ok: false, reason: 'Unknown action' };
  }

  transitionToSquadSetup(room) {
    room.phase = 'SQUAD_SETUP';
    room.squadsSetup = {};
    const teams = room.auction.state.teams;
    for (const [fid, t] of Object.entries(teams)) {
      const auto = autoSelectPlayingXI(t.squad);
      room.squadsSetup[fid] = {
        franchiseId: fid,
        xiIds: auto ? auto.xiIds : t.squad.slice(0, 11).map((p) => p.id),
        captainId: auto ? auto.captainId : t.squad[0]?.id,
        wkId: auto ? auto.wkId : t.squad[0]?.id,
        ready: Boolean(t.isAI)
      };
    }
    this.broadcastRoom(room);
  }

  updateSquadSetup(room, socketId, { xiIds, captainId, wkId, ready }) {
    const player = this.getPlayerBySocket(room, socketId);
    if (!player || room.phase !== 'SQUAD_SETUP') return { ok: false, reason: 'Invalid phase' };
    const team = room.auction.state.teams[player.franchiseId];
    if (!team) return { ok: false, reason: 'Team not found' };
    if (team.squad.length < MAX_SQUAD_SIZE) {
      return { ok: false, reason: `Squad has ${team.squad.length}/11 players. Fill your 11th slot via Transfer Desk or Quick-Fill first.` };
    }

    const validIds = new Set(team.squad.map((p) => p.id));
    const filteredXI = (xiIds || []).filter((id) => validIds.has(id));
    if (filteredXI.length !== MAX_SQUAD_SIZE) {
      return { ok: false, reason: 'Playing XI must have 11 players from your squad' };
    }
    const xiPlayers = filteredXI.map((id) => team.squad.find((p) => p.id === id));
    const overseasInXI = xiPlayers.filter((p) => p.isOverseas).length;
    if (overseasInXI > 4) {
      return { ok: false, reason: `Maximum 4 overseas players allowed in Playing XI (selected ${overseasInXI})` };
    }

    room.squadsSetup[player.franchiseId] = {
      franchiseId: player.franchiseId,
      xiIds: filteredXI,
      captainId: filteredXI.includes(captainId) ? captainId : filteredXI[0],
      wkId: filteredXI.includes(wkId) ? wkId : filteredXI[0],
      ready: Boolean(ready)
    };
    this.broadcastRoom(room);
    return { ok: true };
  }

  buildMatchTeamObj(room, franchiseId) {
    const team = room.auction.state.teams[franchiseId];
    const setup = room.squadsSetup[franchiseId];
    const xi = (setup?.xiIds || []).map((id) => team.squad.find((p) => p.id === id)).filter(Boolean);
    const xiSet = new Set(xi.map((p) => p.id));
    const impactSubs = team.squad.filter((p) => !xiSet.has(p.id)).slice(0, 4);
    return {
      franchiseId: team.franchiseId,
      name: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      venue: team.venue,
      pitchProfile: team.pitchProfile,
      isAI: Boolean(team.isAI),
      xi,
      impactSubs,
      captainId: setup?.captainId || xi[0]?.id,
      wkId: setup?.wkId || xi[0]?.id
    };
  }

  startSingleMatch(room, socketId, { homeFranchiseId, awayFranchiseId, isSuperOver = false }) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return { ok: false, reason: 'Only host can launch match' };

    const teams = Object.keys(room.auction.state.teams);
    const hId = homeFranchiseId || room.players[0]?.franchiseId || teams[0];
    const aId = awayFranchiseId || room.players[1]?.franchiseId || teams.find((id) => id !== hId);
    if (!hId || !aId || hId === aId) return { ok: false, reason: 'Select two different teams' };

    const homeRaw = room.auction.state.teams[hId];
    const awayRaw = room.auction.state.teams[aId];
    if (homeRaw.squad.length < MAX_SQUAD_SIZE || awayRaw.squad.length < MAX_SQUAD_SIZE) {
      return { ok: false, reason: `All competing teams must hold 11 players (${homeRaw.shortName}: ${homeRaw.squad.length}/11, ${awayRaw.shortName}: ${awayRaw.squad.length}/11). Use Quick-Fill or Transfers.` };
    }

    const homeTeam = this.buildMatchTeamObj(room, hId);
    const awayTeam = this.buildMatchTeamObj(room, aId);
    if (homeTeam.xi.length < MAX_SQUAD_SIZE || awayTeam.xi.length < MAX_SQUAD_SIZE) {
      return { ok: false, reason: 'Each playing team must lock a full 11-player XI before match start.' };
    }

    if (room.match) room.match.stop();
    room.phase = 'MATCH';
    room.match = new MatchEngine({
      matchId: `match_${Date.now()}`,
      homeTeam,
      awayTeam,
      totalOvers: room.config.matchOvers,
      isSuperOver,
      impactPlayerRule: room.config.impactPlayerRule,
      dewFactor: room.config.dewFactor,
      onBroadcast: () => {
        if (room.match?.state?.phaseStatus === 'COMPLETED' && room.activeFixtureId && room.tournament) {
          room.tournament.recordMatchResult(room.activeFixtureId, room.match.state);
        }
        this.broadcastRoom(room);
      }
    });

    this.addSystemChat(room, `MATCH LIVE: ${homeTeam.shortName} vs ${awayTeam.shortName} at ${homeTeam.venue}!`);
    this.broadcastRoom(room);
    return { ok: true };
  }

  cleanupStaleRooms(maxIdleMs = 24 * 60 * 60 * 1000) {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = room.players.some((p) => p.connected);
      const lastActive = room.lastActivityAt || room.createdAt;
      if (!anyConnected && now - lastActive > maxIdleMs) {
        if (room.auction) room.auction.stop();
        if (room.match) room.match.stop();
        this.rooms.delete(code);
      }
    }
    this.saveSnapshotNow();
  }

  shutdownAll() {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (this.enablePersistence) {
      this.saveSnapshotNow();
    }
    for (const room of this.rooms.values()) {
      if (room.auction) room.auction.stop();
      if (room.match) room.match.stop();
    }
    this.rooms.clear();
  }

  startLeagueTournament(room, socketId, mode = 'LEAGUE') {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return { ok: false, reason: 'Only host can start tournament' };
    const teamsList = Object.values(room.auction.state.teams);
    const incomplete = teamsList.find((t) => t.squad.length < MAX_SQUAD_SIZE);
    if (incomplete) {
      return { ok: false, reason: `${incomplete.shortName} has ${incomplete.squad.length}/11 players. All teams need 11 players first.` };
    }
    room.tournament = new TournamentEngine(teamsList, room.config.matchOvers, mode);
    room.phase = 'TOURNAMENT';
    this.addSystemChat(room, mode === 'KNOCKOUT' ? '1v1 KNOCKOUT BRACKET GENERATED (Random Draw)!' : 'IPL LEAGUE & PLAYOFFS SCHEDULE GENERATED!');
    this.broadcastRoom(room);
    return { ok: true };
  }

  launchTournamentFixture(room, socketId, fixtureId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost || !room.tournament) return { ok: false };
    const fix = room.tournament.fixtures.find((f) => f.fixtureId === fixtureId);
    if (!fix || fix.status !== 'PENDING' || !fix.homeTeamId || !fix.awayTeamId) {
      return { ok: false, reason: 'Fixture is waiting on earlier round results' };
    }
    room.activeFixtureId = fixtureId;
    return this.startSingleMatch(room, socketId, {
      homeFranchiseId: fix.homeTeamId,
      awayFranchiseId: fix.awayTeamId
    });
  }

  returnToTournament(room, socketId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost || !room.tournament) return;
    if (room.match) {
      room.match.stop();
      room.match = null;
    }
    room.activeFixtureId = null;
    room.phase = 'TOURNAMENT';
    this.broadcastRoom(room);
  }

  returnToSquadSetup(room, socketId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return;
    if (room.match) {
      room.match.stop();
      room.match = null;
    }
    room.activeFixtureId = null;
    room.phase = 'SQUAD_SETUP';
    this.broadcastRoom(room);
  }

  returnToLobby(room, socketId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return;
    if (room.auction) { room.auction.stop(); room.auction = null; }
    if (room.match) { room.match.stop(); room.match = null; }
    room.tournament = null;
    room.activeFixtureId = null;
    room.squadsSetup = {};
    room.transfers = { listings: [], requests: [] };
    room.phase = 'LOBBY';
    for (const p of room.players) {
      p.ready = p.isHost;
    }
    this.addSystemChat(room, 'Host returned the table to Lobby for a fresh Auction.');
    this.broadcastRoom(room);
  }

  quickFillMyTeam(room, socketId) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || !room.auction) return { ok: false, reason: 'Auction state missing' };
    const res = room.auction.quickFillTeam(p.franchiseId);
    if (res.ok && room.phase === 'SQUAD_SETUP') {
      const t = room.auction.state.teams[p.franchiseId];
      const auto = autoSelectPlayingXI(t.squad);
      room.squadsSetup[p.franchiseId] = {
        franchiseId: p.franchiseId,
        xiIds: auto ? auto.xiIds : t.squad.slice(0, 11).map((x) => x.id),
        captainId: auto ? auto.captainId : t.squad[0]?.id,
        wkId: auto ? auto.wkId : t.squad[0]?.id,
        ready: false
      };
      this.broadcastRoom(room);
    }
    return res;
  }

  getPublicRoomState(room) {
    return {
      code: room.code,
      phase: room.phase,
      locked: room.locked,
      config: room.config,
      players: room.players
        .filter((p) => !p.leftServer)
        .map((p) => ({
          playerId: p.playerId,
          displayName: p.displayName,
          isHost: p.isHost,
          ready: p.ready,
          connected: p.connected,
          franchiseId: p.franchiseId,
          customTeam: p.customTeam
        })),
      auction: room.auction ? room.auction.getPublicState() : null,
      transfers: room.transfers,
      squadsSetup: room.squadsSetup,
      match: room.match ? room.match.getPublicState() : null,
      activeFixtureId: room.activeFixtureId,
      tournament: room.tournament ? room.tournament.getPublicState() : null,
      chatMessages: room.chatMessages
    };
  }

  broadcastRoom(room) {
    this.schedulePersist();
    this.io.to(room.code).emit('room_state', this.getPublicRoomState(room));
  }
}
