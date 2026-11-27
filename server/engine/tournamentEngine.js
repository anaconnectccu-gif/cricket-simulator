/**
 * Private Room League & Playoffs Tournament Engine (Section 9)
 * - Round-robin fixtures + Points Table with accurate Net Run Rate (NRR)
 * - IPL-style Playoffs: Qualifier 1 (1 vs 2), Eliminator (3 vs 4), Qualifier 2, Final
 */

export class TournamentEngine {
  constructor(teams, totalOvers = 20) {
    this.totalOvers = totalOvers;
    this.standings = {};
    for (const t of teams) {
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
    let fIdx = 1;
    if (teams.length === 2) {
      // Home & Away 2-match league series before the Grand Final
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
    this.phase = 'LEAGUE'; // LEAGUE | PLAYOFFS | COMPLETED
    this.championTeamId = null;
    this.playerStats = {}; // playerId -> { id, fullName, teamShort, primaryColor, runs, balls, fours, sixes, wickets, legalBalls, runsConceded }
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

    fix.status = 'COMPLETED';
    fix.resultText = matchState.resultText;
    fix.winnerTeamId = matchState.winnerTeamId;

    if (fix.stage === 'LEAGUE') {
      const inn1 = matchState.innings[0];
      const inn2 = matchState.innings[1];
      const t1 = this.standings[inn1.battingTeamId];
      const t2 = this.standings[inn2.battingTeamId];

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

      // Check if all league games done -> generate playoffs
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
      // Direct Final if < 4 teams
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
      phase: this.phase,
      championTeamId: this.championTeamId,
      standings: this.getSortedStandings(),
      fixtures: this.fixtures,
      leaders: { orangeCap, purpleCap, mostSixes }
    };
  }
}
