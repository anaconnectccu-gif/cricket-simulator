/**
 * Private-Room-Only Multiplayer Room Manager (Section 2)
 * - Strictly private rooms accessed ONLY via unique 6-digit hyphenated code (X-X-X-X-X-X)
 * - No public lobby, no room browser, no matchmaking queue
 * - Supports 2 to 10 human players (and optional AI bots for remaining franchises)
 * - Handles session reconnection, host lock, kick, ready-up, custom state teams,
 *   auction lifecycle, Playing XI setup, single matches, Super Overs, and League Playoffs.
 */

import { v4 as uuidv4 } from 'uuid';
import { IPL_FRANCHISES, CUSTOM_STATE_PRESETS } from './data/franchises.js';
import { playerDb } from './db/importer.js';
import { AuctionEngine } from './engine/auctionEngine.js';
import { MatchEngine, autoSelectPlayingXI } from './engine/matchEngine.js';
import { TournamentEngine } from './engine/tournamentEngine.js';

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
  constructor(io) {
    this.io = io;
    this.rooms = new Map(); // code -> room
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
      displayName: (displayName || 'Host Manager').trim().slice(0, 24),
      isHost: true,
      ready: true,
      connected: true,
      franchiseId: defaultFranchise.id,
      customTeam: null
    };

    const room = {
      code,
      phase: 'LOBBY', // LOBBY | AUCTION | SQUAD_SETUP | MATCH | TOURNAMENT
      locked: false,
      createdAt: Date.now(),
      config: {
        matchOvers: 20, // 5 | 10 | 20
        startingPurseLakhs: 12500, // ₹125 Cr
        minSquadSize: 11,
        maxSquadSize: 20,
        includeLegends: false,
        impactPlayerRule: true,
        dewFactor: true,
        poolScope: 'ipl_universe', // 'ipl_universe' | 'ipl_register_only'
        mode: 'SINGLE_OR_LEAGUE' // 'SINGLE' | 'LEAGUE'
      },
      players: [host],
      chatMessages: [],
      kickedTokens: new Set(),
      lastActivityAt: Date.now(),
      franchises: [],
      playerPool: [],
      auction: null,
      squadsSetup: {}, // franchiseId -> { xiIds, captainId, wkId, ready }
      match: null,
      activeFixtureId: null,
      tournament: null
    };

    this.rooms.set(code, room);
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
      franchiseId: availableFranchise.id,
      customTeam: null
    };
    room.players.push(player);
    this.broadcastRoom(room);
    return { room, player };
  }

  reconnect({ rawCode, sessionToken, socketId }) {
    const code = normalizeRoomCode(rawCode);
    if (!code || !this.rooms.has(code)) return { error: 'Room not found' };
    const room = this.rooms.get(code);
    if (room.kickedTokens.has(sessionToken)) return { error: 'You were removed from this room.' };
    const player = room.players.find((p) => p.sessionToken === sessionToken);
    if (!player) return { error: 'Session expired' };

    player.socketId = socketId;
    player.connected = true;
    this.broadcastRoom(room);
    return { room, player };
  }

  handleDisconnect(socketId) {
    for (const room of this.rooms.values()) {
      const p = room.players.find((x) => x.socketId === socketId);
      if (p) {
        p.connected = false;
        this.broadcastRoom(room);
      }
    }
  }

  getPlayerBySocket(room, socketId) {
    return room.players.find((p) => p.socketId === socketId);
  }

  updateConfig(room, socketId, patch) {
    const p = this.getPlayerBySocket(room, socketId);
    if (!p || !p.isHost || room.phase !== 'LOBBY') return;
    if ([5, 10, 20].includes(Number(patch.matchOvers))) room.config.matchOvers = Number(patch.matchOvers);
    if (patch.startingPurseLakhs >= 5000 && patch.startingPurseLakhs <= 30000) {
      room.config.startingPurseLakhs = Number(patch.startingPurseLakhs);
    }
    if (patch.maxSquadSize >= 11 && patch.maxSquadSize <= 25) {
      room.config.maxSquadSize = Number(patch.maxSquadSize);
    }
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
    room.chatMessages.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sender: p.displayName,
      text: text.trim().slice(0, 140),
      timestamp: Date.now()
    });
    if (room.chatMessages.length > 60) room.chatMessages.shift();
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

    // Build franchise roster exclusively for real human managers (no AI bots)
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
    room.phase = 'AUCTION';
    room.auction = new AuctionEngine(room, () => {
      if (room.auction?.state?.status === 'COMPLETED' && room.phase === 'AUCTION') {
        this.transitionToSquadSetup(room);
      } else {
        this.broadcastRoom(room);
      }
    });
    room.auction.start();
    this.broadcastRoom(room);
    return { ok: true };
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
        ready: false
      };
    }
    this.broadcastRoom(room);
  }

  updateSquadSetup(room, socketId, { xiIds, captainId, wkId, ready }) {
    const player = this.getPlayerBySocket(room, socketId);
    if (!player || room.phase !== 'SQUAD_SETUP') return { ok: false, reason: 'Invalid phase' };
    const team = room.auction.state.teams[player.franchiseId];
    if (!team) return { ok: false, reason: 'Team not found' };

    const validIds = new Set(team.squad.map((p) => p.id));
    const filteredXI = (xiIds || []).filter((id) => validIds.has(id));
    if (filteredXI.length !== Math.min(11, team.squad.length)) {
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
    const xi = setup.xiIds.map((id) => team.squad.find((p) => p.id === id)).filter(Boolean);
    const xiSet = new Set(setup.xiIds);
    const impactSubs = team.squad.filter((p) => !xiSet.has(p.id)).slice(0, 4);
    return {
      franchiseId: team.franchiseId,
      name: team.name,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      venue: team.venue,
      pitchProfile: team.pitchProfile,
      isAI: team.isAI,
      xi,
      impactSubs,
      captainId: setup.captainId,
      wkId: setup.wkId
    };
  }

  startSingleMatch(room, socketId, { homeFranchiseId, awayFranchiseId, isSuperOver = false }) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return { ok: false, reason: 'Only host can launch match' };

    const teams = Object.keys(room.auction.state.teams);
    const hId = homeFranchiseId || room.players[0]?.franchiseId || teams[0];
    const aId = awayFranchiseId || room.players[1]?.franchiseId || teams.find((id) => id !== hId);
    if (!hId || !aId || hId === aId) return { ok: false, reason: 'Select two different teams' };

    const homeTeam = this.buildMatchTeamObj(room, hId);
    const awayTeam = this.buildMatchTeamObj(room, aId);
    if (homeTeam.xi.length < 2 || awayTeam.xi.length < 2) {
      return { ok: false, reason: 'Each playing team needs at least 2 players in its squad/XI before starting a match.' };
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

    this.broadcastRoom(room);
    return { ok: true };
  }

  cleanupStaleRooms(maxIdleMs = 2 * 60 * 60 * 1000) {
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
  }

  shutdownAll() {
    for (const room of this.rooms.values()) {
      if (room.auction) room.auction.stop();
      if (room.match) room.match.stop();
    }
    this.rooms.clear();
  }

  startLeagueTournament(room, socketId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost) return { ok: false, reason: 'Only host can start tournament' };
    const teamsList = Object.values(room.auction.state.teams);
    room.tournament = new TournamentEngine(teamsList, room.config.matchOvers);
    room.phase = 'TOURNAMENT';
    this.broadcastRoom(room);
    return { ok: true };
  }

  launchTournamentFixture(room, socketId, fixtureId) {
    const host = this.getPlayerBySocket(room, socketId);
    if (!host || !host.isHost || !room.tournament) return { ok: false };
    const fix = room.tournament.fixtures.find((f) => f.fixtureId === fixtureId);
    if (!fix || fix.status === 'COMPLETED') return { ok: false };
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

  getPublicRoomState(room) {
    return {
      code: room.code,
      phase: room.phase,
      locked: room.locked,
      config: room.config,
      players: room.players.map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        isHost: p.isHost,
        ready: p.ready,
        connected: p.connected,
        franchiseId: p.franchiseId,
        customTeam: p.customTeam
      })),
      auction: room.auction ? room.auction.getPublicState() : null,
      squadsSetup: room.squadsSetup,
      match: room.match ? room.match.getPublicState() : null,
      activeFixtureId: room.activeFixtureId,
      tournament: room.tournament ? room.tournament.getPublicState() : null,
      chatMessages: room.chatMessages
    };
  }

  broadcastRoom(room) {
    this.io.to(room.code).emit('room_state', this.getPublicRoomState(room));
  }
}
