/**
 * Live Real-Time IPL-Style Auction Engine (Section 5)
 *
 * Features:
 * - Sequential auction sets (Marquee -> Capped Batters -> Capped Bowlers -> All-Rounders -> Wicketkeepers -> Uncapped Indian Talent -> Associate & Emerging -> Cricket Legends)
 * - 10s initial countdown timer; resets to 6s on every new bid
 * - Status transitions: LIVE -> GOING ONCE -> GOING TWICE -> SOLD / UNSOLD
 * - Smart bid increments (+10L < 1Cr, +20L < 5Cr, +25L < 10Cr, +50L >= 10Cr)
 * - Purse reservation safeguard: ensures every team retains min ₹30L per remaining mandatory slot to reach minSquadSize (11)
 * - Overseas limit: max 8 overseas players in squad
 * - Pass / Out tracking for instant gavel resolution when rivals drop out
 * - Unsold -> Accelerated Round & Auto-Fill Remaining Squads safeguards
 * - Smart AI Bot Managers when fewer than 10 humans join
 */

export const MIN_BASE_RESERVE_LAKHS = 30;
export const MAX_SQUAD_SIZE = 11;

export function recomputeTeamCounters(team) {
  team.overseasCount = team.squad.filter((p) => p.isOverseas).length;
  team.wkCount = team.squad.filter((p) => p.isWicketkeeper).length;
  team.bowlerOptionsCount = team.squad.filter((p) => p.primaryRole === 'Bowler' || p.primaryRole === 'All-Rounder').length;
}

export function getNextBidAmount(currentBid, basePrice, hasBidder) {
  if (!hasBidder) return basePrice;
  if (currentBid < 100) return currentBid + 10;
  if (currentBid < 500) return currentBid + 20;
  if (currentBid < 1000) return currentBid + 25;
  return currentBid + 50;
}

export function formatLakhs(lakhs) {
  if (lakhs == null) return '₹0';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2)} Cr`;
  }
  return `₹${lakhs} L`;
}

export class AuctionEngine {
  constructor(room, onBroadcast) {
    this.room = room;
    this.onBroadcast = onBroadcast;
    this.timerInterval = null;
    this.aiTimeout = null;
    this.lotTimeout = null;
    this.systemPaused = false;
    this.state = null;
  }

  setSystemPaused(paused) {
    const next = Boolean(paused);
    if (this.systemPaused === next) return;
    this.systemPaused = next;
    if (next) {
      if (this.aiTimeout) {
        clearTimeout(this.aiTimeout);
        this.aiTimeout = null;
      }
    } else {
      this.scheduleAITakeoverBid();
      if (this.state && (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') && !this.lotTimeout) {
        this.lotTimeout = setTimeout(() => {
          if (!this.state || this.state.status === 'COMPLETED' || this.systemPaused) return;
          this.advanceToNextPlayer();
        }, 1200);
      }
    }
    this.onBroadcast();
  }

  toSnapshot() {
    return this.state;
  }

  static fromSnapshot(room, snapshot, onBroadcast) {
    const engine = new AuctionEngine(room, onBroadcast);
    engine.state = snapshot;
    engine.systemPaused = room.players ? room.players.filter((p) => !p.leftServer).every((p) => !p.connected) : false;
    if (engine.state && engine.state.status !== 'COMPLETED') {
      engine.startLoop();
      if ((engine.state.gavelStage === 'SOLD' || engine.state.gavelStage === 'UNSOLD') && !engine.systemPaused) {
        engine.lotTimeout = setTimeout(() => {
          if (!engine.state || engine.state.status === 'COMPLETED' || engine.systemPaused) return;
          engine.advanceToNextPlayer();
        }, 1200);
      }
    }
    return engine;
  }

  start() {
    const { config, franchises, playerPool } = this.room;
    const teamsState = {};
    for (const f of franchises) {
      teamsState[f.id] = {
        franchiseId: f.id,
        name: f.name,
        shortName: f.shortName,
        primaryColor: f.primaryColor,
        secondaryColor: f.secondaryColor,
        state: f.state,
        venue: f.venue,
        pitchProfile: f.pitchProfile,
        ownerId: f.ownerId,
        ownerName: f.ownerName,
        isAI: f.isAI,
        purseRemaining: config.startingPurseLakhs, // default 12500 (₹125 Cr)
        startingPurse: config.startingPurseLakhs,
        squad: [],
        overseasCount: 0,
        wkCount: 0,
        bowlerOptionsCount: 0
      };
    }

    // Order pool by sets while shuffling slightly within sets for variety
    this.state = {
      status: 'LIVE', // LIVE | PAUSED | ACCELERATED | COMPLETED
      round: 'MAIN', // MAIN | ACCELERATED
      queue: playerPool,
      currentIndex: -1,
      currentPlayer: null,
      currentBid: 0,
      nextBidAmount: 0,
      highestBidderId: null,
      highestBidderName: null,
      passedTeams: [],
      bidHistory: [],
      unsoldPool: [],
      soldLog: [],
      teams: teamsState,
      timeLeftMs: 10000,
      gavelStage: 'OPEN', // OPEN | GOING_ONCE | GOING_TWICE | SOLD | UNSOLD
      lastEvent: null,
      minSquadSize: MAX_SQUAD_SIZE,
      maxSquadSize: MAX_SQUAD_SIZE,
      maxOverseas: 8
    };

    this.advanceToNextPlayer();
    this.startLoop();
  }

  stop() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.lotTimeout) clearTimeout(this.lotTimeout);
    if (this.aiTimeout) clearTimeout(this.aiTimeout);
    this.timerInterval = null;
    this.lotTimeout = null;
    this.aiTimeout = null;
  }

  startLoop() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => {
      if (!this.state || this.systemPaused || this.state.status === 'PAUSED' || this.state.status === 'COMPLETED') return;
      if (!this.state.currentPlayer) return;
      if (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') return;

      this.state.timeLeftMs = Math.max(0, this.state.timeLeftMs - 250);
      const sec = this.state.timeLeftMs / 1000;

      if (sec <= 0) {
        this.resolveCurrentLot();
        return;
      } else if (sec <= 1.5) {
        this.state.gavelStage = 'GOING_TWICE';
      } else if (sec <= 3.5) {
        this.state.gavelStage = 'GOING_ONCE';
      } else {
        this.state.gavelStage = 'OPEN';
      }

      this.onBroadcast();
    }, 250);
  }

  canTeamBid(franchiseId, bidAmount) {
    const team = this.state.teams[franchiseId];
    const player = this.state.currentPlayer;
    if (!team || !player) return { ok: false, reason: 'No active lot' };
    if (this.state.status === 'PAUSED' || this.state.status === 'COMPLETED') {
      return { ok: false, reason: 'Auction is paused' };
    }
    if (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') {
      return { ok: false, reason: 'Lot already closed' };
    }
    if (this.state.highestBidderId === franchiseId) {
      return { ok: false, reason: 'You already hold the highest bid' };
    }
    if (team.squad.length >= MAX_SQUAD_SIZE) {
      return { ok: false, reason: 'Your squad is full (11/11). Sell a player to open a slot.' };
    }
    if (player.isOverseas && team.overseasCount >= this.state.maxOverseas) {
      return { ok: false, reason: `Overseas limit reached (max ${this.state.maxOverseas})` };
    }

    // Purse reservation safeguard: keep ₹30L for each remaining slot up to MAX_SQUAD_SIZE (11)
    const slotsStillNeededAfterThis = Math.max(0, MAX_SQUAD_SIZE - (team.squad.length + 1));
    const minReserve = slotsStillNeededAfterThis * MIN_BASE_RESERVE_LAKHS;
    const maxAllowedBid = team.purseRemaining - minReserve;

    if (bidAmount > team.purseRemaining) {
      return { ok: false, reason: 'Insufficient purse' };
    }
    if (bidAmount > maxAllowedBid) {
      return {
        ok: false,
        reason: `Purse reserve guard: must retain ${formatLakhs(minReserve)} for ${slotsStillNeededAfterThis} mandatory slot(s)`
      };
    }

    return { ok: true, maxAllowedBid };
  }

  placeBid(franchiseId, customAmount = null) {
    if (!this.state || !this.state.currentPlayer) return { ok: false, reason: 'No active player' };
    const hasBidder = Boolean(this.state.highestBidderId);
    const requiredBid = getNextBidAmount(
      this.state.currentBid,
      this.state.currentPlayer.basePrice,
      hasBidder
    );
    let bidAmount = requiredBid;
    if (customAmount !== null && customAmount !== undefined) {
      const parsed = Number(customAmount);
      if (!Number.isInteger(parsed) || parsed < requiredBid) {
        return { ok: false, reason: `Minimum bid is ${formatLakhs(requiredBid)} (whole Lakhs)` };
      }
      bidAmount = parsed;
    }

    const check = this.canTeamBid(franchiseId, bidAmount);
    if (!check.ok) return check;

    const team = this.state.teams[franchiseId];
    this.state.currentBid = bidAmount;
    this.state.highestBidderId = franchiseId;
    this.state.highestBidderName = team.shortName;
    this.state.nextBidAmount = getNextBidAmount(bidAmount, this.state.currentPlayer.basePrice, true);
    this.state.timeLeftMs = 6000; // reset to 6s on every new bid
    this.state.gavelStage = 'OPEN';
    // Un-pass bidder if they bid
    this.state.passedTeams = this.state.passedTeams.filter((id) => id !== franchiseId);

    this.state.bidHistory.unshift({
      franchiseId,
      shortName: team.shortName,
      primaryColor: team.primaryColor,
      amount: bidAmount,
      timestamp: Date.now()
    });
    this.state.bidHistory = this.state.bidHistory.slice(0, 12);

    this.onBroadcast();
    this.scheduleAITakeoverBid();
    return { ok: true };
  }

  scheduleAITakeoverBid() {
    if (this.aiTimeout) clearTimeout(this.aiTimeout);
    if (!this.state || this.systemPaused || this.state.status === 'PAUSED' || this.state.status === 'COMPLETED' || !this.state.currentPlayer) return;
    const hasAI = Object.values(this.state.teams).some((t) => t.isAI && t.squad.length < MAX_SQUAD_SIZE);
    if (!hasAI) return;

    this.aiTimeout = setTimeout(() => {
      if (!this.state || this.state.status !== 'LIVE' || !this.state.currentPlayer) return;
      if (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') return;
      const p = this.state.currentPlayer;
      const req = getNextBidAmount(this.state.currentBid, p.basePrice, Boolean(this.state.highestBidderId));
      const aiEligible = Object.values(this.state.teams).filter((t) => {
        if (!t.isAI || t.franchiseId === this.state.highestBidderId) return false;
        if (this.state.passedTeams.includes(t.franchiseId)) return false;
        const chk = this.canTeamBid(t.franchiseId, req);
        if (!chk.ok) return false;
        const fairMax = Math.min(chk.maxAllowedBid, Math.max(p.basePrice * 2, Math.round((p.ratings?.overall || 75) * 8)));
        return req <= fairMax;
      });
      if (aiEligible.length > 0) {
        const chosen = aiEligible[Math.floor(Math.random() * aiEligible.length)];
        this.placeBid(chosen.franchiseId, req);
      }
    }, 1200);
  }

  passPlayer(franchiseId) {
    if (!this.state || !this.state.currentPlayer) return;
    if (this.state.highestBidderId === franchiseId) return; // leader doesn't pass
    if (!this.state.passedTeams.includes(franchiseId)) {
      this.state.passedTeams.push(franchiseId);
    }

    // Check if all other eligible teams have passed
    const eligibleCount = Object.values(this.state.teams).filter((t) => {
      if (t.franchiseId === this.state.highestBidderId) return false;
      if (this.state.passedTeams.includes(t.franchiseId)) return false;
      const check = this.canTeamBid(t.franchiseId, this.state.nextBidAmount);
      return check.ok;
    }).length;

    if (eligibleCount === 0) {
      // Everyone else out! Close lot rapidly
      this.state.timeLeftMs = Math.min(this.state.timeLeftMs, 750);
    }
    this.onBroadcast();
  }

  resolveCurrentLot() {
    const player = this.state.currentPlayer;
    if (!player) return;
    if (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') return;
    if (this.lotTimeout) clearTimeout(this.lotTimeout);

    if (this.state.highestBidderId) {
      const winner = this.state.teams[this.state.highestBidderId];
      if (!winner || winner.squad.length >= MAX_SQUAD_SIZE) {
        this.state.highestBidderId = null;
      } else {
      const finalPrice = this.state.currentBid;
      const boughtPlayer = {
        ...player,
        franchiseId: winner.franchiseId,
        currentOwner: winner.shortName,
        squadMembership: winner.name,
        soldPrice: finalPrice,
        auctionStatus: 'sold'
      };

      winner.purseRemaining -= finalPrice;
      winner.squad.push(boughtPlayer);
      recomputeTeamCounters(winner);

      this.state.gavelStage = 'SOLD';
      this.state.soldLog.unshift({
        playerId: boughtPlayer.id,
        playerName: boughtPlayer.fullName,
        role: boughtPlayer.primaryRole,
        isOverseas: boughtPlayer.isOverseas,
        franchiseId: winner.franchiseId,
        shortName: winner.shortName,
        primaryColor: winner.primaryColor,
        price: finalPrice
      });
      this.state.lastEvent = {
        type: 'SOLD',
        playerName: boughtPlayer.fullName,
        franchiseId: winner.franchiseId,
        shortName: winner.shortName,
        primaryColor: winner.primaryColor,
        price: finalPrice
      };
      }
    }
    if (!this.state.highestBidderId) {
      this.state.gavelStage = 'UNSOLD';
      if (this.state.round === 'MAIN') {
        this.state.unsoldPool.push({ ...player, auctionStatus: 'unsold' });
      }
      this.state.lastEvent = {
        type: 'UNSOLD',
        playerName: player.fullName
      };
    }

    this.onBroadcast();

    // Pause briefly to display gavel slam animation, then advance
    this.lotTimeout = setTimeout(() => {
      if (!this.state || this.state.status === 'COMPLETED') return;
      this.advanceToNextPlayer();
    }, 1800);
  }

  advanceToNextPlayer() {
    if (!this.state) return;
    if (this.lotTimeout) clearTimeout(this.lotTimeout);

    // Check if all teams are already full
    const anySlotLeft = Object.values(this.state.teams).some((t) => t.squad.length < this.state.maxSquadSize);
    if (!anySlotLeft) {
      this.finishAuction();
      return;
    }

    this.state.currentIndex += 1;
    if (this.state.currentIndex >= this.state.queue.length) {
      if (this.state.round === 'MAIN' && this.state.unsoldPool.length > 0) {
        this.startAcceleratedRound();
        return;
      }
      this.finishAuction();
      return;
    }

    const nextPlayer = this.state.queue[this.state.currentIndex];
    this.state.currentPlayer = nextPlayer;
    this.state.currentBid = nextPlayer.basePrice;
    this.state.nextBidAmount = nextPlayer.basePrice;
    this.state.highestBidderId = null;
    this.state.highestBidderName = null;
    this.state.passedTeams = [];
    this.state.bidHistory = [];
    this.state.timeLeftMs = this.state.round === 'ACCELERATED' ? 6000 : 10000;
    this.state.gavelStage = 'OPEN';

    this.onBroadcast();
    this.scheduleAITakeoverBid();
  }

  startAcceleratedRound() {
    if (!this.state) return;
    if (this.state.unsoldPool.length === 0) {
      this.finishAuction();
      return;
    }
    this.state.round = 'ACCELERATED';
    this.state.queue = [...this.state.unsoldPool];
    this.state.unsoldPool = [];
    this.state.currentIndex = -1;
    this.advanceToNextPlayer();
  }

  /**
   * Host shortcut: Skip current player or jump to next set / auto-fill remaining squads at base price
   * so human players can jump straight to Playing XI & Match Simulation whenever ready!
   */
  skipToNextSet() {
    if (!this.state || !this.state.currentPlayer) return;
    const currentSet = this.state.currentPlayer.auctionSet;
    let idx = this.state.currentIndex + 1;
    while (idx < this.state.queue.length && this.state.queue[idx].auctionSet === currentSet) {
      idx++;
    }
    this.state.currentIndex = idx - 1;
    this.advanceToNextPlayer();
  }

  autoFillRemainingSquads() {
    if (!this.state) return;
    const alreadyBoughtIds = new Set();
    for (const t of Object.values(this.state.teams)) {
      for (const p of t.squad) alreadyBoughtIds.add(p.id);
    }

    const available = [
      ...this.state.queue.slice(Math.max(0, this.state.currentIndex)),
      ...this.state.unsoldPool
    ].filter((p) => !alreadyBoughtIds.has(p.id));

    // Sort available so WKs and Bowlers are easy to satisfy
    const teams = Object.values(this.state.teams);
    let safety = 0;
    while (safety < 500) {
      safety++;
      const needing = teams
        .filter((t) => t.squad.length < this.state.minSquadSize)
        .sort((a, b) => a.squad.length - b.squad.length);
      if (needing.length === 0) break;

      const team = needing[0];
      const needWK = team.wkCount < 1;
      const needBowlers = team.bowlerOptionsCount < 5;
      const indianCount = team.squad.length - team.overseasCount;
      const slotsLeftToMin = this.state.minSquadSize - team.squad.length;
      const needIndianForXI = (7 - indianCount) >= slotsLeftToMin;

      // Pick best affordable candidate respecting overseas <= 8, >= 7 Indians for valid XI, & purse reserve
      const slotsAfter = Math.max(0, this.state.minSquadSize - (team.squad.length + 1));
      const maxBudget = team.purseRemaining - slotsAfter * MIN_BASE_RESERVE_LAKHS;

      let candidateIdx = available.findIndex((p) => {
        if (p.isOverseas && (team.overseasCount >= this.state.maxOverseas || needIndianForXI)) return false;
        const price = Math.min(p.basePrice, maxBudget);
        if (price < MIN_BASE_RESERVE_LAKHS && p.basePrice > maxBudget) return false;
        if (needWK && p.isWicketkeeper) return true;
        if (needBowlers && (p.primaryRole === 'Bowler' || p.primaryRole === 'All-Rounder')) return true;
        return !needWK && !needBowlers;
      });

      if (candidateIdx === -1) {
        candidateIdx = available.findIndex((p) => !(p.isOverseas && (team.overseasCount >= this.state.maxOverseas || needIndianForXI)));
      }
      if (candidateIdx === -1) break;

      const picked = available.splice(candidateIdx, 1)[0];
      const finalPrice = Math.min(picked.basePrice, Math.max(MIN_BASE_RESERVE_LAKHS, maxBudget));
      const actualPrice = Math.min(finalPrice, team.purseRemaining);

      const bought = {
        ...picked,
        franchiseId: team.franchiseId,
        currentOwner: team.shortName,
        squadMembership: team.name,
        soldPrice: actualPrice,
        auctionStatus: 'autofill'
      };
      team.purseRemaining = Math.max(0, team.purseRemaining - actualPrice);
      team.squad.push(bought);
      recomputeTeamCounters(team);
    }

    this.finishAuction();
  }

  quickFillTeam(franchiseId) {
    if (!this.state) return { ok: false, reason: 'Auction not initialized' };
    const team = this.state.teams[franchiseId];
    if (!team) return { ok: false, reason: 'Team not found' };
    if (team.squad.length >= MAX_SQUAD_SIZE) {
      return { ok: false, reason: 'Squad already has 11 players' };
    }
    const alreadyBoughtIds = new Set();
    for (const t of Object.values(this.state.teams)) {
      for (const p of t.squad) alreadyBoughtIds.add(p.id);
    }
    const pool = [...this.state.unsoldPool, ...this.state.queue].filter((p) => !alreadyBoughtIds.has(p.id));
    while (team.squad.length < MAX_SQUAD_SIZE && pool.length > 0) {
      const slotsAfter = Math.max(0, MAX_SQUAD_SIZE - (team.squad.length + 1));
      const maxBudget = Math.max(0, team.purseRemaining - slotsAfter * MIN_BASE_RESERVE_LAKHS);
      const indianCount = team.squad.length - team.overseasCount;
      const needIndian = 7 - indianCount >= MAX_SQUAD_SIZE - team.squad.length;
      const idx = pool.findIndex((p) => !(p.isOverseas && (team.overseasCount >= this.state.maxOverseas || needIndian)));
      const pickIdx = idx !== -1 ? idx : 0;
      const picked = pool.splice(pickIdx, 1)[0];
      const price = Math.min(team.purseRemaining, Math.min(picked.basePrice, Math.max(MIN_BASE_RESERVE_LAKHS, maxBudget)));
      team.purseRemaining = Math.max(0, team.purseRemaining - price);
      team.squad.push({
        ...picked,
        franchiseId: team.franchiseId,
        currentOwner: team.shortName,
        squadMembership: team.name,
        soldPrice: price,
        auctionStatus: 'autofill'
      });
      recomputeTeamCounters(team);
    }
    this.onBroadcast();
    return { ok: true };
  }

  finishAuction() {
    if (!this.state) return;
    this.stop();
    this.state.status = 'COMPLETED';
    this.state.currentPlayer = null;
    this.onBroadcast();
  }

  togglePause() {
    if (!this.state) return;
    if (this.state.status === 'LIVE') this.state.status = 'PAUSED';
    else if (this.state.status === 'PAUSED') {
      this.state.status = 'LIVE';
    }
    this.onBroadcast();
  }

  forceHammer() {
    if (!this.state || !this.state.currentPlayer) return;
    if (this.state.gavelStage === 'SOLD' || this.state.gavelStage === 'UNSOLD') return;
    this.resolveCurrentLot();
  }

  getPublicState() {
    if (!this.state) return null;
    const upcoming = this.state.queue
      .slice(this.state.currentIndex + 1, this.state.currentIndex + 6)
      .map((p) => ({
        id: p.id,
        fullName: p.fullName,
        primaryRole: p.primaryRole,
        countryCode: p.countryCode,
        isOverseas: p.isOverseas,
        basePrice: p.basePrice,
        auctionSet: p.auctionSet,
        overall: p.ratings.overall
      }));

    return {
      status: this.state.status,
      round: this.state.round,
      currentIndex: this.state.currentIndex,
      totalInQueue: this.state.queue.length,
      unsoldCount: this.state.unsoldPool.length,
      currentPlayer: this.state.currentPlayer,
      upcomingPlayers: upcoming,
      currentBid: this.state.currentBid,
      nextBidAmount: this.state.nextBidAmount,
      highestBidderId: this.state.highestBidderId,
      highestBidderName: this.state.highestBidderName,
      passedTeams: this.state.passedTeams,
      bidHistory: this.state.bidHistory,
      soldLog: this.state.soldLog.slice(0, 20),
      teams: this.state.teams,
      timeLeftMs: this.state.timeLeftMs,
      gavelStage: this.state.gavelStage,
      lastEvent: this.state.lastEvent,
      minSquadSize: this.state.minSquadSize,
      maxSquadSize: this.state.maxSquadSize,
      maxOverseas: this.state.maxOverseas,
      pausedForReconnect: Boolean(this.systemPaused),
      queueIds: this.state.queue.map((p) => p.id),
      unsoldIds: this.state.unsoldPool.map((p) => p.id)
    };
  }
}
