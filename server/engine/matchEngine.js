/**
 * Authentic Ball-by-Ball Cricket Match Simulation Engine (Sections 6, 7, 8, 9)
 */

import { generateBallCommentary } from './commentaryEngine.js';

export const BATTING_INTENTS = ['Defensive', 'Balanced', 'Attacking', 'All-Out Slog'];
export const BOWLING_DELIVERIES = ['Good Length', 'Yorker', 'Bouncer', 'Slower Ball / Flighted Spin'];

export function autoSelectPlayingXI(squad) {
  if (!squad || squad.length === 0) return null;
  const sorted = [...squad].sort((a, b) => b.ratings.overall - a.ratings.overall);
  const picked = [];
  let overseas = 0;

  const tryAdd = (p) => {
    if (!p || picked.some((x) => x.id === p.id)) return false;
    if (p.isOverseas && overseas >= 4) return false;
    picked.push(p);
    if (p.isOverseas) overseas++;
    return true;
  };

  // 1. Ensure at least 1 Wicketkeeper
  const wk = sorted.find((p) => p.isWicketkeeper && (!p.isOverseas || overseas < 4));
  if (wk) tryAdd(wk);

  // 2. Ensure at least 5 bowling options
  const bowlers = sorted.filter((p) => p.primaryRole === 'Bowler' || p.primaryRole === 'All-Rounder');
  for (const b of bowlers) {
    if (picked.filter((x) => x.primaryRole === 'Bowler' || x.primaryRole === 'All-Rounder').length >= 5) break;
    tryAdd(b);
  }

  // 3. Fill up to 11 with best remaining (respecting max 4 overseas)
  for (const p of sorted) {
    if (picked.length >= 11) break;
    tryAdd(p);
  }

  // Fallback if squad had >4 overseas & <7 Indians
  for (const p of sorted) {
    if (picked.length >= 11) break;
    if (!picked.some((x) => x.id === p.id)) picked.push(p);
  }

  // Sort batting order: Batters/WKs first by preferred pos, then All-Rounders, then Bowlers
  const roleWeight = (p) => {
    if (p.primaryRole === 'Batter') return 1;
    if (p.isWicketkeeper) return 2;
    if (p.primaryRole === 'All-Rounder') return 3;
    return 4;
  };
  picked.sort((a, b) => roleWeight(a) - roleWeight(b) || a.preferredBattingPos - b.preferredBattingPos || b.ratings.battingPower - a.ratings.battingPower);

  const captain = [...picked].sort((a, b) => b.otherSkills.leadership - a.otherSkills.leadership || b.ratings.overall - a.ratings.overall)[0];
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
    this.homeTeam = homeTeam; // { franchiseId, name, shortName, primaryColor, secondaryColor, venue, pitchProfile, xi, impactSubs, captainId, wkId, isAI }
    this.awayTeam = awayTeam;
    this.totalOvers = isSuperOver ? 1 : totalOvers;
    this.maxBowlerOvers = isSuperOver ? 1 : Math.max(1, Math.ceil(this.totalOvers / 5));
    this.isSuperOver = isSuperOver;
    this.impactPlayerRule = !isSuperOver && impactPlayerRule;
    this.dewFactor = dewFactor;
    this.onBroadcast = onBroadcast;
    this.autoTimer = null;
    this.simOverRunning = false;

    const tossCaller = Math.random() < 0.5 ? 'away' : 'home';
    this.state = {
      matchId,
      phaseStatus: 'TOSS_CALL', // TOSS_CALL | TOSS_FLIPPING | TOSS_DECIDE | LIVE | INNINGS_BREAK | SUPER_OVER_PROMPT | COMPLETED
      totalOvers: this.totalOvers,
      maxBowlerOvers: this.maxBowlerOvers,
      isSuperOver,
      impactPlayerRule: this.impactPlayerRule,
      dewFactor: this.dewFactor,
      venue: homeTeam.venue,
      pitchProfile: homeTeam.pitchProfile,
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
        bowlingDelivery: 'Good Length',
        battingLocked: false,
        bowlingLocked: false,
        autoPlaySeconds: 10
      },
      pendingDrs: null,
      autoSimOver: false,
      resultText: null,
      winnerTeamId: null,
      playerOfTheMatch: null,
      captionsLog: [],
      latestBall: null
    };
  }

  stripTeamMeta(t) {
    return {
      franchiseId: t.franchiseId,
      name: t.name,
      shortName: t.shortName,
      primaryColor: t.primaryColor,
      secondaryColor: t.secondaryColor,
      isAI: t.isAI,
      captainId: t.captainId,
      wkId: t.wkId,
      xi: t.xi,
      impactSubs: t.impactSubs || []
    };
  }

  stop() {
    if (this.autoTimer) clearInterval(this.autoTimer);
    this.autoTimer = null;
  }

  callToss(teamId, call) {
    if (this.state.phaseStatus !== 'TOSS_CALL') return { ok: false, reason: 'Not in toss call phase' };
    if (teamId !== this.state.toss.callerTeamId) return { ok: false, reason: 'Not the calling captain' };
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

    setTimeout(() => {
      if (!this.state || this.state.phaseStatus !== 'TOSS_FLIPPING') return;
      this.state.phaseStatus = 'TOSS_DECIDE';
      this.onBroadcast();
    }, 1800);

    return { ok: true };
  }

  decideToss(teamId, decision) {
    if (this.state.phaseStatus !== 'TOSS_DECIDE') return { ok: false };
    if (teamId !== this.state.toss.winnerTeamId) return { ok: false, reason: 'Not toss winner' };
    const choice = decision === 'BOWL' ? 'BOWL' : 'BAT';
    this.state.toss.decision = choice;

    const winnerIsHome = teamId === this.homeTeam.franchiseId;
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
        isOverseas: p.isOverseas,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        sr: 0,
        out: false,
        dismissalText: 'not out',
        confidence: 50,
        hitFifty: false,
        hitHundred: false
      };
    }

    const bowlersStats = {};
    for (const p of bowlingTeam.xi) {
      bowlersStats[p.id] = {
        id: p.id,
        fullName: p.fullName,
        bowlingStyle: p.bowlingStyle,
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
      overSummary: [], // [{ over, runs, wickets, cumulativeRuns }]
      fow: [], // [{ wicketNum, score, over, batterName, dismissal }]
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
      winProbabilityHome: 50,
      drsReviewsLeft: this.isSuperOver ? 0 : 1,
      dewActive: inningsNum === 2 && this.dewFactor,
      wagonShots: [], // [{ runs, angle, distance, zone, isWicket }]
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
      const maxBalls = this.maxBowlerOvers * 6;
      return st.legalBalls < maxBalls;
    });

    const pool = eligible.length > 0 ? eligible : xi.filter((p) => p.id !== lastBowlerId);
    const ranked = [...pool].sort((a, b) => {
      const aBowl = a.primaryRole === 'Bowler' ? 15 : a.primaryRole === 'All-Rounder' ? 8 : -25;
      const bBowl = b.primaryRole === 'Bowler' ? 15 : b.primaryRole === 'All-Rounder' ? 8 : -25;
      const aSkills = a.bowlingSkills || {};
      const bSkills = b.bowlingSkills || {};
      const aPhase = phase === 'Powerplay' ? (aSkills.powerplay ?? 50) : phase === 'Death' ? (aSkills.deathOver ?? 50) : (aSkills.middleOver ?? 50);
      const bPhase = phase === 'Powerplay' ? (bSkills.powerplay ?? 50) : phase === 'Death' ? (bSkills.deathOver ?? 50) : (bSkills.middleOver ?? 50);
      return ((b.ratings?.bowlingSkill ?? 50) + bPhase + bBowl) - ((a.ratings?.bowlingSkill ?? 50) + aPhase + aBowl);
    });
    return ranked[0] || xi[xi.length - 1];
  }

  startInnings(num, battingTeam, bowlingTeam, target) {
    this.state.currentInningsNum = num;
    this.state.innings[num - 1] = this.createInningsState(num, battingTeam, bowlingTeam, target);
    this.state.phaseStatus = 'LIVE';
    this.resetPendingActions();
    this.onBroadcast();
  }

  resetPendingActions() {
    this.state.pendingActions = {
      battingIntent: 'Balanced',
      bowlingDelivery: 'Good Length',
      battingLocked: false,
      bowlingLocked: false,
      autoPlaySeconds: 10
    };
  }

  startAutoLoop() {
    if (this.autoTimer) clearInterval(this.autoTimer);
    this.autoTimer = setInterval(() => {
      if (!this.state || this.state.phaseStatus !== 'LIVE') return;
      const inn = this.getActiveInnings();
      if (!inn) return;

      const bowlTeam = this.getTeamObj(inn.bowlingTeamId);

      if (this.state.pendingDrs) {
        this.state.pendingDrs.secondsLeft = Math.max(0, this.state.pendingDrs.secondsLeft - 1);
        if (this.state.pendingDrs.secondsLeft <= 0) {
          this.dismissDrsPrompt();
        } else {
          this.onBroadcast();
        }
        return;
      }

      if (inn.needsBowlerSelection) {
        this.state.pendingActions.autoPlaySeconds = Math.max(0, this.state.pendingActions.autoPlaySeconds - 1);
        if (this.state.pendingActions.autoPlaySeconds <= 0) {
          const nextB = this.pickBestBowler(bowlTeam.xi, inn.bowlersStats, inn.lastOverBowlerId, Math.floor(inn.legalBalls / 6));
          inn.currentBowlerId = nextB.id;
          inn.needsBowlerSelection = false;
          this.state.pendingActions.autoPlaySeconds = 10;
        }
        this.onBroadcast();
        return;
      }

      if (this.state.pendingActions.battingLocked && this.state.pendingActions.bowlingLocked) {
        this.bowlNextBall();
        return;
      }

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
    if (inn.inningsNum === 2 && inn.target) {
      const ballsLeft = this.totalOvers * 6 - inn.legalBalls;
      const req = inn.target - inn.runs;
      const rrr = ballsLeft > 0 ? (req / ballsLeft) * 6 : 99;
      if (rrr > 12) return 'All-Out Slog';
      if (rrr > 8.5) return 'Attacking';
      if (wicketsLeft <= 3 && rrr < 6.5) return 'Defensive';
    }
    if (phase === 'Death' && wicketsLeft >= 4) return 'All-Out Slog';
    if (phase === 'Powerplay') return Math.random() < 0.65 ? 'Attacking' : 'Balanced';
    if (wicketsLeft <= 3) return 'Defensive';
    return Math.random() < 0.4 ? 'Attacking' : 'Balanced';
  }

  chooseFastSimDelivery(inn) {
    const phase = getPhase(Math.floor(inn.legalBalls / 6), this.totalOvers);
    const bowler = this.getTeamObj(inn.bowlingTeamId).xi.find((p) => p.id === inn.currentBowlerId);
    const isSpinner = bowler?.bowlingStyle?.toLowerCase().includes('spin') || bowler?.bowlingStyle?.toLowerCase().includes('orthodox');
    if (isSpinner) return Math.random() < 0.55 ? 'Slower Ball / Flighted Spin' : 'Good Length';
    if (phase === 'Death') return Math.random() < 0.55 ? 'Yorker' : 'Slower Ball / Flighted Spin';
    if (phase === 'Powerplay') return Math.random() < 0.55 ? 'Good Length' : 'Bouncer';
    return BOWLING_DELIVERIES[Math.floor(Math.random() * BOWLING_DELIVERIES.length)];
  }

  setBattingIntent(teamId, intent) {
    const inn = this.getActiveInnings();
    if (!inn || inn.battingTeamId !== teamId) return { ok: false };
    if (!BATTING_INTENTS.includes(intent)) return { ok: false };
    this.state.pendingActions.battingIntent = intent;
    this.state.pendingActions.battingLocked = true;
    this.onBroadcast();
    return { ok: true };
  }

  setBowlingDelivery(teamId, delivery) {
    const inn = this.getActiveInnings();
    if (!inn || inn.bowlingTeamId !== teamId) return { ok: false };
    if (!BOWLING_DELIVERIES.includes(delivery)) return { ok: false };
    this.state.pendingActions.bowlingDelivery = delivery;
    this.state.pendingActions.bowlingLocked = true;
    this.onBroadcast();
    return { ok: true };
  }

  selectNextBowler(teamId, bowlerId) {
    const inn = this.getActiveInnings();
    if (!inn || inn.bowlingTeamId !== teamId) return { ok: false };
    if (bowlerId === inn.lastOverBowlerId) return { ok: false, reason: 'No consecutive overs by the same bowler' };
    const st = inn.bowlersStats[bowlerId];
    if (!st || st.legalBalls >= this.maxBowlerOvers * 6) return { ok: false, reason: `Max ${this.maxBowlerOvers} overs reached` };
    inn.currentBowlerId = bowlerId;
    inn.needsBowlerSelection = false;
    this.state.pendingActions.autoPlaySeconds = 10;
    this.onBroadcast();
    return { ok: true };
  }

  simOver() {
    if (this.state.phaseStatus !== 'LIVE') return;
    if (this.state.pendingDrs) this.state.pendingDrs = null;
    const inn = this.getActiveInnings();
    if (!inn) return;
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
      this.state.pendingActions.battingIntent = this.chooseFastSimIntent(inn);
      this.state.pendingActions.bowlingDelivery = this.chooseFastSimDelivery(inn);
      this.bowlNextBall({ skipBroadcast: true, skipDrs: true });
    }
    this.onBroadcast();
  }

  simInnings() {
    if (this.state.phaseStatus !== 'LIVE') return;
    if (this.state.pendingDrs) this.state.pendingDrs = null;
    const startInnNum = this.state.currentInningsNum;
    let guard = 0;
    while (
      this.state.phaseStatus === 'LIVE' &&
      this.state.currentInningsNum === startInnNum &&
      guard < 160
    ) {
      guard++;
      const inn = this.getActiveInnings();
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
          id: subIn.id, fullName: subIn.fullName, role: subIn.primaryRole, isOverseas: subIn.isOverseas,
          runs: 0, balls: 0, fours: 0, sixes: 0, sr: 0, out: false, dismissalText: 'not out',
          confidence: 50, hitFifty: false, hitHundred: false
        };
      }
      if (inningsObj.bowlingTeamId === teamId && !inningsObj.bowlersStats[subIn.id]) {
        inningsObj.bowlersStats[subIn.id] = {
          id: subIn.id, fullName: subIn.fullName, bowlingStyle: subIn.bowlingStyle,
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

      if (inn.strikerId !== drs.batterId && drs.wasNextBatterBroughtIn) {
        inn.nextBatterIndex = Math.max(2, inn.nextBatterIndex - 1);
        inn.partnerships.pop();
        inn.strikerId = drs.batterId;
      }

      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, 'DRS', `DRS OVERTURNED! UltraEdge / Ball-Tracking shows NOT OUT! ${drs.batterName} survives and ${batTeam.shortName} keep their review!`, false, false);
    } else {
      inn.drsReviewsLeft = Math.max(0, inn.drsReviewsLeft - 1);
      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, 'OUT', `DRS UPHELD! Three Reds — ${drs.batterName} must depart! (${inn.drsReviewsLeft} review left).`, false, true);
    }

    this.state.pendingDrs = null;
    this.updateWinProbability(inn);
    this.afterBallCheck(inn, { legal: true, skipBroadcast: false });
    return { ok: true, overturned };
  }

  dismissDrsPrompt() {
    if (!this.state.pendingDrs) return;
    const inn = this.getActiveInnings();
    this.state.pendingDrs = null;
    if (inn) {
      this.afterBallCheck(inn, { legal: true, skipBroadcast: false });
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
    const batter = batTeam.xi.find((p) => p.id === inn.strikerId);
    const bowler = bowlTeam.xi.find((p) => p.id === inn.currentBowlerId);
    const fielder = bowlTeam.xi[Math.floor(Math.random() * bowlTeam.xi.length)];
    const bStat = inn.battersStats[batter.id];
    const bwStat = inn.bowlersStats[bowler.id];

    const overIndex = Math.floor(inn.legalBalls / 6);
    const phase = getPhase(overIndex, this.totalOvers);
    const intent = this.state.pendingActions.battingIntent || 'Balanced';
    const deliveryType = this.state.pendingActions.bowlingDelivery || 'Good Length';
    const pitch = this.state.pitchProfile;
    const isSpinner = bowler.bowlingStyle.toLowerCase().includes('spin') || bowler.bowlingStyle.toLowerCase().includes('orthodox');

    // Compute dynamic Batter vs Bowler edge
    const batPhase = phase === 'Powerplay' ? batter.battingSkills.powerplay : phase === 'Death' ? batter.battingSkills.deathOver : batter.battingSkills.middleOver;
    const bowlPhase = phase === 'Powerplay' ? bowler.bowlingSkills.powerplay : phase === 'Death' ? bowler.bowlingSkills.deathOver : bowler.bowlingSkills.middleOver;
    const batVsType = isSpinner ? batter.battingSkills.spinHandling : batter.battingSkills.paceHandling;
    const bowlTypeRating = isSpinner ? bowler.bowlingSkills.spin : bowler.bowlingSkills.pace;

    const batQuality = (batter.ratings.battingPower * 0.35 + batter.ratings.battingConsistency * 0.3 + batPhase * 0.2 + batVsType * 0.15) * (0.92 + bStat.confidence / 600);
    const dewSpinPenalty = inn.dewActive && isSpinner ? 0.91 : 1.0;
    const bowlQuality = (bowler.ratings.wicketTaking * 0.35 + bowler.ratings.bowlingEconomy * 0.25 + bowlPhase * 0.2 + bowlTypeRating * 0.2) * (isSpinner ? pitch.spinAssist : pitch.paceAssist) * dewSpinPenalty;

    // Tactical matchup modifier
    let runMod = pitch.battingEase * pitch.outfieldSpeed * (inn.dewActive ? 1.05 : 1.0);
    let wicketMod = 1.0;

    if (intent === 'Defensive') { runMod *= 0.65; wicketMod *= 0.45; }
    else if (intent === 'Balanced') { runMod *= 0.95; wicketMod *= 0.85; }
    else if (intent === 'Attacking') { runMod *= 1.24; wicketMod *= 1.22; }
    else if (intent === 'All-Out Slog') { runMod *= 1.48; wicketMod *= 1.65; }

    if (deliveryType === 'Yorker') {
      const exec = bowler.bowlingSkills.yorker / 85;
      runMod *= 0.82 / Math.max(0.8, exec);
      wicketMod *= 1.15 * exec;
      if (intent === 'All-Out Slog' && Math.random() < 0.18) wicketMod *= 1.4;
    } else if (deliveryType === 'Bouncer') {
      runMod *= pitch.bounce;
      if (intent === 'Attacking' || intent === 'All-Out Slog') wicketMod *= 1.18;
    } else if (deliveryType === 'Slower Ball / Flighted Spin') {
      if (intent === 'All-Out Slog') wicketMod *= 1.25;
      runMod *= 0.94;
    }

    const edgeRatio = (batQuality / Math.max(40, bowlQuality)) * runMod;

    // 1. Check Extras (Wide / No-Ball)
    const controlErr = Math.max(0.015, (100 - bowler.bowlingSkills.control) / 1400);
    const extraRoll = Math.random();
    if (extraRoll < controlErr * 1.15) {
      // Wide (+1 run, re-bowl)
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
      this.recordCaption(inn, overIndex, inn.legalBalls % 6, badge, caption, false, false);
      this.afterBallCheck(inn, { legal: false, skipBroadcast });
      return;
    }

    if (extraRoll < controlErr * 1.5) {
      // No Ball (+1 run + optional batter runs, re-bowl, triggers FREE HIT)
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

      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs: 1 + nbRuns, isWicket: false, extraType: 'NB',
        isFreeHit: true, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls
      });
      this.recordCaption(inn, overIndex, inn.legalBalls % 6, badge, caption, nbRuns >= 4, false);
      this.afterBallCheck(inn, { legal: false, skipBroadcast });
      return;
    }

    // 2. Legal Delivery Outcome
    inn.legalBalls += 1;
    bStat.balls += 1;
    bwStat.legalBalls += 1;
    inn.partnerships[inn.partnerships.length - 1].balls += 1;

    const wasFreeHit = inn.isFreeHit;
    inn.isFreeHit = false;

    const baseWicketProb = Math.min(0.16, Math.max(0.018, 0.048 * wicketMod * (bowlQuality / Math.max(45, batQuality))));
    const luckRoll = Math.random();

    // Realistic Luck Factor: even top batters can get an inside edge onto stumps!
    const badLuckBowled = !wasFreeHit && luckRoll < 0.008;

    let isWicket = false;
    let dismissalType = null;
    let luckEvent = null;
    let runs = 0;
    let extraType = null;

    if ((!wasFreeHit && Math.random() < baseWicketProb) || badLuckBowled) {
      isWicket = true;
      if (badLuckBowled) {
        dismissalType = 'Bowled';
        luckEvent = 'inside_edge';
      } else {
        const dRoll = Math.random();
        if (deliveryType === 'Yorker' && dRoll < 0.55) dismissalType = dRoll < 0.35 ? 'Bowled' : 'LBW';
        else if (isSpinner && intent === 'All-Out Slog' && dRoll < 0.25) dismissalType = 'Stumped';
        else if (dRoll < 0.56) dismissalType = 'Caught';
        else if (dRoll < 0.78) dismissalType = 'Bowled';
        else if (dRoll < 0.9) dismissalType = 'LBW';
        else if (dRoll < 0.98) dismissalType = 'Run Out';
        else dismissalType = 'Hit Wicket';
      }
    } else if (wasFreeHit && Math.random() < 0.012) {
      // Only Run Out allowed on Free Hit
      isWicket = true;
      dismissalType = 'Run Out';
    } else {
      // Scoring distribution driven by edgeRatio & boundarySize
      const bndScale = 1 / pitch.boundarySize;
      const sixProb = Math.min(0.24, Math.max(0.015, 0.055 * edgeRatio * bndScale * (intent === 'All-Out Slog' ? 1.7 : intent === 'Defensive' ? 0.2 : 1)));
      const fourProb = Math.min(0.30, Math.max(0.04, 0.125 * edgeRatio * bndScale * (intent === 'Defensive' ? 0.45 : 1)));
      const threeProb = 0.012;
      const twoProb = 0.095 * Math.min(1.3, edgeRatio);
      const oneProb = 0.34;
      const byeProb = 0.018;

      const r = Math.random();
      if (r < sixProb) runs = 6;
      else if (r < sixProb + fourProb) {
        runs = 4;
        if (Math.random() < 0.12) luckEvent = 'lucky_edge';
      } else if (r < sixProb + fourProb + threeProb) runs = 3;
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

    let triggeredDrs = false;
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
      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, badge, caption, false, true, dismissalType);

      // Bring in next batter
      let broughtNext = false;
      if (inn.wickets < 10 && inn.nextBatterIndex < batTeam.xi.length) {
        const nextBat = batTeam.xi[inn.nextBatterIndex++];
        inn.strikerId = nextBat.id;
        broughtNext = true;
        const nonStriker = batTeam.xi.find((p) => p.id === inn.nonStrikerId);
        inn.partnerships.push({
          batter1Id: nextBat.id,
          batter1Name: nextBat.fullName,
          batter2Id: nonStriker.id,
          batter2Name: nonStriker.fullName,
          runs: 0,
          balls: 0
        });
      }

      if (!skipDrs && inn.drsReviewsLeft > 0 && (dismissalType === 'LBW' || dismissalType === 'Caught') && inn.wickets <= 10) {
        triggeredDrs = true;
        this.state.pendingDrs = {
          batterId: batter.id,
          batterName: batter.fullName,
          bowlerId: bowler.id,
          dismissalType,
          phase,
          wasNextBatterBroughtIn: broughtNext,
          secondsLeft: 6
        };
      }
    } else {
      bwStat.consecutiveWickets = 0;
      inn.runs += runs;
      inn.phaseStats[phase].runs += runs;
      inn.currentOverRuns += runs;
      inn.partnerships[inn.partnerships.length - 1].runs += runs;

      // Record 2D Wagon Wheel shot & Pitch Map coordinates
      if (runs > 0) {
        const angle = Math.floor(Math.random() * 360);
        const distance = runs === 6 ? 95 : runs === 4 ? 85 : runs === 3 ? 65 : runs === 2 ? 48 : 30;
        const zone = angle < 45 ? 'Third Man' : angle < 90 ? 'Point' : angle < 135 ? 'Cover' : angle < 180 ? 'Long Off' : angle < 225 ? 'Long On' : angle < 270 ? 'Mid-Wicket' : angle < 315 ? 'Square Leg' : 'Fine Leg';
        inn.wagonShots.push({ runs, angle, distance, zone });
        if (inn.wagonShots.length > 60) inn.wagonShots.shift();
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

      let milestoneReached = null;
      if (bStat.runs >= 100 && !bStat.hitHundred) { bStat.hitHundred = true; milestoneReached = 100; }
      else if (bStat.runs >= 50 && !bStat.hitFifty) { bStat.hitFifty = true; milestoneReached = 50; }

      const badge = extraType ? `${runs}${extraType}` : String(runs);
      inn.currentOverBalls.push(badge);
      inn.recentBalls.push(badge);
      if (inn.recentBalls.length > 12) inn.recentBalls.shift();

      const caption = generateBallCommentary({
        batter, bowler, fielder, outcome: badge, runs, isWicket: false, extraType,
        isFreeHit: wasFreeHit, intent, deliveryType, venue: this.state.venue,
        inningsNum: inn.inningsNum, target: inn.target, teamScore: inn.runs, wickets: inn.wickets,
        ballsRemaining: this.totalOvers * 6 - inn.legalBalls, batterRunsAfter: bStat.runs, batterBallsAfter: bStat.balls,
        milestoneReached, isHatTrickBall, luckEvent
      });
      this.recordCaption(inn, Math.floor((inn.legalBalls - 1) / 6), ((inn.legalBalls - 1) % 6) + 1, badge, caption, runs >= 4, false);

      if (runs % 2 === 1) this.rotateStrike(inn);
    }

    // Update derived stats
    bStat.sr = bStat.balls > 0 ? Number(((bStat.runs / bStat.balls) * 100).toFixed(1)) : 0;
    bwStat.overs = formatOvers(bwStat.legalBalls);
    bwStat.economy = bwStat.legalBalls > 0 ? Number(((bwStat.runs / bwStat.legalBalls) * 6).toFixed(2)) : 0;
    inn.oversText = formatOvers(inn.legalBalls);

    // End of Over check
    if (inn.legalBalls > 0 && inn.legalBalls % 6 === 0) {
      if (inn.currentOverRuns === 0) bwStat.maidens += 1;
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
      if (inn.legalBalls < this.totalOvers * 6 && inn.wickets < 10) {
        inn.needsBowlerSelection = true;
      }
    }

    this.updateWinProbability(inn);
    if (triggeredDrs) {
      if (!skipBroadcast) this.onBroadcast();
      return;
    }
    this.afterBallCheck(inn, { legal: true, skipBroadcast });
  }

  rotateStrike(inn) {
    const tmp = inn.strikerId;
    inn.strikerId = inn.nonStrikerId;
    inn.nonStrikerId = tmp;
  }

  recordCaption(inn, overNum, ballInOver, badge, text, isBoundary, isWicket, dismissalType = null) {
    const entry = {
      id: `${inn.inningsNum}_${inn.legalBalls}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      inningsNum: inn.inningsNum,
      overBall: `${overNum}.${ballInOver}`,
      badge,
      text,
      isBoundary,
      isWicket,
      dismissalType
    };
    this.state.latestBall = entry;
    this.state.captionsLog.unshift(entry);
    if (this.state.captionsLog.length > 150) this.state.captionsLog.pop();
  }

  updateWinProbability(inn) {
    const totalBalls = this.totalOvers * 6;
    const isHomeBat = inn.battingTeamId === this.homeTeam.franchiseId;
    let batWin = 50;

    if (inn.inningsNum === 1) {
      const crr = inn.legalBalls > 0 ? (inn.runs / inn.legalBalls) * 6 : 7.5;
      const parRate = (this.state.pitchProfile.parScore20 / 20) * (this.totalOvers / 20);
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
      // Save partial over summary if innings ended mid-over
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
        }, skipBroadcast ? 10 : 2500);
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
    this.onBroadcast();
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
    return this.state;
  }
}
