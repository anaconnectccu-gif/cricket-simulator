/**
 * Authentic Attribute-Driven Ball-by-Ball Cricket Match Simulation Engine
 * - Interactive Coin Toss with AI pitch-aware fallback if a team is AI-controlled
 * - 15-second turn timer with simultaneous Batting (Intent + Zone) & Bowling (Delivery + Field) lock-in
 * - Post-wicket next batter selection prompt & end-of-over bowler selection prompt (with 15s fallback)
 * - Strict attribute-driven simulation (bat/bowl/fielding skills, hand/style matchups, pitch/dew, settledness & fatigue)
 * - Rich 2D Stadium geometry payload (bounceY, lineX, shotAngle, shotDistance, shotLofted, fielderIdx)
 */

import { generateBallCommentary } from './commentaryEngine.js';
import { enhanceBallCommentary, generatePostMatchReport } from '../services/groqAI.js';

export const AUTO_BALL_SECONDS = 15;
export const BATTING_INTENTS = ['Defensive', 'Push & Rotate', 'Balanced', 'Attack', 'Slog'];
export const BATTING_ZONES = ['Balanced', 'Off Side', 'Straight', 'Leg Side'];
export const PACE_DELIVERIES = ['Good Length', 'Yorker', 'Bouncer', 'Slower Ball', 'Outswinger', 'Inswinger'];
export const SPIN_DELIVERIES = ['Stock Ball', 'Flighted', 'Arm Ball', 'Googly / Doosra', 'Quicker One'];
export const BOWLING_DELIVERIES = [...new Set([...PACE_DELIVERIES, ...SPIN_DELIVERIES, 'Slower Ball / Flighted Spin'])];
export const FIELD_PRESETS = ['Attacking', 'Balanced', 'Defensive'];

function normalizeIntent(raw) {
  if (raw === 'Attacking') return 'Attack';
  if (raw === 'All-Out Slog') return 'Slog';
  return BATTING_INTENTS.includes(raw) ? raw : 'Balanced';
}

export function isSpinnerStyle(style = '') {
  const s = String(style).toLowerCase();
  return s.includes('spin') || s.includes('orthodox') || s.includes('legbreak') || s.includes('offbreak') || s.includes('googly') || s.includes('chinaman');
}

export function getDeliveriesForBowler(bowler) {
  return isSpinnerStyle(bowler?.bowlingStyle) ? SPIN_DELIVERIES : PACE_DELIVERIES;
}

export function autoSelectPlayingXI(squad) {
  if (!squad || squad.length === 0) return null;
  const sorted = [...squad].sort((a, b) => (b.ratings?.overall || 70) - (a.ratings?.overall || 70));
  const picked = [];
  let overseas = 0;

  const tryAdd = (p) => {
    if (!p || picked.some((x) => x.id === p.id)) return false;
    if (p.isOverseas && overseas >= 4) return false;
    picked.push(p);
    if (p.isOverseas) overseas++;
    return true;
  };

  const wk = sorted.find((p) => p.isWicketkeeper && (!p.isOverseas || overseas < 4));
  if (wk) tryAdd(wk);

  const bowlers = sorted.filter((p) => p.primaryRole === 'Bowler' || p.primaryRole === 'All-Rounder');
  for (const b of bowlers) {
    if (picked.filter((x) => x.primaryRole === 'Bowler' || x.primaryRole === 'All-Rounder').length >= 5) break;
    tryAdd(b);
  }

  for (const p of sorted) {
    if (picked.length >= 11) break;
    tryAdd(p);
  }

  for (const p of sorted) {
    if (picked.length >= 11) break;
    if (!picked.some((x) => x.id === p.id)) picked.push(p);
  }

  const roleWeight = (p) => {
    if (p.primaryRole === 'Batter') return 1;
    if (p.isWicketkeeper) return 2;
    if (p.primaryRole === 'All-Rounder') return 3;
    return 4;
  };
  picked.sort((a, b) => roleWeight(a) - roleWeight(b) || (a.preferredBattingPos || 5) - (b.preferredBattingPos || 5) || (b.ratings?.battingPower || 50) - (a.ratings?.battingPower || 50));

  const captain = [...picked].sort((a, b) => (b.otherSkills?.leadership || 50) - (a.otherSkills?.leadership || 50) || (b.ratings?.overall || 70) - (a.ratings?.overall || 70))[0];
  const keeper = picked.find((p) => p.isWicketkeeper) || picked[3] || picked[0];

  return {
    xiIds: picked.map((p) => p.id),
    captainId: captain?.id || picked[0]?.id,
    wkId: keeper?.id || picked[0]?.id
  };
}

function getPhase(overIndex, totalOvers) {
  const ppEnd = Math.max(1, Math.ceil(totalOvers * 0.3));
  const deathStart = Math.max(ppEnd + 1, Math.floor(totalOvers * 0.75));
  if (overIndex < ppEnd) return 'Powerplay';
  if (overIndex >= deathStart) return 'Death';
  return 'Middle';
}

function formatOvers(legalBalls) {
  const o = Math.floor(legalBalls / 6);
  const b = legalBalls % 6;
  return `${o}.${b}`;
}

export class MatchEngine {
  constructor({ matchId, homeTeam, awayTeam, totalOvers = 20, isSuperOver = false, impactPlayerRule = true, dewFactor = true, onBroadcast }) {
    this.matchId = matchId;
    this.homeTeam = homeTeam;
    this.awayTeam = awayTeam;
    this.totalOvers = isSuperOver ? 1 : totalOvers;
    this.maxBowlerOvers = isSuperOver ? 1 : Math.max(1, Math.ceil(this.totalOvers / 5));
    this.isSuperOver = isSuperOver;
    this.impactPlayerRule = !isSuperOver && impactPlayerRule;
    this.dewFactor = dewFactor;
    this.onBroadcast = onBroadcast;
    this.autoTimer = null;
    this.tossTimer = null;
    this.inningsBreakTimer = null;
    this.systemPaused = false;

    const tossCaller = Math.random() < 0.5 ? 'away' : 'home';
    this.state = {
      matchId,
      phaseStatus: 'TOSS_CALL', // TOSS_CALL | TOSS_FLIPPING | TOSS_DECIDE | LIVE | INNINGS_BREAK | COMPLETED
      totalOvers: this.totalOvers,
      maxBowlerOvers: this.maxBowlerOvers,
      isSuperOver,
      impactPlayerRule: this.impactPlayerRule,
      dewFactor: this.dewFactor,
      venue: homeTeam.venue || 'Neutral Cricket Ground',
      pitchProfile: homeTeam.pitchProfile || { paceAssist: 1.0, spinAssist: 1.0, battingEase: 1.0, bounce: 1.0, boundarySize: 1.0, outfieldSpeed: 1.0, parScore20: 175 },
      homeTeam: this.stripTeamMeta(homeTeam),
      awayTeam: this.stripTeamMeta(awayTeam),
      impactSubUsed: {
        [homeTeam.franchiseId]: null,
        [awayTeam.franchiseId]: null
      },
      toss: {
        callerSide: tossCaller,
        callerTeamId: tossCaller === 'home' ? homeTeam.franchiseId : awayTeam.franchiseId,
        call: null,
        result: null,
        winnerTeamId: null,
        decision: null
      },
      currentInningsNum: 1,
      innings: [null, null],
      pendingActions: {
        battingIntent: 'Balanced',
        battingZone: 'Balanced',
        bowlingDelivery: 'Good Length',
        fieldPreset: 'Balanced',
        battingLocked: false,
        bowlingLocked: false,
        autoPlaySeconds: AUTO_BALL_SECONDS
      },
      pendingDrs: null,
      autoSimOver: false,
      resultText: null,
      winnerTeamId: null,
      playerOfTheMatch: null,
      aiReport: null,
      captionsLog: [],
      latestBall: null
    };

    this.scheduleAITossStepIfNeeded();
  }

  stripTeamMeta(t) {
    return {
      franchiseId: t.franchiseId,
      name: t.name,
      shortName: t.shortName,
      primaryColor: t.primaryColor,
      secondaryColor: t.secondaryColor,
      isAI: Boolean(t.isAI),
      captainId: t.captainId,
      wkId: t.wkId,
      xi: t.xi,
      impactSubs: t.impactSubs || []
    };
  }

  markTeamAI(franchiseId, isAI = true) {
    if (this.homeTeam.franchiseId === franchiseId) {
      this.homeTeam.isAI = isAI;
      this.state.homeTeam.isAI = isAI;
    }
    if (this.awayTeam.franchiseId === franchiseId) {
      this.awayTeam.isAI = isAI;
      this.state.awayTeam.isAI = isAI;
    }
    this.scheduleAITossStepIfNeeded();
  }

  stop() {
    if (this.autoTimer) clearInterval(this.autoTimer);
    if (this.tossTimer) clearTimeout(this.tossTimer);
    if (this.inningsBreakTimer) clearTimeout(this.inningsBreakTimer);
    this.autoTimer = null;
    this.tossTimer = null;
    this.inningsBreakTimer = null;
  }

  setSystemPaused(paused) {
    const next = Boolean(paused);
    if (this.systemPaused === next) return;
    this.systemPaused = next;
    if (next) {
      if (this.tossTimer) {
        clearTimeout(this.tossTimer);
        this.tossTimer = null;
      }
    } else {
      this.scheduleAITossStepIfNeeded();
      if (this.state?.phaseStatus === 'INNINGS_BREAK' && !this.inningsBreakTimer) {
        this.inningsBreakTimer = setTimeout(() => {
          this.inningsBreakTimer = null;
          if (this.state?.phaseStatus === 'INNINGS_BREAK' && !this.systemPaused) {
            const firstBatId = this.state.innings[0]?.battingTeamId;
            const nextBat = firstBatId === this.homeTeam.franchiseId ? this.awayTeam : this.homeTeam;
            const nextBowl = nextBat.franchiseId === this.homeTeam.franchiseId ? this.awayTeam : this.homeTeam;
            const target = (this.state.innings[0]?.runs || 0) + 1;
            this.startInnings(2, nextBat, nextBowl, target);
          }
        }, 1200);
      }
    }
    this.onBroadcast();
  }

  toSnapshot() {
    return {
      matchId: this.matchId,
      totalOvers: this.totalOvers,
      maxBowlerOvers: this.maxBowlerOvers,
      isSuperOver: this.isSuperOver,
      impactPlayerRule: this.impactPlayerRule,
      dewFactor: this.dewFactor,
      homeTeam: this.homeTeam,
      awayTeam: this.awayTeam,
      state: this.state
    };
  }

  static fromSnapshot(snapshot, onBroadcast, systemPaused = false) {
    const engine = Object.create(MatchEngine.prototype);
    engine.matchId = snapshot.matchId;
    engine.homeTeam = snapshot.homeTeam;
    engine.awayTeam = snapshot.awayTeam;
    engine.totalOvers = snapshot.totalOvers;
    engine.maxBowlerOvers = snapshot.maxBowlerOvers;
    engine.isSuperOver = Boolean(snapshot.isSuperOver);
    engine.impactPlayerRule = Boolean(snapshot.impactPlayerRule);
    engine.dewFactor = Boolean(snapshot.dewFactor);
    engine.onBroadcast = onBroadcast;
    engine.autoTimer = null;
    engine.tossTimer = null;
    engine.inningsBreakTimer = null;
    engine.systemPaused = Boolean(systemPaused);
    engine.state = snapshot.state;

    if (engine.state && engine.state.phaseStatus !== 'COMPLETED') {
      engine.startAutoLoop();
      if (!engine.systemPaused) {
        engine.scheduleAITossStepIfNeeded();
        if (engine.state.phaseStatus === 'INNINGS_BREAK') {
          engine.inningsBreakTimer = setTimeout(() => {
            engine.inningsBreakTimer = null;
            if (engine.state?.phaseStatus === 'INNINGS_BREAK' && !engine.systemPaused) {
              const firstBatId = engine.state.innings[0]?.battingTeamId;
              const nextBat = firstBatId === engine.homeTeam.franchiseId ? engine.awayTeam : engine.homeTeam;
              const nextBowl = nextBat.franchiseId === engine.homeTeam.franchiseId ? engine.awayTeam : engine.homeTeam;
              const target = (engine.state.innings[0]?.runs || 0) + 1;
              engine.startInnings(2, nextBat, nextBowl, target);
            }
          }, 1200);
        }
      }
    }
    return engine;
  }

  scheduleAITossStepIfNeeded() {
    if (this.tossTimer) clearTimeout(this.tossTimer);
    if (!this.state || this.systemPaused) return;

    if (this.state.phaseStatus === 'TOSS_CALL') {
      const caller = this.getTeamObj(this.state.toss.callerTeamId);
      if (caller?.isAI) {
        this.tossTimer = setTimeout(() => {
          if (this.state?.phaseStatus === 'TOSS_CALL') {
            this.callToss(caller.franchiseId, Math.random() < 0.5 ? 'HEADS' : 'TAILS');
          }
        }, 1800);
      }
    } else if (this.state.phaseStatus === 'TOSS_DECIDE') {
      const winner = this.getTeamObj(this.state.toss.winnerTeamId);
      if (winner?.isAI) {
        this.tossTimer = setTimeout(() => {
          if (this.state?.phaseStatus === 'TOSS_DECIDE') {
            const p = this.state.pitchProfile;
            // Chase under dew or on high-scoring flat decks; bat first on slow/spin-heavy pitches
            const preferBowl = this.dewFactor || (p.battingEase >= 1.08 && p.parScore20 >= 180);
            this.decideToss(winner.franchiseId, preferBowl ? 'BOWL' : 'BAT');
          }
        }, 2000);
      }
    }
  }

  callToss(teamId, call, { allowHostFallback = false } = {}) {
    if (this.state.phaseStatus !== 'TOSS_CALL') return { ok: false, reason: 'Not in toss call phase' };
    const caller = this.getTeamObj(this.state.toss.callerTeamId);
    if (teamId !== this.state.toss.callerTeamId && !(allowHostFallback && caller?.isAI)) {
      return { ok: false, reason: 'Not the calling captain' };
    }
    const normalizedCall = call === 'TAILS' ? 'TAILS' : 'HEADS';
    const flipResult = Math.random() < 0.5 ? 'HEADS' : 'TAILS';
    const winnerTeamId = flipResult === normalizedCall
      ? this.state.toss.callerTeamId
      : (this.state.toss.callerTeamId === this.homeTeam.franchiseId ? this.awayTeam.franchiseId : this.homeTeam.franchiseId);

    this.state.toss.call = normalizedCall;
    this.state.toss.result = flipResult;
    this.state.toss.winnerTeamId = winnerTeamId;
    this.state.phaseStatus = 'TOSS_FLIPPING';
    this.onBroadcast();

    if (this.tossTimer) clearTimeout(this.tossTimer);
    this.tossTimer = setTimeout(() => {
      if (!this.state || this.state.phaseStatus !== 'TOSS_FLIPPING') return;
      this.state.phaseStatus = 'TOSS_DECIDE';
      this.onBroadcast();
      this.scheduleAITossStepIfNeeded();
    }, 1800);

    return { ok: true };
  }

  decideToss(teamId, decision, { allowHostFallback = false } = {}) {
    if (this.state.phaseStatus !== 'TOSS_DECIDE') return { ok: false, reason: 'Toss already decided' };
    const winner = this.getTeamObj(this.state.toss.winnerTeamId);
    if (teamId !== this.state.toss.winnerTeamId && !(allowHostFallback && winner?.isAI)) {
      return { ok: false, reason: 'Only toss-winning captain can decide' };
    }
    if (this.tossTimer) clearTimeout(this.tossTimer);

    const choice = decision === 'BOWL' ? 'BOWL' : 'BAT';
    this.state.toss.decision = choice;

    const winnerIsHome = this.state.toss.winnerTeamId === this.homeTeam.franchiseId;
    const batFirst = (winnerIsHome && choice === 'BAT') || (!winnerIsHome && choice === 'BOWL')
      ? this.homeTeam
      : this.awayTeam;
    const bowlFirst = batFirst.franchiseId === this.homeTeam.franchiseId ? this.awayTeam : this.homeTeam;

    this.startInnings(1, batFirst, bowlFirst, null);
    this.startAutoLoop();
    return { ok: true };
  }

  createInningsState(inningsNum, battingTeam, bowlingTeam, target) {
    const battersStats = {};
    for (const p of battingTeam.xi) {
      battersStats[p.id] = {
        id: p.id,
        fullName: p.fullName,
        role: p.primaryRole,
        battingHand: p.battingHand || 'Right',
        battingPower: p.ratings?.battingPower ?? 60,
        battingConsistency: p.ratings?.battingConsistency ?? 60,
        paceHandling: p.battingSkills?.paceHandling ?? 60,
        spinHandling: p.battingSkills?.spinHandling ?? 60,
        isOverseas: p.isOverseas,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        sr: 0,
        out: false,
        dismissalText: 'not out',
        confidence: 42,
        hitFifty: false,
        hitHundred: false
      };
    }

    const bowlersStats = {};
    for (const p of bowlingTeam.xi) {
      bowlersStats[p.id] = {
        id: p.id,
        fullName: p.fullName,
        bowlingStyle: p.bowlingStyle || 'Right-arm medium',
        bowlingSkill: p.ratings?.bowlingSkill ?? 50,
        bowlingEconomy: p.ratings?.bowlingEconomy ?? 50,
        wicketTaking: p.ratings?.wicketTaking ?? 50,
        stamina: p.otherSkills?.stamina ?? 75,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        dots: 0,
        wides: 0,
        noBalls: 0,
        consecutiveWickets: 0
      };
    }

    const opener1 = battingTeam.xi[0];
    const opener2 = battingTeam.xi[1];
    const initialBowler = this.pickBestBowler(bowlingTeam.xi, bowlersStats, null, 0);
    if (!opener1 || !opener2 || !initialBowler) {
      throw new Error('Both teams must have at least 2 players in Playing XI');
    }

    return {
      inningsNum,
      battingTeamId: battingTeam.franchiseId,
      battingShortName: battingTeam.shortName,
      battingColor: battingTeam.primaryColor,
      bowlingTeamId: bowlingTeam.franchiseId,
      bowlingShortName: bowlingTeam.shortName,
      bowlingColor: bowlingTeam.primaryColor,
      target,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      oversText: '0.0',
      extras: { total: 0, wd: 0, nb: 0, b: 0, lb: 0 },
      strikerId: opener1.id,
      nonStrikerId: opener2.id,
      nextBatterIndex: 2,
      currentBowlerId: initialBowler.id,
      lastOverBowlerId: null,
      isFreeHit: false,
      currentOverRuns: 0,
      currentOverBalls: [],
      recentBalls: [],
      overSummary: [],
      fow: [],
      partnerships: [
        {
          batter1Id: opener1.id,
          batter1Name: opener1.fullName,
          batter2Id: opener2.id,
          batter2Name: opener2.fullName,
          runs: 0,
          balls: 0
        }
      ],
      battersStats,
      bowlersStats,
      needsBowlerSelection: false,
      needsBatterSelection: false,
      winProbabilityHome: 50,
      drsReviewsLeft: this.isSuperOver ? 0 : 1,
      dewActive: inningsNum === 2 && this.dewFactor,
      wagonShots: [],
      phaseStats: {
        Powerplay: { runs: 0, wickets: 0 },
        Middle: { runs: 0, wickets: 0 },
        Death: { runs: 0, wickets: 0 }
      }
    };
  }

  pickBestBowler(xi, bowlersStats, lastBowlerId, overIndex) {
    const phase = getPhase(overIndex, this.totalOvers);
    const eligible = xi.filter((p) => {
      if (p.id === lastBowlerId) return false;
      const st = bowlersStats[p.id];
      return st && st.legalBalls < this.maxBowlerOvers * 6;
    });

    const pool = eligible.length > 0 ? eligible : xi.filter((p) => p.id !== lastBowlerId);
    const ranked = [...pool].sort((a, b) => {
      const aBowl = a.primaryRole === 'Bowler' ? 18 : a.primaryRole === 'All-Rounder' ? 9 : -30;
      const bBowl = b.primaryRole === 'Bowler' ? 18 : b.primaryRole === 'All-Rounder' ? 9 : -30;
      const aSkills = a.bowlingSkills || {};
      const bSkills = b.bowlingSkills || {};
      const aPhase = phase === 'Powerplay' ? (aSkills.powerplay ?? 50) : phase === 'Death' ? (aSkills.deathOver ?? 50) : (aSkills.middleOver ?? 50);
      const bPhase = phase === 'Powerplay' ? (bSkills.powerplay ?? 50) : phase === 'Death' ? (bSkills.deathOver ?? 50) : (bSkills.middleOver ?? 50);
      return ((b.ratings?.bowlingSkill ?? 40) + bPhase + bBowl) - ((a.ratings?.bowlingSkill ?? 40) + aPhase + aBowl);
    });
    return ranked[0] || xi[xi.length - 1];
  }

  pickNextDefaultBatter(inn, batTeam) {
    const used = new Set(
      Object.values(inn.battersStats)
        .filter((b) => b.out || b.id === inn.strikerId || b.id === inn.nonStrikerId)
        .map((b) => b.id)
    );
    return batTeam.xi.find((p) => !used.has(p.id)) || null;
  }

  startInnings(num, battingTeam, bowlingTeam, target) {
    this.state.currentInningsNum = num;
    this.state.innings[num - 1] = this.createInningsState(num, battingTeam, bowlingTeam, target);
    this.state.phaseStatus = 'LIVE';
    this.resetPendingActions();
    this.onBroadcast();
  }

  resetPendingActions() {
    const inn = this.getActiveInnings();
    const bowlTeam = inn ? this.getTeamObj(inn.bowlingTeamId) : null;
    const bowler = inn && bowlTeam ? bowlTeam.xi.find((p) => p.id === inn.currentBowlerId) : null;
    const defaultDel = isSpinnerStyle(bowler?.bowlingStyle) ? 'Stock Ball' : 'Good Length';

    this.state.pendingActions = {
      battingIntent: 'Balanced',
      battingZone: 'Balanced',
      bowlingDelivery: defaultDel,
      fieldPreset: 'Balanced',
      battingLocked: false,
      bowlingLocked: false,
      autoPlaySeconds: AUTO_BALL_SECONDS
    };
  }

  startAutoLoop() {
    if (this.autoTimer) clearInterval(this.autoTimer);
    this.autoTimer = setInterval(() => {
      if (!this.state || this.systemPaused || this.state.phaseStatus !== 'LIVE') return;
      const inn = this.getActiveInnings();
      if (!inn) return;

      const batTeam = this.getTeamObj(inn.battingTeamId);
      const bowlTeam = this.getTeamObj(inn.bowlingTeamId);

      // 1. Active DRS timer
      if (this.state.pendingDrs) {
        if (batTeam.isAI && this.state.pendingDrs.secondsLeft <= 4) {
          this.requestDrsReview(batTeam.franchiseId);
          return;
        }
        this.state.pendingDrs.secondsLeft = Math.max(0, this.state.pendingDrs.secondsLeft - 1);
        if (this.state.pendingDrs.secondsLeft <= 0) {
          this.dismissDrsPrompt();
        } else {
          this.onBroadcast();
        }
        return;
      }

      // 2. Post-wicket next batter selection prompt
      if (inn.needsBatterSelection) {
        if (batTeam.isAI && this.state.pendingActions.autoPlaySeconds <= AUTO_BALL_SECONDS - 1) {
          const nextBat = this.pickNextDefaultBatter(inn, batTeam);
          if (nextBat) this.selectNextBatter(batTeam.franchiseId, nextBat.id);
          return;
        }
        this.state.pendingActions.autoPlaySeconds = Math.max(0, this.state.pendingActions.autoPlaySeconds - 1);
        if (this.state.pendingActions.autoPlaySeconds <= 0) {
          const nextBat = this.pickNextDefaultBatter(inn, batTeam);
          if (nextBat) {
            this.selectNextBatter(batTeam.franchiseId, nextBat.id);
          } else {
            inn.needsBatterSelection = false;
            this.onBroadcast();
          }
        } else {
          this.onBroadcast();
        }
        return;
      }

      // 3. End-of-over bowler selection prompt
      if (inn.needsBowlerSelection) {
        if (bowlTeam.isAI && this.state.pendingActions.autoPlaySeconds <= AUTO_BALL_SECONDS - 1) {
          const nextB = this.pickBestBowler(bowlTeam.xi, inn.bowlersStats, inn.lastOverBowlerId, Math.floor(inn.legalBalls / 6));
          this.selectNextBowler(bowlTeam.franchiseId, nextB.id);
          return;
        }
        this.state.pendingActions.autoPlaySeconds = Math.max(0, this.state.pendingActions.autoPlaySeconds - 1);
        if (this.state.pendingActions.autoPlaySeconds <= 0) {
          const nextB = this.pickBestBowler(bowlTeam.xi, inn.bowlersStats, inn.lastOverBowlerId, Math.floor(inn.legalBalls / 6));
          this.selectNextBowler(bowlTeam.franchiseId, nextB.id);
        } else {
          this.onBroadcast();
        }
        return;
      }

      // 4. AI tactical picks (only for teams handed over to AI after explicit Leave Server)
      if (batTeam.isAI && !this.state.pendingActions.battingLocked && this.state.pendingActions.autoPlaySeconds <= AUTO_BALL_SECONDS - 2) {
        this.state.pendingActions.battingIntent = this.chooseFastSimIntent(inn);
        this.state.pendingActions.battingZone = BATTING_ZONES[Math.floor(Math.random() * BATTING_ZONES.length)];
        this.state.pendingActions.battingLocked = true;
      }
      if (bowlTeam.isAI && !this.state.pendingActions.bowlingLocked && this.state.pendingActions.autoPlaySeconds <= AUTO_BALL_SECONDS - 2) {
        this.state.pendingActions.bowlingDelivery = this.chooseFastSimDelivery(inn);
        this.state.pendingActions.bowlingLocked = true;
      }

      // 5. Resolve immediately when both captains lock in
      if (this.state.pendingActions.battingLocked && this.state.pendingActions.bowlingLocked) {
        this.bowlNextBall();
        return;
      }

      // 6. Countdown 15s turn timer
      this.state.pendingActions.autoPlaySeconds = Math.max(0, this.state.pendingActions.autoPlaySeconds - 1);
      if (this.state.pendingActions.autoPlaySeconds <= 0 || this.state.autoSimOver) {
        this.bowlNextBall();
      } else {
        this.onBroadcast();
      }
    }, 1000);
  }

  getTeamObj(franchiseId) {
    return this.homeTeam.franchiseId === franchiseId ? this.homeTeam : this.awayTeam;
  }

  getActiveInnings() {
    return this.state.innings[this.state.currentInningsNum - 1];
  }

  chooseFastSimIntent(inn) {
    const phase = getPhase(Math.floor(inn.legalBalls / 6), this.totalOvers);
    const wicketsLeft = 10 - inn.wickets;
    const batTeam = this.getTeamObj(inn.battingTeamId);
    const batter = batTeam.xi.find((p) => p.id === inn.strikerId);
    const isTail = batter?.primaryRole === 'Bowler';

    if (inn.inningsNum === 2 && inn.target) {
      const ballsLeft = this.totalOvers * 6 - inn.legalBalls;
      const req = inn.target - inn.runs;
      const rrr = ballsLeft > 0 ? (req / ballsLeft) * 6 : 99;
      if (rrr > 12) return 'Slog';
      if (rrr > 8.5) return 'Attack';
      if (wicketsLeft <= 3 && rrr < 6.5) return 'Defensive';
    }
    if (isTail && phase !== 'Death') return 'Push & Rotate';
    if (phase === 'Death' && wicketsLeft >= 4) return 'Slog';
    if (phase === 'Powerplay') return Math.random() < 0.6 ? 'Attack' : 'Balanced';
    if (wicketsLeft <= 3) return 'Defensive';
    return Math.random() < 0.45 ? 'Attack' : 'Push & Rotate';
  }

  chooseFastSimDelivery(inn) {
    const phase = getPhase(Math.floor(inn.legalBalls / 6), this.totalOvers);
    const bowler = this.getTeamObj(inn.bowlingTeamId).xi.find((p) => p.id === inn.currentBowlerId);
    const list = getDeliveriesForBowler(bowler);
    if (isSpinnerStyle(bowler?.bowlingStyle)) {
      if (phase === 'Death') return Math.random() < 0.5 ? 'Quicker One' : 'Arm Ball';
      return Math.random() < 0.45 ? 'Stock Ball' : list[Math.floor(Math.random() * list.length)];
    }
    if (phase === 'Death') return Math.random() < 0.55 ? 'Yorker' : 'Slower Ball';
    if (phase === 'Powerplay') return Math.random() < 0.45 ? 'Outswinger' : 'Good Length';
    return list[Math.floor(Math.random() * list.length)];
  }

  setBattingIntent(teamId, intent, zone = null) {
    const inn = this.getActiveInnings();
    if (!inn || inn.battingTeamId !== teamId) return { ok: false, reason: 'Not the batting side' };
    const norm = normalizeIntent(intent);
    this.state.pendingActions.battingIntent = norm;
    if (zone && BATTING_ZONES.includes(zone)) {
      this.state.pendingActions.battingZone = zone;
    }
    this.state.pendingActions.battingLocked = true;
    this.onBroadcast();
    return { ok: true };
  }

  setBattingZone(teamId, zone) {
    const inn = this.getActiveInnings();
    if (!inn || inn.battingTeamId !== teamId) return { ok: false };
    if (!BATTING_ZONES.includes(zone)) return { ok: false };
    this.state.pendingActions.battingZone = zone;
    this.onBroadcast();
    return { ok: true };
  }

  setBowlingDelivery(teamId, delivery, fieldPreset = null) {
    const inn = this.getActiveInnings();
    if (!inn || inn.bowlingTeamId !== teamId) return { ok: false, reason: 'Not the bowling side' };
    if (!BOWLING_DELIVERIES.includes(delivery)) return { ok: false, reason: 'Invalid delivery' };
    this.state.pendingActions.bowlingDelivery = delivery;
    if (fieldPreset && FIELD_PRESETS.includes(fieldPreset)) {
      this.state.pendingActions.fieldPreset = fieldPreset;
    }
    this.state.pendingActions.bowlingLocked = true;
    this.onBroadcast();
    return { ok: true };
  }

  setFieldPreset(teamId, fieldPreset) {
    const inn = this.getActiveInnings();
    if (!inn || inn.bowlingTeamId !== teamId) return { ok: false };
    if (!FIELD_PRESETS.includes(fieldPreset)) return { ok: false };
    this.state.pendingActions.fieldPreset = fieldPreset;
    this.onBroadcast();
    return { ok: true };
  }

  selectNextBatter(teamId, batterId) {
    const inn = this.getActiveInnings();
    if (!inn || inn.battingTeamId !== teamId || !inn.needsBatterSelection) {
      return { ok: false, reason: 'Not waiting for next batter' };
    }
    const batTeam = this.getTeamObj(teamId);
    const chosen = batTeam.xi.find((p) => p.id === batterId);
    const st = chosen ? inn.battersStats[chosen.id] : null;
    if (!chosen || !st || st.out || chosen.id === inn.nonStrikerId || chosen.id === inn.strikerId) {
      return { ok: false, reason: 'Select an available not-out batter from your XI' };
    }
    inn.strikerId = chosen.id;
    inn.needsBatterSelection = false;
    const nonStriker = batTeam.xi.find((p) => p.id === inn.nonStrikerId);
    inn.partnerships.push({
      batter1Id: chosen.id,
      batter1Name: chosen.fullName,
      batter2Id: nonStriker?.id || chosen.id,
      batter2Name: nonStriker?.fullName || chosen.fullName,
      runs: 0,
      balls: 0
    });
    this.state.pendingActions.autoPlaySeconds = AUTO_BALL_SECONDS;
    this.onBroadcast();
    return { ok: true };
  }

  selectNextBowler(teamId, bowlerId) {
    const inn = this.getActiveInnings();
    if (!inn || inn.bowlingTeamId !== teamId) return { ok: false, reason: 'Not the bowling side' };
    if (bowlerId === inn.lastOverBowlerId) return { ok: false, reason: 'No consecutive overs by the same bowler' };
    const st = inn.bowlersStats[bowlerId];
    if (!st || st.legalBalls >= this.maxBowlerOvers * 6) return { ok: false, reason: `Max ${this.maxBowlerOvers} overs reached` };
    inn.currentBowlerId = bowlerId;
    inn.needsBowlerSelection = false;
    this.resetPendingActions();
    this.onBroadcast();
    return { ok: true };
  }

  simOver() {
    if (this.state.phaseStatus !== 'LIVE') return;
    if (this.state.pendingDrs) this.dismissDrsPrompt();
    const inn = this.getActiveInnings();
    if (!inn) return;
    if (inn.needsBatterSelection) {
      const batTeam = this.getTeamObj(inn.battingTeamId);
      const nextBat = this.pickNextDefaultBatter(inn, batTeam);
      if (nextBat) this.selectNextBatter(batTeam.franchiseId, nextBat.id);
      else inn.needsBatterSelection = false;
    }
    if (inn.needsBowlerSelection) {
      const bowlTeam = this.getTeamObj(inn.bowlingTeamId);
      const nextB = this.pickBestBowler(bowlTeam.xi, inn.bowlersStats, inn.lastOverBowlerId, Math.floor(inn.legalBalls / 6));
      inn.currentBowlerId = nextB.id;
      inn.needsBowlerSelection = false;
    }
    const startOver = Math.floor(inn.legalBalls / 6);
    let guard = 0;
    while (
      this.state.phaseStatus === 'LIVE' &&
      this.getActiveInnings() === inn &&
      Math.floor(inn.legalBalls / 6) === startOver &&
      !inn.needsBowlerSelection &&
      guard < 15
    ) {
      guard++;
      if (inn.needsBatterSelection) {
        const batTeam = this.getTeamObj(inn.battingTeamId);
        const nextBat = this.pickNextDefaultBatter(inn, batTeam);
        if (nextBat) this.selectNextBatter(batTeam.franchiseId, nextBat.id);
        else inn.needsBatterSelection = false;
      }
      this.state.pendingActions.battingIntent = this.chooseFastSimIntent(inn);
      this.state.pendingActions.bowlingDelivery = this.chooseFastSimDelivery(inn);
      this.bowlNextBall({ skipBroadcast: true, skipDrs: true });
    }
    this.onBroadcast();
  }

  simInnings() {
    if (this.state.phaseStatus !== 'LIVE') return;
    if (this.state.pendingDrs) this.dismissDrsPrompt();
    const startInnNum = this.state.currentInningsNum;
    let guard = 0;
    while (
      this.state.phaseStatus === 'LIVE' &&
      this.state.currentInningsNum === startInnNum &&
      guard < 160
    ) {
      guard++;
      const inn = this.getActiveInnings();
      if (inn.needsBatterSelection) {
        const batTeam = this.getTeamObj(inn.battingTeamId);
        const nextBat = this.pickNextDefaultBatter(inn, batTeam);
        if (nextBat) this.selectNextBatter(batTeam.franchiseId, nextBat.id);
        else inn.needsBatterSelection = false;
      }
      if (inn.needsBowlerSelection) {
        const bowlTeam = this.getTeamObj(inn.bowlingTeamId);
        const nextB = this.pickBestBowler(bowlTeam.xi, inn.bowlersStats, inn.lastOverBowlerId, Math.floor(inn.legalBalls / 6));
        inn.currentBowlerId = nextB.id;
        inn.needsBowlerSelection = false;
      }
      this.state.pendingActions.battingIntent = this.chooseFastSimIntent(inn);
      this.state.pendingActions.bowlingDelivery = this.chooseFastSimDelivery(inn);
      this.bowlNextBall({ skipBroadcast: true, skipDrs: true });
    }
    this.onBroadcast();
  }

  applyImpactSub(teamId, subOutId, subInId) {
    if (!this.impactPlayerRule || this.state.phaseStatus !== 'LIVE') {
      return { ok: false, reason: 'Impact Player rule unavailable' };
    }
    if (this.state.impactSubUsed[teamId]) {
      return { ok: false, reason: 'Impact Sub already used by your team' };
    }
    const team = this.getTeamObj(teamId);
    if (!team) return { ok: false, reason: 'Team not found' };
    const subIn = (team.impactSubs || []).find((p) => p.id === subInId);
    const outIdx = team.xi.findIndex((p) => p.id === subOutId);
    if (!subIn || outIdx === -1) return { ok: false, reason: 'Invalid sub selection' };

    const inn = this.getActiveInnings();
    if (inn) {
      if (inn.battingTeamId === teamId && (inn.strikerId === subOutId || inn.nonStrikerId === subOutId || inn.battersStats[subOutId]?.out)) {
        return { ok: false, reason: 'Cannot sub out an active or dismissed batter' };
      }
      if (inn.bowlingTeamId === teamId && inn.currentBowlerId === subOutId) {
        return { ok: false, reason: 'Cannot sub out the bowler mid-over' };
      }
    }

    const currentOS = team.xi.filter((p) => p.isOverseas).length - (team.xi[outIdx].isOverseas ? 1 : 0) + (subIn.isOverseas ? 1 : 0);
    if (currentOS > 4) {
      return { ok: false, reason: 'Cannot exceed 4 overseas players via Impact Sub' };
    }

    const outName = team.xi[outIdx].fullName;
    team.xi[outIdx] = subIn;
    const stateTeam = this.homeTeam.franchiseId === teamId ? this.state.homeTeam : this.state.awayTeam;
    stateTeam.xi[outIdx] = subIn;

    for (const inningsObj of this.state.innings) {
      if (!inningsObj) continue;
      if (inningsObj.battingTeamId === teamId && !inningsObj.battersStats[subIn.id]) {
        inningsObj.battersStats[subIn.id] = {
          id: subIn.id, fullName: subIn.fullName, role: subIn.primaryRole,
          battingHand: subIn.battingHand || 'Right',
          battingPower: subIn.ratings?.battingPower ?? 60,
          battingConsistency: subIn.ratings?.battingConsistency ?? 60,
          paceHandling: subIn.battingSkills?.paceHandling ?? 60,
          spinHandling: subIn.battingSkills?.spinHandling ?? 60,
          isOverseas: subIn.isOverseas,
          runs: 0, balls: 0, fours: 0, sixes: 0, sr: 0, out: false, dismissalText: 'not out',
          confidence: 42, hitFifty: false, hitHundred: false
        };
      }
      if (inningsObj.bowlingTeamId === teamId && !inningsObj.bowlersStats[subIn.id]) {
        inningsObj.bowlersStats[subIn.id] = {
          id: subIn.id, fullName: subIn.fullName, bowlingStyle: subIn.bowlingStyle || 'Right-arm medium',
          bowlingSkill: subIn.ratings?.bowlingSkill ?? 50,
          bowlingEconomy: subIn.ratings?.bowlingEconomy ?? 50,
          wicketTaking: subIn.ratings?.wicketTaking ?? 50,
          stamina: subIn.otherSkills?.stamina ?? 75,
          legalBalls: 0, overs: '0.0', maidens: 0, runs: 0, wickets: 0, economy: 0,
          dots: 0, wides: 0, noBalls: 0, consecutiveWickets: 0
        };
      }
    }

    this.state.impactSubUsed[teamId] = { outName, inName: subIn.fullName };
    if (inn) {
      this.recordCaption(inn, Math.floor(inn.legalBalls / 6), inn.legalBalls % 6, 'SUB', `IMPACT PLAYER! ${team.shortName} replace ${outName} with ${subIn.fullName}!`, false, false);
    }
    this.onBroadcast();
    return { ok: true };
  }

  requestDrsReview(teamId) {
    const drs = this.state.pendingDrs;
    const inn = this.getActiveInnings();
    if (!drs || !inn || inn.battingTeamId !== teamId || inn.drsReviewsLeft <= 0) {
      return { ok: false, reason: 'No active DRS review available' };
    }

    const overturnProb = drs.dismissalType === 'LBW' ? 0.34 : 0.24;
    const overturned = Math.random() < overturnProb;

    if (overturned) {
      const batTeam = this.getTeamObj(inn.battingTeamId);
      const bStat = inn.battersStats[drs.batterId];
      const bwStat = inn.bowlersStats[drs.bowlerId];

      inn.wickets = Math.max(0, inn.wickets - 1);
      if (bwStat) {
        bwStat.wickets = Math.max(0, bwStat.wickets - 1);
        bwStat.consecutiveWickets = Math.max(0, bwStat.consecutiveWickets - 1);
      }
      if (bStat) {
        bStat.out = false;
        bStat.dismissalText = 'not out';
      }
      inn.fow.pop();
      if (inn.phaseStats[drs.phase]) inn.phaseStats[drs.phase].wickets = Math.max(0, inn.phaseStats[drs.phase].wickets - 1);
      if (inn.currentOverBalls[inn.currentOverBalls.length - 1] === 'W') inn.currentOverBalls[inn.currentOverBalls.length - 1] = '0';
      if (inn.recentBalls[inn.recentBalls.length - 1] === 'W') inn.recentBalls[inn.recentBalls.length - 1] = '0';

      inn.strikerId = drs.batterId;
      inn.needsBatterSelection = false;

      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, 'DRS', `DRS OVERTURNED! UltraEdge / Ball-Tracking shows NOT OUT! ${drs.batterName} survives and ${batTeam.shortName} keep their review!`, false, false);
    } else {
      inn.drsReviewsLeft = Math.max(0, inn.drsReviewsLeft - 1);
      const batTeam = this.getTeamObj(inn.battingTeamId);
      const maxWickets = this.isSuperOver ? 2 : 10;
      if (inn.wickets < maxWickets && this.pickNextDefaultBatter(inn, batTeam)) {
        inn.needsBatterSelection = true;
      }
      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, 'OUT', `DRS UPHELD! Three Reds — ${drs.batterName} must depart! (${inn.drsReviewsLeft} review left).`, false, true);
    }

    this.state.pendingDrs = null;
    this.updateWinProbability(inn);
    this.afterBallCheck(inn, { skipBroadcast: false });
    return { ok: true, overturned };
  }

  dismissDrsPrompt() {
    if (!this.state.pendingDrs) return;
    const inn = this.getActiveInnings();
    this.state.pendingDrs = null;
    if (inn) {
      const batTeam = this.getTeamObj(inn.battingTeamId);
      const maxWickets = this.isSuperOver ? 2 : 10;
      if (inn.wickets < maxWickets && this.pickNextDefaultBatter(inn, batTeam)) {
        inn.needsBatterSelection = true;
      }
      this.afterBallCheck(inn, { skipBroadcast: false });
    }
  }

  bowlNextBall({ skipBroadcast = false, skipDrs = false } = {}) {
    if (this.state.phaseStatus !== 'LIVE') return;
    if (this.state.pendingDrs) this.dismissDrsPrompt();
    if (this.state.phaseStatus !== 'LIVE') return;
    const inn = this.getActiveInnings();
    if (!inn || inn.needsBowlerSelection) return;

    const batTeam = this.getTeamObj(inn.battingTeamId);
    const bowlTeam = this.getTeamObj(inn.bowlingTeamId);

    if (inn.needsBatterSelection || !inn.strikerId) {
      const autoBat = this.pickNextDefaultBatter(inn, batTeam);
      if (autoBat) {
        this.selectNextBatter(batTeam.franchiseId, autoBat.id);
      } else {
        inn.needsBatterSelection = false;
      }
    }

    const batter = batTeam.xi.find((p) => p.id === inn.strikerId) || batTeam.xi[0];
    const bowler = bowlTeam.xi.find((p) => p.id === inn.currentBowlerId) || bowlTeam.xi[bowlTeam.xi.length - 1];
    const fielderIdx = Math.floor(Math.random() * bowlTeam.xi.length);
    const fielder = bowlTeam.xi[fielderIdx];
    const bStat = inn.battersStats[batter.id];
    const bwStat = inn.bowlersStats[bowler.id];

    const overIndex = Math.floor(inn.legalBalls / 6);
    const phase = getPhase(overIndex, this.totalOvers);
    const intent = normalizeIntent(this.state.pendingActions.battingIntent);
    const zone = BATTING_ZONES.includes(this.state.pendingActions.battingZone) ? this.state.pendingActions.battingZone : 'Balanced';
    const deliveryType = this.state.pendingActions.bowlingDelivery || (isSpinnerStyle(bowler.bowlingStyle) ? 'Stock Ball' : 'Good Length');
    const fieldPreset = FIELD_PRESETS.includes(this.state.pendingActions.fieldPreset) ? this.state.pendingActions.fieldPreset : 'Balanced';

    const pitch = this.state.pitchProfile;
    const isSpinner = isSpinnerStyle(bowler.bowlingStyle);

    // -----------------------------------------------------------------------
    // Attribute-Driven Computation (Ratings, Role, Matchup, Settledness, Fatigue)
    // -----------------------------------------------------------------------
    const bSkills = batter.battingSkills || {};
    const bwSkills = bowler.bowlingSkills || {};
    const bOther = batter.otherSkills || {};
    const bwOther = bowler.otherSkills || {};

    const batPhase = phase === 'Powerplay' ? (bSkills.powerplay ?? 65) : phase === 'Death' ? (bSkills.deathOver ?? 65) : (bSkills.middleOver ?? 65);
    const bowlPhase = phase === 'Powerplay' ? (bwSkills.powerplay ?? 65) : phase === 'Death' ? (bwSkills.deathOver ?? 65) : (bwSkills.middleOver ?? 65);
    const batVsType = isSpinner ? (bSkills.spinHandling ?? 65) : (bSkills.paceHandling ?? 65);
    const bowlTypeRating = isSpinner ? (bwSkills.spin ?? 60) : (bwSkills.pace ?? 60);

    // Role & Tailender realism: pure bowlers batting down the order cannot reliably clear boundaries like specialist finishers
    const roleFactor = batter.primaryRole === 'Bowler' ? 0.68 : batter.primaryRole === 'All-Rounder' ? 0.96 : 1.04;
    // Settledness: new batter cold for first 5 balls, warmed up afterwards
    const settledFactor = bStat.balls < 5 ? 0.87 + bStat.balls * 0.025 : Math.min(1.08, 1.0 + (bStat.confidence - 50) / 500);
    // RRR pressure under chase vs pressureHandling
    let pressureFactor = 1.0;
    if (inn.inningsNum === 2 && inn.target) {
      const remBalls = Math.max(1, this.totalOvers * 6 - inn.legalBalls);
      const rrr = ((inn.target - inn.runs) / remBalls) * 6;
      if (rrr > 11) {
        const composure = (bOther.pressureHandling ?? 70) / 100;
        pressureFactor = 0.88 + composure * 0.16;
      }
    }

    const batQuality = (
      (batter.ratings?.battingPower ?? 60) * 0.30 +
      (batter.ratings?.battingConsistency ?? 60) * 0.25 +
      (bSkills.timing ?? 65) * 0.15 +
      batPhase * 0.15 +
      batVsType * 0.15
    ) * roleFactor * settledFactor * pressureFactor;

    // Part-timer penalty & bowler stamina/fatigue factor
    const bowlerRoleFactor = bowler.primaryRole === 'Batter' || bowler.isWicketkeeper ? 0.72 : bowler.primaryRole === 'All-Rounder' ? 0.95 : 1.05;
    const stamina = bwOther.stamina ?? 75;
    const fatiguePenalty = bwStat.legalBalls >= (this.maxBowlerOvers * 6 * 0.75) ? Math.max(0.88, 0.92 + stamina / 1000) : 1.0;
    const dewSpinPenalty = inn.dewActive && isSpinner ? 0.89 : 1.0;

    const bowlQuality = (
      (bowler.ratings?.wicketTaking ?? 55) * 0.32 +
      (bowler.ratings?.bowlingEconomy ?? 55) * 0.23 +
      bowlPhase * 0.20 +
      bowlTypeRating * 0.15 +
      (bwSkills.variation ?? 60) * 0.10
    ) * bowlerRoleFactor * fatiguePenalty * (isSpinner ? pitch.spinAssist : pitch.paceAssist) * dewSpinPenalty;

    // Matchup bonus: left-hand batter vs off-spin / left-arm pace angle
    let matchupRunMod = 1.0;
    let matchupWicketMod = 1.0;
    if (batter.battingHand === 'Left' && String(bowler.bowlingStyle).toLowerCase().includes('offbreak')) {
      matchupWicketMod *= 1.12;
      matchupRunMod *= 0.95;
    }

    // Tactical modifiers: Intent, Delivery & Field Preset
    let runMod = pitch.battingEase * pitch.outfieldSpeed * (inn.dewActive ? 1.05 : 1.0) * matchupRunMod;
    let wicketMod = matchupWicketMod;

    if (intent === 'Defensive') { runMod *= 0.62; wicketMod *= 0.42; }
    else if (intent === 'Push & Rotate') { runMod *= 0.84; wicketMod *= 0.68; }
    else if (intent === 'Balanced') { runMod *= 0.98; wicketMod *= 0.86; }
    else if (intent === 'Attack') { runMod *= 1.26; wicketMod *= 1.24; }
    else if (intent === 'Slog') { runMod *= 1.52; wicketMod *= 1.72; }

    if (deliveryType === 'Yorker') {
      const exec = (bwSkills.yorker ?? 65) / 85;
      runMod *= 0.78 / Math.max(0.8, exec);
      wicketMod *= 1.18 * exec;
      if (intent === 'Slog') wicketMod *= 1.25;
    } else if (deliveryType === 'Bouncer') {
      const bnc = (bwSkills.bouncer ?? 65) / 85;
      runMod *= pitch.bounce;
      if (intent === 'Attack' || intent === 'Slog') wicketMod *= 1.16 * bnc;
    } else if (deliveryType === 'Slower Ball' || deliveryType === 'Flighted' || deliveryType === 'Googly / Doosra' || deliveryType === 'Slower Ball / Flighted Spin') {
      const varSkill = (bwSkills.variation ?? 65) / 85;
      if (intent === 'Slog') wicketMod *= 1.28 * varSkill;
      runMod *= 0.93;
    } else if (deliveryType === 'Outswinger' || deliveryType === 'Inswinger' || deliveryType === 'Arm Ball') {
      const sw = ((bwSkills.swing ?? bwSkills.spin ?? 65) / 85);
      if (phase === 'Powerplay') wicketMod *= 1.16 * sw;
    }

    // Field preset impact
    if (fieldPreset === 'Attacking') {
      wicketMod *= 1.12;
      runMod *= 1.06; // gaps in outfield
    } else if (fieldPreset === 'Defensive') {
      wicketMod *= 0.88;
      runMod *= 0.88; // boundary riders cut 4s
    }

    // Fielding quality for catches & boundary saves
    const avgCatch = bowlTeam.xi.reduce((s, p) => s + (p.fieldingSkills?.catching ?? 70), 0) / bowlTeam.xi.length;
    const avgGround = bowlTeam.xi.reduce((s, p) => s + (p.fieldingSkills?.groundFielding ?? 70), 0) / bowlTeam.xi.length;
    const catchConv = Math.min(0.97, 0.72 + avgCatch / 350);

    const edgeRatio = (batQuality / Math.max(38, bowlQuality)) * runMod;

    // Geometry metadata for 2D Stadium animation
    const bounceY = deliveryType === 'Yorker' ? 58 : deliveryType === 'Bouncer' ? -24 : (deliveryType === 'Flighted' || deliveryType === 'Quicker One') ? 32 : 12;
    const lineX = deliveryType === 'Outswinger' ? 6 : deliveryType === 'Inswinger' || deliveryType === 'Arm Ball' ? -5 : (Math.random() - 0.5) * 10;

    const pickShotAngle = () => {
      const isLeft = batter.battingHand === 'Left';
      if (zone === 'Straight') return 250 + Math.random() * 40;
      if (zone === 'Off Side') return isLeft ? 150 + Math.random() * 90 : 300 + Math.random() * 90;
      if (zone === 'Leg Side') return isLeft ? 300 + Math.random() * 90 : 120 + Math.random() * 110;
      return Math.floor(Math.random() * 360);
    };

    // 1. Check Extras (Wide / No-Ball) driven by Bowler Control + Dew
    const dewCtrl = inn.dewActive ? 1.18 : 1.0;
    const controlErr = Math.max(0.012, ((100 - (bwSkills.control ?? 70)) / 1450) * dewCtrl);
    const extraRoll = Math.random();

    if (extraRoll < controlErr * 1.15) {
      inn.runs += 1;
      inn.extras.total += 1;
      inn.extras.wd += 1;
      inn.currentOverRuns += 1;
      bwStat.runs += 1;
      bwStat.wides += 1;
      const badge = 'WD';
      inn.currentOverBalls.push(badge);
      inn.recentBalls.push(badge);
      if (inn.recentBalls.length > 12) inn.recentBalls.shift();

      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs: 1, isWicket: false, extraType: 'WD',
        isFreeHit: inn.isFreeHit, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls
      });
      this.recordCaption(inn, overIndex, inn.legalBalls % 6, badge, caption, false, false, null, {
        bounceY, lineX: batter.battingHand === 'Left' ? -14 : 14, shotAngle: 0, shotDistance: 0, shotLofted: false, fielderIdx: 0, deliveryType, intent, zone, fieldPreset, batterName: batter.fullName, bowlerName: bowler.fullName
      });
      this.afterBallCheck(inn, { skipBroadcast });
      return;
    }

    if (extraRoll < controlErr * 1.48) {
      const nbRuns = Math.random() < 0.25 ? 4 : Math.random() < 0.45 ? 1 : 0;
      inn.runs += 1 + nbRuns;
      inn.extras.total += 1;
      inn.extras.nb += 1;
      inn.currentOverRuns += 1 + nbRuns;
      bStat.runs += nbRuns;
      bStat.balls += 1;
      if (nbRuns === 4) bStat.fours += 1;
      bwStat.runs += 1 + nbRuns;
      bwStat.noBalls += 1;
      inn.partnerships[inn.partnerships.length - 1].runs += 1 + nbRuns;
      if (nbRuns % 2 === 1) this.rotateStrike(inn);
      inn.isFreeHit = true;

      const badge = nbRuns > 0 ? `NB+${nbRuns}` : 'NB';
      inn.currentOverBalls.push(badge);
      inn.recentBalls.push(badge);
      if (inn.recentBalls.length > 12) inn.recentBalls.shift();

      const angle = pickShotAngle();
      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs: 1 + nbRuns, isWicket: false, extraType: 'NB',
        isFreeHit: true, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls
      });
      this.recordCaption(inn, overIndex, inn.legalBalls % 6, badge, caption, nbRuns >= 4, false, null, {
        bounceY, lineX, shotAngle: angle, shotDistance: nbRuns === 4 ? 95 : nbRuns === 1 ? 35 : 0, shotLofted: false, fielderIdx, deliveryType, intent, zone, fieldPreset, batterName: batter.fullName, bowlerName: bowler.fullName
      });
      this.afterBallCheck(inn, { skipBroadcast });
      return;
    }

    // 2. Legal Delivery Outcome
    inn.legalBalls += 1;
    bStat.balls += 1;
    bwStat.legalBalls += 1;
    inn.partnerships[inn.partnerships.length - 1].balls += 1;

    const wasFreeHit = inn.isFreeHit;
    inn.isFreeHit = false;

    const tailRisk = batter.primaryRole === 'Bowler' ? 1.45 : 1.0;
    const baseWicketProb = Math.min(0.19, Math.max(0.016, 0.046 * wicketMod * tailRisk * (bowlQuality / Math.max(42, batQuality))));
    const luckRoll = Math.random();
    const badLuckBowled = !wasFreeHit && luckRoll < 0.007;

    let isWicket = false;
    let dismissalType = null;
    let luckEvent = null;
    let runs = 0;
    let extraType = null;

    if ((!wasFreeHit && Math.random() < baseWicketProb) || badLuckBowled) {
      if (badLuckBowled) {
        isWicket = true;
        dismissalType = 'Bowled';
        luckEvent = 'inside_edge';
      } else {
        const dRoll = Math.random();
        if (deliveryType === 'Yorker' && dRoll < 0.6) {
          isWicket = true;
          dismissalType = dRoll < 0.38 ? 'Bowled' : 'LBW';
        } else if (isSpinner && intent === 'Slog' && dRoll < 0.28) {
          isWicket = true;
          dismissalType = 'Stumped';
        } else if (dRoll < 0.56) {
          // Fielder catching skill check!
          if (Math.random() < catchConv) {
            isWicket = true;
            dismissalType = 'Caught';
          } else {
            // Dropped catch -> 1 or 2 runs!
            runs = Math.random() < 0.5 ? 2 : 1;
            luckEvent = 'dropped_catch';
          }
        } else if (dRoll < 0.78) {
          isWicket = true;
          dismissalType = 'Bowled';
        } else if (dRoll < 0.9) {
          isWicket = true;
          dismissalType = 'LBW';
        } else if (dRoll < 0.98) {
          isWicket = true;
          dismissalType = 'Run Out';
        } else {
          isWicket = true;
          dismissalType = 'Hit Wicket';
        }
      }
    } else if (wasFreeHit && Math.random() < 0.012) {
      isWicket = true;
      dismissalType = 'Run Out';
    } else {
      const bndScale = 1 / (pitch.boundarySize || 1);
      const pwrMult = 0.75 + ((bSkills.power ?? 65) + (bSkills.sixHitting ?? 65)) / 260;
      const rotMult = 0.78 + ((bSkills.strikeRotation ?? 70) / 220);

      const sixProb = Math.min(0.25, Math.max(0.01, 0.052 * edgeRatio * bndScale * pwrMult * (intent === 'Slog' ? 1.75 : intent === 'Attack' ? 1.3 : intent === 'Defensive' ? 0.15 : intent === 'Push & Rotate' ? 0.35 : 1)));
      const fourProb = Math.min(0.30, Math.max(0.035, 0.12 * edgeRatio * bndScale * (intent === 'Defensive' ? 0.4 : intent === 'Push & Rotate' ? 0.7 : 1)));
      const threeProb = 0.012 * (avgGround < 68 ? 1.3 : 1.0);
      const twoProb = 0.095 * Math.min(1.3, edgeRatio) * rotMult;
      const oneProb = 0.35 * rotMult * (intent === 'Push & Rotate' ? 1.28 : 1.0);
      const byeProb = 0.016;

      const r = Math.random();
      if (r < sixProb) runs = 6;
      else if (r < sixProb + fourProb) {
        // Athletic fielder boundary save check!
        if (Math.random() < Math.max(0, (avgGround - 72) / 220)) {
          runs = 2;
        } else {
          runs = 4;
          if (Math.random() < 0.1) luckEvent = 'lucky_edge';
        }
      }
      else if (r < sixProb + fourProb + threeProb) runs = 3;
      else if (r < sixProb + fourProb + threeProb + twoProb) runs = 2;
      else if (r < sixProb + fourProb + threeProb + twoProb + oneProb) runs = 1;
      else if (r < sixProb + fourProb + threeProb + twoProb + oneProb + byeProb) {
        extraType = Math.random() < 0.65 ? 'LB' : 'B';
        runs = Math.random() < 0.8 ? 1 : 2;
      } else {
        runs = 0;
      }
    }

    const isHatTrickBall = bwStat.consecutiveWickets >= 2;
    const shotAngle = pickShotAngle();
    const shotDistance = isWicket ? (dismissalType === 'Caught' ? 46 : 8) : runs === 6 ? 112 : runs === 4 ? 97 : runs === 3 ? 68 : runs === 2 ? 50 : runs === 1 ? 34 : 10;
    const shotLofted = runs === 6 || (isWicket && dismissalType === 'Caught');

    let triggeredDrs = false;
    let milestoneReached = null;
    if (isWicket) {
      inn.wickets += 1;
      inn.phaseStats[phase].wickets += 1;
      bwStat.wickets += dismissalType === 'Run Out' ? 0 : 1;
      bwStat.consecutiveWickets = dismissalType === 'Run Out' ? 0 : bwStat.consecutiveWickets + 1;
      bStat.out = true;
      bStat.dismissalText =
        dismissalType === 'Caught' ? `c ${fielder.fullName} b ${bowler.fullName}`
          : dismissalType === 'Bowled' ? `b ${bowler.fullName}`
          : dismissalType === 'LBW' ? `lbw b ${bowler.fullName}`
          : dismissalType === 'Stumped' ? `st ${bowlTeam.xi.find((x) => x.id === bowlTeam.wkId)?.fullName || 'WK'} b ${bowler.fullName}`
          : dismissalType === 'Run Out' ? `run out (${fielder.fullName})`
          : `hit wicket b ${bowler.fullName}`;

      inn.fow.push({
        wicketNum: inn.wickets,
        score: inn.runs,
        over: formatOvers(inn.legalBalls),
        batterName: batter.fullName,
        dismissal: bStat.dismissalText
      });

      const badge = 'W';
      inn.currentOverBalls.push(badge);
      inn.recentBalls.push(badge);
      if (inn.recentBalls.length > 12) inn.recentBalls.shift();

      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs: 0, isWicket: true, dismissalType,
        isFreeHit: wasFreeHit, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls,
        isHatTrickBall, luckEvent
      });
      const entry = this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, badge, caption, false, true, dismissalType, {
        bounceY, lineX, shotAngle, shotDistance, shotLofted, fielderIdx, deliveryType, intent, zone, fieldPreset,
        batterName: batter.fullName, bowlerName: bowler.fullName, fielderName: fielder.fullName
      });
      if (!skipBroadcast) {
        this.scheduleAICommentaryUpgrade(entry, {
          batterName: batter.fullName, bowlerName: bowler.fullName, fielderName: fielder.fullName,
          runs: 0, isWicket: true, dismissalType, intent, zone, deliveryType, venue: this.state.venue,
          inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
          ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls,
          isHatTrickBall
        });
      }

      const maxWickets = this.isSuperOver ? 2 : 10;
      const canTriggerDrs = !skipDrs && inn.drsReviewsLeft > 0 && (dismissalType === 'LBW' || dismissalType === 'Caught') && inn.wickets <= maxWickets;
      if (canTriggerDrs) {
        triggeredDrs = true;
        this.state.pendingDrs = {
          batterId: batter.id,
          batterName: batter.fullName,
          bowlerId: bowler.id,
          dismissalType,
          phase,
          secondsLeft: 6
        };
      } else if (inn.wickets < maxWickets && this.pickNextDefaultBatter(inn, batTeam)) {
        if (skipBroadcast) {
          const nextBat = this.pickNextDefaultBatter(inn, batTeam);
          if (nextBat) this.selectNextBatter(batTeam.franchiseId, nextBat.id);
        } else {
          inn.needsBatterSelection = true;
        }
      }
    } else {
      bwStat.consecutiveWickets = 0;
      inn.runs += runs;
      inn.phaseStats[phase].runs += runs;
      inn.currentOverRuns += runs;
      inn.partnerships[inn.partnerships.length - 1].runs += runs;

      if (runs > 0) {
        const zLabel = shotAngle < 45 ? 'Third Man' : shotAngle < 90 ? 'Point' : shotAngle < 135 ? 'Cover' : shotAngle < 180 ? 'Long Off' : shotAngle < 225 ? 'Long On' : shotAngle < 270 ? 'Mid-Wicket' : shotAngle < 315 ? 'Square Leg' : 'Fine Leg';
        inn.wagonShots.push({ runs, angle: shotAngle, distance: Math.min(96, shotDistance), zone: zLabel });
        if (inn.wagonShots.length > 80) inn.wagonShots.shift();
      }

      if (extraType === 'B' || extraType === 'LB') {
        inn.extras.total += runs;
        if (extraType === 'B') inn.extras.b += runs;
        else inn.extras.lb += runs;
      } else {
        bStat.runs += runs;
        bwStat.runs += runs;
        if (runs === 4) { bStat.fours += 1; bStat.confidence = Math.min(99, bStat.confidence + 5); }
        else if (runs === 6) { bStat.sixes += 1; bStat.confidence = Math.min(99, bStat.confidence + 8); }
        else if (runs === 0) { bwStat.dots += 1; }
        else { bStat.confidence = Math.min(99, bStat.confidence + 1); }
      }

      if (bStat.runs >= 100 && !bStat.hitHundred) { bStat.hitHundred = true; milestoneReached = 100; }
      else if (bStat.runs >= 50 && !bStat.hitFifty) { bStat.hitFifty = true; milestoneReached = 50; }

      const badge = extraType ? `${runs}${extraType}` : String(runs);
      inn.currentOverBalls.push(badge);
      inn.recentBalls.push(badge);
      if (inn.recentBalls.length > 12) inn.recentBalls.shift();

      const ballsRemaining = this.totalOvers * 6 - inn.legalBalls;
      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs, isWicket: false, extraType,
        isFreeHit: wasFreeHit, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls,
        milestoneReached, isHatTrickBall, luckEvent
      });
      const entry = this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, badge, caption, runs >= 4, false, null, {
        bounceY, lineX, shotAngle, shotDistance, shotLofted, fielderIdx, deliveryType, intent, zone, fieldPreset,
        runs, milestoneReached, wasFreeHit, batterName: batter.fullName, bowlerName: bowler.fullName, fielderName: fielder.fullName
      });
      if (!skipBroadcast && (runs === 6 || milestoneReached || isHatTrickBall || (inn.inningsNum === 2 && ballsRemaining <= 12 && runs >= 4))) {
        this.scheduleAICommentaryUpgrade(entry, {
          batterName: batter.fullName, bowlerName: bowler.fullName, fielderName: fielder.fullName,
          runs, isWicket: false, intent, zone, deliveryType, venue: this.state.venue,
          inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
          ballsRemaining, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls,
          milestoneReached, isHatTrickBall
        });
      }

      if (runs % 2 === 1) this.rotateStrike(inn);
    }

    bStat.sr = bStat.balls > 0 ? Number(((bStat.runs / bStat.balls) * 100).toFixed(1)) : 0;
    bwStat.overs = formatOvers(bwStat.legalBalls);
    bwStat.economy = bwStat.legalBalls > 0 ? Number(((bwStat.runs / bwStat.legalBalls) * 6).toFixed(2)) : 0;
    inn.oversText = formatOvers(inn.legalBalls);

    // End of Over check
    let isMaidenOver = false;
    if (inn.legalBalls > 0 && inn.legalBalls % 6 === 0) {
      if (inn.currentOverRuns === 0) {
        bwStat.maidens += 1;
        isMaidenOver = true;
        if (this.state.latestBall) this.state.latestBall.isMaidenOver = true;
      }
      const wktsThisOver = inn.currentOverBalls.filter((b) => b === 'W').length;
      inn.overSummary.push({
        over: Math.floor(inn.legalBalls / 6),
        runs: inn.currentOverRuns,
        wickets: wktsThisOver,
        cumulativeRuns: inn.runs
      });
      inn.currentOverRuns = 0;
      inn.currentOverBalls = [];
      inn.lastOverBowlerId = inn.currentBowlerId;
      this.rotateStrike(inn);
      if (inn.legalBalls < this.totalOvers * 6 && inn.wickets < (this.isSuperOver ? 2 : 10)) {
        inn.needsBowlerSelection = true;
      }
    }

    this.updateWinProbability(inn);
    if (triggeredDrs) {
      if (!skipBroadcast) this.onBroadcast();
      return;
    }
    this.afterBallCheck(inn, { skipBroadcast });
  }

  rotateStrike(inn) {
    const tmp = inn.strikerId;
    inn.strikerId = inn.nonStrikerId;
    inn.nonStrikerId = tmp;
  }

  recordCaption(inn, overNum, ballInOver, badge, text, isBoundary, isWicket, dismissalType = null, visualMeta = {}) {
    const entry = {
      id: `${inn.inningsNum}_${inn.legalBalls}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      inningsNum: inn.inningsNum,
      overBall: `${overNum}.${ballInOver}`,
      badge,
      text,
      isBoundary,
      isWicket,
      dismissalType,
      ...visualMeta
    };
    this.state.latestBall = entry;
    this.state.captionsLog.unshift(entry);
    if (this.state.captionsLog.length > 150) this.state.captionsLog.pop();
    return entry;
  }

  scheduleAICommentaryUpgrade(entry, meta) {
    if (!entry) return;
    enhanceBallCommentary(meta).then((aiLine) => {
      if (!aiLine || !this.state) return;
      entry.text = aiLine;
      entry.aiEnhanced = true;
      this.onBroadcast();
    }).catch(() => {});
  }

  updateWinProbability(inn) {
    const totalBalls = this.totalOvers * 6;
    const isHomeBat = inn.battingTeamId === this.homeTeam.franchiseId;
    let batWin = 50;

    if (inn.inningsNum === 1) {
      const crr = inn.legalBalls > 0 ? (inn.runs / inn.legalBalls) * 6 : 7.5;
      const projected = crr * this.totalOvers;
      const par = this.state.pitchProfile.parScore20 * (this.totalOvers / 20);
      batWin = Math.min(82, Math.max(18, 50 + (projected - par) * 0.65 - inn.wickets * 2.5));
    } else {
      const ballsLeft = totalBalls - inn.legalBalls;
      const runsNeeded = inn.target - inn.runs;
      if (runsNeeded <= 0) batWin = 100;
      else if (inn.wickets >= 10 || ballsLeft <= 0) batWin = 0;
      else {
        const rrr = (runsNeeded / ballsLeft) * 6;
        const crr = inn.legalBalls > 0 ? (inn.runs / inn.legalBalls) * 6 : 7.5;
        batWin = Math.min(96, Math.max(4, 52 + (crr - rrr) * 5.5 + (10 - inn.wickets) * 2.2 - 10));
      }
    }
    inn.winProbabilityHome = Math.round(isHomeBat ? batWin : 100 - batWin);
  }

  afterBallCheck(inn, { skipBroadcast }) {
    const maxBalls = this.totalOvers * 6;
    const maxWickets = this.isSuperOver ? 2 : 10;
    const targetChased = inn.inningsNum === 2 && inn.target && inn.runs >= inn.target;
    const inningsDone = inn.legalBalls >= maxBalls || inn.wickets >= maxWickets || targetChased;

    if (inningsDone) {
      inn.needsBatterSelection = false;
      inn.needsBowlerSelection = false;
      if (inn.legalBalls % 6 !== 0 && inn.currentOverBalls.length > 0) {
        inn.overSummary.push({
          over: Math.floor(inn.legalBalls / 6) + 1,
          runs: inn.currentOverRuns,
          wickets: inn.currentOverBalls.filter((b) => b === 'W').length,
          cumulativeRuns: inn.runs
        });
      }

      if (inn.inningsNum === 1) {
        const nextBat = this.getTeamObj(inn.bowlingTeamId);
        const nextBowl = this.getTeamObj(inn.battingTeamId);
        const target = inn.runs + 1;
        this.state.phaseStatus = 'INNINGS_BREAK';
        this.onBroadcast();
        setTimeout(() => {
          if (this.state && this.state.phaseStatus === 'INNINGS_BREAK') {
            this.startInnings(2, nextBat, nextBowl, target);
          }
        }, skipBroadcast ? 10 : 3000);
        return;
      } else {
        this.completeMatch();
        return;
      }
    }

    this.resetPendingActions();
    if (!skipBroadcast) this.onBroadcast();
  }

  completeMatch() {
    this.stop();
    const inn1 = this.state.innings[0];
    const inn2 = this.state.innings[1];
    this.state.phaseStatus = 'COMPLETED';

    if (inn2.runs > inn1.runs) {
      const wktsLeft = (this.isSuperOver ? 2 : 10) - inn2.wickets;
      this.state.winnerTeamId = inn2.battingTeamId;
      this.state.resultText = `${inn2.battingShortName} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}!`;
    } else if (inn1.runs > inn2.runs) {
      const margin = inn1.runs - inn2.runs;
      this.state.winnerTeamId = inn1.battingTeamId;
      this.state.resultText = `${inn1.battingShortName} won by ${margin} run${margin === 1 ? '' : 's'}!`;
    } else {
      this.state.winnerTeamId = 'TIE';
      this.state.resultText = 'MATCH TIED! Super Over ready!';
    }

    this.state.playerOfTheMatch = this.calculatePOTM(inn1, inn2);
    this.state.aiReport = null;
    this.onBroadcast();
    generatePostMatchReport(this.state).then((report) => {
      if (!report || !this.state || this.state.phaseStatus !== 'COMPLETED') return;
      this.state.aiReport = report;
      this.onBroadcast();
    }).catch(() => {});
  }

  calculatePOTM(inn1, inn2) {
    let best = null;
    let bestScore = -1;
    const scorePlayer = (id, name, teamShort, bat, bowl, isWinner) => {
      const pts = (bat ? bat.runs + bat.fours * 1.5 + bat.sixes * 2.5 + (bat.runs >= 50 ? 15 : 0) : 0)
        + (bowl ? bowl.wickets * 25 + bowl.maidens * 10 - Math.max(0, bowl.economy - 8) * 2 : 0)
        + (isWinner ? 12 : 0);
      if (pts > bestScore) {
        bestScore = pts;
        best = {
          id,
          fullName: name,
          teamShort,
          batting: bat ? `${bat.runs}(${bat.balls})` : null,
          bowling: bowl && bowl.legalBalls > 0 ? `${bowl.wickets}/${bowl.runs} (${bowl.overs})` : null,
          impactPoints: Math.round(pts)
        };
      }
    };

    for (const inn of [inn1, inn2]) {
      const isWin = inn.battingTeamId === this.state.winnerTeamId;
      for (const bat of Object.values(inn.battersStats)) {
        if (bat.balls > 0) scorePlayer(bat.id, bat.fullName, inn.battingShortName, bat, null, isWin);
      }
      const bowlWin = inn.bowlingTeamId === this.state.winnerTeamId;
      for (const bowl of Object.values(inn.bowlersStats)) {
        if (bowl.legalBalls > 0) scorePlayer(bowl.id, bowl.fullName, inn.bowlingShortName, null, bowl, bowlWin);
      }
    }
    return best;
  }

  getPublicState() {
    return {
      ...this.state,
      pausedForReconnect: Boolean(this.systemPaused)
    };
  }
}
