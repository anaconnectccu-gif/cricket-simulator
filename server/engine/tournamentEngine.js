/**
 * Private Room Tournament Engine (Section 9 + Knockout Bracket Mode)
 * Supports two modes:
 * 1. LEAGUE: IPL-style Round-Robin + Points Table with NRR + Top-4 Playoffs (Q1, ELIM, Q2, FINAL)
 * 2. KNOCKOUT: Randomized ("by chance") 1v1 Single-Elimination Bracket Tree for 2..10 teams
 *    - e.g. 8 teams: QF1..QF4 (4x 1v1) -> SF1, SF2 (2x 1v1) -> FINAL (1v1) -> WINNER
 *    - e.g. 6 teams: 2 Play-In 1v1s + 2 random Byes -> SF1, SF2 -> FINAL -> WINNER
 */

function shuffleTeams(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class TournamentEngine {
  constructor(teams, totalOvers = 20, mode = 'LEAGUE') {
    this.totalOvers = totalOvers;
    this.mode = mode === 'KNOCKOUT' ? 'KNOCKOUT' : 'LEAGUE';
    this.teamsMeta = {};
    this.standings = {};

    for (const t of teams) {
      this.teamsMeta[t.franchiseId] = {
        franchiseId: t.franchiseId,
        shortName: t.shortName,
        name: t.name,
        primaryColor: t.primaryColor
      };
      this.standings[t.franchiseId] = {
        franchiseId: t.franchiseId,
        shortName: t.shortName,
        name: t.name,
        primaryColor: t.primaryColor,
        played: 0,
        won: 0,
        lost: 0,
        tied: 0,
        points: 0,
        runsFor: 0,
        oversFaced: 0,
        runsAgainst: 0,
        oversBowled: 0,
        nrr: 0
      };
    }

    this.fixtures = [];
    this.bracket = null;
    this.phase = this.mode === 'KNOCKOUT' ? 'KNOCKOUT' : 'LEAGUE';
    this.championTeamId = null;
    this.playerStats = {};

    if (this.mode === 'KNOCKOUT') {
      this.initKnockoutBracket(teams);
    } else {
      this.initLeagueFixtures(teams);
    }
  }

  initLeagueFixtures(teams) {
    let fIdx = 1;
    if (teams.length === 2) {
      this.fixtures.push(
        {
          fixtureId: `M${fIdx++}`,
          stage: 'LEAGUE',
          homeTeamId: teams[0].franchiseId,
          awayTeamId: teams[1].franchiseId,
          status: 'PENDING',
          resultText: null,
          winnerTeamId: null
        },
        {
          fixtureId: `M${fIdx++}`,
          stage: 'LEAGUE',
          homeTeamId: teams[1].franchiseId,
          awayTeamId: teams[0].franchiseId,
          status: 'PENDING',
          resultText: null,
          winnerTeamId: null
        }
      );
    } else {
      for (let i = 0; i < teams.length; i++) {
        for (let j = i + 1; j < teams.length; j++) {
          this.fixtures.push({
            fixtureId: `M${fIdx++}`,
            stage: 'LEAGUE',
            homeTeamId: teams[i].franchiseId,
            awayTeamId: teams[j].franchiseId,
            status: 'PENDING',
            resultText: null,
            winnerTeamId: null
          });
        }
      }
    }
  }

  initKnockoutBracket(teams) {
    const drawn = shuffleTeams(teams);
    const n = drawn.length;
    // Largest power of 2 <= n (e.g. 8->8, 6->4, 4->4, 10->8, 2->2)
    let p = 1;
    while (p * 2 <= n) p *= 2;
    const playInMatchesCount = n - p;
    const directTeamsCount = n - playInMatchesCount * 2;

    const roundNameForSize = (matchCount) => {
      if (matchCount === 1) return 'Grand Final';
      if (matchCount === 2) return 'Semifinals';
      if (matchCount === 4) return 'Quarterfinals';
      return 'Round of 16';
    };

    const rounds = [];
    const round1Seeds = []; // array of either { teamId } or { fixtureId }

    // First, direct-bye teams enter the main power-of-2 round automatically
    for (let i = 0; i < directTeamsCount; i++) {
      round1Seeds.push({ teamId: drawn[i].franchiseId });
    }

    // Play-in round (when N is not an exact power of 2, e.g., 6 teams -> 2 play-ins + 2 byes)
    if (playInMatchesCount > 0) {
      const playInNodes = [];
      let ptr = directTeamsCount;
      for (let m = 1; m <= playInMatchesCount; m++) {
        const t1 = drawn[ptr++].franchiseId;
        const t2 = drawn[ptr++].franchiseId;
        const fId = `KO_R1_M${m}`;
        const fix = {
          fixtureId: fId,
          stage: 'KNOCKOUT',
          roundIndex: 0,
          label: `Play-In 1v1 #${m}`,
          homeTeamId: t1,
          awayTeamId: t2,
          status: 'PENDING',
          resultText: null,
          winnerTeamId: null
        };
        this.fixtures.push(fix);
        playInNodes.push({ fixtureId: fId });
        round1Seeds.push({ fromFixtureId: fId });
      }
      rounds.push({
        roundName: 'Play-In 1v1',
        nodes: playInNodes
      });
    }

    // Main power-of-2 elimination rounds down to Final
    let prevSlots = round1Seeds;
    let roundCounter = rounds.length;
    while (prevSlots.length >= 2) {
      const matchCount = prevSlots.length / 2;
      const rName = roundNameForSize(matchCount);
      const rNodes = [];
      const nextSlots = [];

      for (let m = 0; m < matchCount; m++) {
        const s1 = prevSlots[m * 2];
        const s2 = prevSlots[m * 2 + 1];
        const fId = matchCount === 1 ? 'FINAL' : `KO_${rName.slice(0, 2).toUpperCase()}${m + 1}`;
        const homeId = s1.teamId || null;
        const awayId = s2.teamId || null;
        const fix = {
          fixtureId: fId,
          stage: matchCount === 1 ? 'FINAL' : 'KNOCKOUT',
          roundIndex: roundCounter,
          label: matchCount === 1 ? 'GRAND FINAL (1v1)' : `${rName} #${m + 1}`,
          homeTeamId: homeId,
          awayTeamId: awayId,
          homeSourceFixtureId: s1.fromFixtureId || null,
          awaySourceFixtureId: s2.fromFixtureId || null,
          status: homeId && awayId ? 'PENDING' : 'WAITING',
          resultText: null,
          winnerTeamId: null
        };
        this.fixtures.push(fix);
        rNodes.push({ fixtureId: fId });
        nextSlots.push({ fromFixtureId: fId });
      }
      rounds.push({ roundName: rName, nodes: rNodes });
      prevSlots = nextSlots;
      roundCounter++;
    }

    this.bracket = {
      mode: 'KNOCKOUT',
      drawOrder: drawn.map((t) => t.franchiseId),
      rounds
    };
  }

  accumulatePlayerStats(matchState) {
    for (const inn of matchState.innings) {
      if (!inn) continue;
      for (const b of Object.values(inn.battersStats || {})) {
        if (b.balls === 0 && !b.out) continue;
        if (!this.playerStats[b.id]) {
          this.playerStats[b.id] = {
            id: b.id, fullName: b.fullName, teamShort: inn.battingShortName, primaryColor: inn.battingColor,
            runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 0, legalBalls: 0, runsConceded: 0
          };
        }
        const ps = this.playerStats[b.id];
        ps.runs += b.runs;
        ps.balls += b.balls;
        ps.fours += b.fours;
        ps.sixes += b.sixes;
      }
      for (const bw of Object.values(inn.bowlersStats || {})) {
        if (bw.legalBalls === 0 && bw.runs === 0) continue;
        if (!this.playerStats[bw.id]) {
          this.playerStats[bw.id] = {
            id: bw.id, fullName: bw.fullName, teamShort: inn.bowlingShortName, primaryColor: inn.bowlingColor,
            runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 0, legalBalls: 0, runsConceded: 0
          };
        }
        const ps = this.playerStats[bw.id];
        ps.wickets += bw.wickets;
        ps.legalBalls += bw.legalBalls;
        ps.runsConceded += bw.runs;
      }
    }
  }

  recordMatchResult(fixtureId, matchState) {
    const fix = this.fixtures.find((f) => f.fixtureId === fixtureId);
    if (!fix || fix.status === 'COMPLETED') return;

    this.accumulatePlayerStats(matchState);

    const inn1 = matchState.innings[0];
    const inn2 = matchState.innings[1];
    const resolvedWinner =
      matchState.winnerTeamId && matchState.winnerTeamId !== 'TIE'
        ? matchState.winnerTeamId
        : (fix.stage !== 'LEAGUE' ? fix.homeTeamId : 'TIE');

    fix.status = 'COMPLETED';
    fix.resultText = matchState.resultText;
    fix.winnerTeamId = resolvedWinner;
    fix.scoreSummary = inn1 && inn2
      ? `${inn1.battingShortName} ${inn1.runs}/${inn1.wickets} vs ${inn2.battingShortName} ${inn2.runs}/${inn2.wickets}`
      : null;

    if (inn1 && inn2) {
      const t1 = this.standings[inn1.battingTeamId];
      const t2 = this.standings[inn2.battingTeamId];
      if (t1 && t2) {
        const overs1 = inn1.wickets >= 10 ? this.totalOvers : inn1.legalBalls / 6;
        const overs2 = inn2.wickets >= 10 ? this.totalOvers : inn2.legalBalls / 6;

        t1.played += 1;
        t2.played += 1;
        t1.runsFor += inn1.runs;
        t1.oversFaced += Math.max(0.1, overs1);
        t1.runsAgainst += inn2.runs;
        t1.oversBowled += Math.max(0.1, overs2);

        t2.runsFor += inn2.runs;
        t2.oversFaced += Math.max(0.1, overs2);
        t2.runsAgainst += inn1.runs;
        t2.oversBowled += Math.max(0.1, overs1);

        if (matchState.winnerTeamId === t1.franchiseId) {
          t1.won += 1; t1.points += 2; t2.lost += 1;
        } else if (matchState.winnerTeamId === t2.franchiseId) {
          t2.won += 1; t2.points += 2; t1.lost += 1;
        } else {
          t1.tied += 1; t2.tied += 1; t1.points += 1; t2.points += 1;
        }

        for (const s of [t1, t2]) {
          const forRate = s.oversFaced > 0 ? s.runsFor / s.oversFaced : 0;
          const agRate = s.oversBowled > 0 ? s.runsAgainst / s.oversBowled : 0;
          s.nrr = Number((forRate - agRate).toFixed(3));
        }
      }
    }

    if (this.mode === 'KNOCKOUT') {
      if (fix.stage === 'FINAL') {
        this.phase = 'COMPLETED';
        this.championTeamId = resolvedWinner;
      } else {
        for (const nextFix of this.fixtures) {
          if (nextFix.homeSourceFixtureId === fix.fixtureId) nextFix.homeTeamId = resolvedWinner;
          if (nextFix.awaySourceFixtureId === fix.fixtureId) nextFix.awayTeamId = resolvedWinner;
          if (nextFix.status === 'WAITING' && nextFix.homeTeamId && nextFix.awayTeamId) {
            nextFix.status = 'PENDING';
          }
        }
      }
      return;
    }

    if (fix.stage === 'LEAGUE') {
      const allLeagueDone = this.fixtures.filter((f) => f.stage === 'LEAGUE').every((f) => f.status === 'COMPLETED');
      if (allLeagueDone) {
        this.generatePlayoffs();
      }
    } else if (fix.stage === 'Q1' || fix.stage === 'ELIM') {
      const q1 = this.fixtures.find((f) => f.stage === 'Q1');
      const elim = this.fixtures.find((f) => f.stage === 'ELIM');
      if (q1?.status === 'COMPLETED' && elim?.status === 'COMPLETED' && !this.fixtures.some((f) => f.stage === 'Q2')) {
        const loserQ1 = q1.winnerTeamId === q1.homeTeamId ? q1.awayTeamId : q1.homeTeamId;
        this.fixtures.push({
          fixtureId: 'Q2',
          stage: 'Q2',
          label: 'Qualifier 2',
          homeTeamId: loserQ1,
          awayTeamId: elim.winnerTeamId,
          status: 'PENDING',
          resultText: null,
          winnerTeamId: null
        });
      }
    } else if (fix.stage === 'Q2') {
      const q1 = this.fixtures.find((f) => f.stage === 'Q1');
      this.fixtures.push({
        fixtureId: 'FINAL',
        stage: 'FINAL',
        label: 'IPL GRAND FINAL',
        homeTeamId: q1.winnerTeamId,
        awayTeamId: fix.winnerTeamId,
        status: 'PENDING',
        resultText: null,
        winnerTeamId: null
      });
    } else if (fix.stage === 'FINAL') {
      this.phase = 'COMPLETED';
      this.championTeamId = fix.winnerTeamId;
    }
  }

  generatePlayoffs() {
    const table = this.getSortedStandings();
    if (table.length < 4) {
      this.phase = 'PLAYOFFS';
      this.fixtures.push({
        fixtureId: 'FINAL',
        stage: 'FINAL',
        label: 'GRAND FINAL',
        homeTeamId: table[0].franchiseId,
        awayTeamId: table[1].franchiseId,
        status: 'PENDING',
        resultText: null,
        winnerTeamId: null
      });
      return;
    }
    this.phase = 'PLAYOFFS';
    this.fixtures.push(
      {
        fixtureId: 'Q1',
        stage: 'Q1',
        label: 'Qualifier 1',
        homeTeamId: table[0].franchiseId,
        awayTeamId: table[1].franchiseId,
        status: 'PENDING',
        resultText: null,
        winnerTeamId: null
      },
      {
        fixtureId: 'ELIM',
        stage: 'ELIM',
        label: 'Eliminator',
        homeTeamId: table[2].franchiseId,
        awayTeamId: table[3].franchiseId,
        status: 'PENDING',
        resultText: null,
        winnerTeamId: null
      }
    );
  }

  getSortedStandings() {
    return Object.values(this.standings).sort((a, b) => b.points - a.points || b.nrr - a.nrr || b.won - a.won);
  }

  getPublicState() {
    const allStats = Object.values(this.playerStats);
    const orangeCap = [...allStats].filter((p) => p.runs > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls).slice(0, 5);
    const purpleCap = [...allStats].filter((p) => p.wickets > 0).sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded).slice(0, 5);
    const mostSixes = [...allStats].filter((p) => p.sixes > 0).sort((a, b) => b.sixes - a.sixes).slice(0, 5);

    return {
      totalOvers: this.totalOvers,
      mode: this.mode,
      phase: this.phase,
      championTeamId: this.championTeamId,
      teamsMeta: this.teamsMeta,
      standings: this.getSortedStandings(),
      fixtures: this.fixtures,
      bracket: this.bracket,
      playerStats: this.playerStats,
      leaders: { orangeCap, purpleCap, mostSixes }
    };
  }

  toSnapshot() {
    return {
      totalOvers: this.totalOvers,
      mode: this.mode,
      teamsMeta: this.teamsMeta,
      standings: this.standings,
      fixtures: this.fixtures,
      bracket: this.bracket,
      phase: this.phase,
      championTeamId: this.championTeamId,
      playerStats: this.playerStats
    };
  }

  static fromSnapshot(snapshot, fallbackOvers = 20) {
    const t = Object.create(TournamentEngine.prototype);
    t.totalOvers = snapshot.totalOvers || fallbackOvers;
    t.mode = snapshot.mode || 'LEAGUE';
    t.teamsMeta = snapshot.teamsMeta || {};
    if (Array.isArray(snapshot.standings)) {
      t.standings = {};
      for (const s of snapshot.standings) {
        if (s?.franchiseId) t.standings[s.franchiseId] = s;
      }
    } else {
      t.standings = snapshot.standings || {};
    }
    t.fixtures = snapshot.fixtures || [];
    t.bracket = snapshot.bracket || null;
    t.phase = snapshot.phase || 'LEAGUE';
    t.championTeamId = snapshot.championTeamId || null;
    t.playerStats = snapshot.playerStats || {};
    return t;
  }
}
