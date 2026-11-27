import assert from 'node:assert/strict';
import { IPL_FRANCHISES, CUSTOM_STATE_PRESETS } from '../data/franchises.js';
import { playerDb } from '../db/importer.js';
import { AuctionEngine, getNextBidAmount } from '../engine/auctionEngine.js';
import { MatchEngine, autoSelectPlayingXI } from '../engine/matchEngine.js';
import { TournamentEngine } from '../engine/tournamentEngine.js';
import { RoomManager } from '../roomManager.js';

console.log('=== Running Cricket Auction & Match Simulator Test Suite ===');

// 1. Franchises & Pitch Physics
assert.equal(IPL_FRANCHISES.length, 10, 'Must have all 10 IPL franchises');
assert.ok(CUSTOM_STATE_PRESETS.length >= 8, 'Must have Custom State presets');

// 2. Universal Cricket Player Database
const allPlayers = playerDb.getAllPlayers();
assert.ok(allPlayers.length > 400, `Expected >400 unique players, got ${allPlayers.length}`);
assert.ok(allPlayers.every((p) => p.franchiseId === null && p.currentOwner === null), 'No player may be pre-assigned to a franchise');

// Verify distinct players with similar names were NOT merged
const kuldeep = allPlayers.find((p) => p.fullName === 'Kuldeep Yadav');
const kuldip = allPlayers.find((p) => p.fullName === 'Kuldip Yadav');
assert.ok(kuldeep && kuldip && kuldeep.id !== kuldip.id, 'Kuldeep Yadav and Kuldip Yadav must remain distinct players');

// Verify sections & search
const sections = playerDb.getSectionsSummary();
assert.equal(sections.length, 12, 'Must expose all 12 Section J database categories');
for (const sec of ['IPL Auction Register', 'Associate Nation Players', 'Cricket Legends', 'Indian Domestic Players']) {
  const s = sections.find((x) => x.name === sec);
  assert.ok(s && s.count > 0, `Section ${sec} must be populated`);
}

// 2b. RoomManager Real-Human-Only Enforcement (No Bots)
const mockIo = { to: () => ({ emit: () => {} }) };
const rm = new RoomManager(mockIo);
const { room: humanRoom, player: hostPlayer } = rm.createRoom({ displayName: 'CaptainOne', socketId: 'sock_1' });
const onePlayerStart = rm.startAuction(humanRoom, hostPlayer.socketId);
assert.equal(onePlayerStart.ok, false, 'Auction must NOT start with only 1 player (bots disabled)');
assert.match(onePlayerStart.reason, /at least 2 real human players/i);

const joinRes = rm.joinRoom({ rawCode: humanRoom.code, displayName: 'CaptainTwo', socketId: 'sock_2' });
assert.ok(joinRes.player && !joinRes.error, '2nd human player should join cleanly');
const unreadyStart = rm.startAuction(humanRoom, hostPlayer.socketId);
assert.equal(unreadyStart.ok, false, 'Auction must require joined human players to be ready');
rm.toggleReady(humanRoom, 'sock_2');
const twoPlayerStart = rm.startAuction(humanRoom, hostPlayer.socketId);
assert.equal(twoPlayerStart.ok, true, 'Auction must start once >= 2 ready real human players are in room');
assert.equal(humanRoom.franchises.length, 2, 'Only real human franchises may compete');
assert.ok(humanRoom.franchises.every((f) => !f.isAI), 'No franchise may be marked as an AI bot');
rm.shutdownAll();

// 3. Auction Engine & Safeguards
assert.equal(getNextBidAmount(50, 50, true), 60, '+10L below 1 Cr');
assert.equal(getNextBidAmount(100, 50, true), 120, '+20L between 1 Cr and 5 Cr');
assert.equal(getNextBidAmount(500, 50, true), 525, '+25L between 5 Cr and 10 Cr');
assert.equal(getNextBidAmount(1000, 50, true), 1050, '+50L at 10 Cr+');

const pool = playerDb.buildAuctionPool({ includeLegends: true, poolScope: 'ipl_universe' });
const testRoom = {
  code: '6-3-4-5-6-7',
  config: { startingPurseLakhs: 12500, minSquadSize: 11, maxSquadSize: 20 },
  franchises: IPL_FRANCHISES.slice(0, 4).map((f, idx) => ({
    ...f,
    ownerId: `u_${idx}`,
    ownerName: `Manager ${idx}`,
    isAI: false
  })),
  playerPool: pool
};

const auction = new AuctionEngine(testRoom, () => {});
auction.start();

// Test invalid / fractional / non-increment customAmount rejection
const invalidFloatBid = auction.placeBid('CSK', 250.5);
assert.equal(invalidFloatBid.ok, false, 'Fractional customAmount must be rejected');
const invalidNegativeBid = auction.placeBid('CSK', -100);
assert.equal(invalidNegativeBid.ok, false, 'Negative customAmount must be rejected');

// Test purse reservation guard
const csk = auction.state.teams.CSK;
csk.purseRemaining = 320; // 11 slots needed -> min reserve for remaining 10 slots = 300L -> max allowed bid = 20L
const blockedBid = auction.placeBid('CSK', 100);
assert.equal(blockedBid.ok, false, 'Purse reservation guard must block bids that leave insufficient funds for 11 players');

// Restore purse & place valid bid + test forceHammer
csk.purseRemaining = 12500;
const validBid = auction.placeBid('CSK');
assert.equal(validBid.ok, true, 'Valid bid should succeed');
assert.equal(auction.state.highestBidderId, 'CSK');
auction.forceHammer();
assert.equal(csk.squad.length, 1, 'forceHammer should sell lot to highest bidder immediately');

// Test auto-fill squads completes cleanly
auction.autoFillRemainingSquads();
assert.equal(auction.state.status, 'COMPLETED');
for (const team of Object.values(auction.state.teams)) {
  assert.ok(team.squad.length >= 11, `${team.shortName} must have at least 11 players`);
  assert.ok(team.overseasCount <= 8, `${team.shortName} overseas count must be <= 8`);
}

// 4. Playing XI & Match Simulation Engine
const teamIds = Object.keys(auction.state.teams);
const buildMatchTeam = (fid) => {
  const t = auction.state.teams[fid];
  const setup = autoSelectPlayingXI(t.squad);
  const xi = setup.xiIds.map((id) => t.squad.find((p) => p.id === id));
  const xiSet = new Set(setup.xiIds);
  const impactSubs = t.squad.filter((p) => !xiSet.has(p.id)).slice(0, 4);
  assert.ok(xi.filter((p) => p.isOverseas).length <= 4, 'Playing XI must have <= 4 overseas players');
  return { ...t, xi, impactSubs, captainId: setup.captainId, wkId: setup.wkId };
};

const homeTeam = buildMatchTeam(teamIds[0]);
const awayTeam = buildMatchTeam(teamIds[1]);

const match = new MatchEngine({
  matchId: 'test_match_1',
  homeTeam,
  awayTeam,
  totalOvers: 5,
  impactPlayerRule: true,
  dewFactor: true,
  onBroadcast: () => {}
});

// Verify upcoming queue & forceHammer support exist
assert.ok(Array.isArray(auction.getPublicState().upcomingPlayers), 'Auction must expose upcomingPlayers queue');

// Simulate toss synchronously for test
match.state.toss.winnerTeamId = homeTeam.franchiseId;
match.state.phaseStatus = 'TOSS_DECIDE';
match.decideToss(homeTeam.franchiseId, 'BAT');
assert.equal(match.state.phaseStatus, 'LIVE');

// Test Impact Player Sub if bench exists
if (homeTeam.impactSubs.length > 0) {
  const subOut = homeTeam.xi[homeTeam.xi.length - 1];
  const subIn = homeTeam.impactSubs.find((p) => !p.isOverseas || homeTeam.xi.filter((x) => x.isOverseas).length < 4 || subOut.isOverseas);
  if (subIn) {
    const subRes = match.applyImpactSub(homeTeam.franchiseId, subOut.id, subIn.id);
    assert.equal(subRes.ok, true, 'Impact Player substitution should succeed');
  }
}

// Sim innings 1 and test DRS pending flow on synthetic 10th-wicket LBW if triggered, plus innings 2
match.state.pendingDrs = {
  innNum: 1,
  dismissalType: 'LBW',
  batterId: inn1BatId(),
  batterName: 'Test Batter',
  bowlerId: awayTeam.xi[0].id,
  battingTeamId: homeTeam.franchiseId,
  bowlingTeamId: awayTeam.franchiseId,
  wicketNumber: 10,
  wasOut: true,
  reviewTaken: false,
  expiresAt: Date.now() + 5000
};
function inn1BatId() {
  return match.state.innings[0].strikerId;
}
const drsRes = match.requestDrsReview(homeTeam.franchiseId, 'BAT');
assert.equal(drsRes.ok, true, 'DRS review must work even on 10th wicket');
match.state.pendingDrs = null;

match.simInnings();
// Trigger innings 2 immediately without waiting 2.5s timeout
const inn1 = match.state.innings[0];
assert.ok(inn1.legalBalls <= 30, '5-over innings cannot exceed 30 legal balls');
assert.ok(inn1.phaseStats && inn1.wagonShots, 'Innings must track phaseStats and wagonShots');
match.startInnings(2, awayTeam, homeTeam, inn1.runs + 1);
assert.equal(match.state.innings[1].dewActive, true, '2nd innings should activate dewFactor');
match.simInnings();

assert.equal(match.state.phaseStatus, 'COMPLETED', 'Match must complete after 2nd innings');
assert.ok(match.state.resultText, 'Match result text must be generated');
assert.ok(match.state.playerOfTheMatch, 'Player of the Match must be calculated');

// 5. Tournament League & Playoffs Engine
const tourney = new TournamentEngine(Object.values(auction.state.teams), 5);
const leagueFixtures = [...tourney.fixtures];
assert.equal(leagueFixtures.length, 6, '4-team round robin produces 6 league fixtures');
for (const fix of leagueFixtures) {
  tourney.recordMatchResult(fix.fixtureId, {
    winnerTeamId: fix.homeTeamId,
    resultText: `${fix.homeTeamId} won`,
    innings: [
      {
        battingTeamId: fix.homeTeamId, battingShortName: fix.homeTeamId, battingColor: '#fff',
        bowlingTeamId: fix.awayTeamId, bowlingShortName: fix.awayTeamId, bowlingColor: '#000',
        runs: 65, wickets: 2, legalBalls: 30,
        battersStats: { p1: { id: 'p1', fullName: 'Test Batter', runs: 42, balls: 20, fours: 4, sixes: 2, out: false } },
        bowlersStats: { b1: { id: 'b1', fullName: 'Test Bowler', wickets: 2, legalBalls: 12, runs: 14 } }
      },
      {
        battingTeamId: fix.awayTeamId, battingShortName: fix.awayTeamId, battingColor: '#000',
        bowlingTeamId: fix.homeTeamId, bowlingShortName: fix.homeTeamId, bowlingColor: '#fff',
        runs: 50, wickets: 6, legalBalls: 30,
        battersStats: {}, bowlersStats: {}
      }
    ]
  });
}
assert.equal(tourney.phase, 'PLAYOFFS', 'Tournament must transition to PLAYOFFS after league stage');
assert.ok(tourney.getPublicState().leaders.orangeCap.length > 0, 'Orange Cap leaderboard must populate');
assert.ok(tourney.getPublicState().leaders.purpleCap.length > 0, 'Purple Cap leaderboard must populate');
assert.ok(tourney.fixtures.some((f) => f.stage === 'Q1') && tourney.fixtures.some((f) => f.stage === 'ELIM'));

// 5b. 2-Team Home/Away Series + Grand Final Tournament Flow
const twoTeamTourney = new TournamentEngine(Object.values(auction.state.teams).slice(0, 2), 5);
assert.equal(twoTeamTourney.fixtures.length, 2, '2-team tournament schedules Home & Away league series before Final');
for (const fix of [...twoTeamTourney.fixtures]) {
  twoTeamTourney.recordMatchResult(fix.fixtureId, {
    winnerTeamId: fix.homeTeamId,
    resultText: `${fix.homeTeamId} won`,
    innings: [
      {
        battingTeamId: fix.homeTeamId, battingShortName: fix.homeTeamId, battingColor: '#fff',
        bowlingTeamId: fix.awayTeamId, bowlingShortName: fix.awayTeamId, bowlingColor: '#000',
        runs: 55, wickets: 3, legalBalls: 30, battersStats: {}, bowlersStats: {}
      },
      {
        battingTeamId: fix.awayTeamId, battingShortName: fix.awayTeamId, battingColor: '#000',
        bowlingTeamId: fix.homeTeamId, bowlingShortName: fix.homeTeamId, bowlingColor: '#fff',
        runs: 48, wickets: 5, legalBalls: 30, battersStats: {}, bowlersStats: {}
      }
    ]
  });
}
assert.equal(twoTeamTourney.phase, 'PLAYOFFS', '2-team series must advance to PLAYOFFS');
assert.ok(twoTeamTourney.fixtures.some((f) => f.stage === 'FINAL'), '2-team playoffs must generate Grand Final fixture');

match.stop();
auction.stop();
console.log(`ALL TESTS PASSED! (${allPlayers.length} players verified, Auction/Match/Tournament engines green)`);
process.exit(0);
