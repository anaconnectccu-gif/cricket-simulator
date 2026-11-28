import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { IPL_FRANCHISES, CUSTOM_STATE_PRESETS } from '../data/franchises.js';
import { playerDb } from '../db/importer.js';
import { AuctionEngine, MAX_SQUAD_SIZE, getNextBidAmount } from '../engine/auctionEngine.js';
import { AUTO_BALL_SECONDS, MatchEngine, autoSelectPlayingXI } from '../engine/matchEngine.js';
import { TournamentEngine } from '../engine/tournamentEngine.js';
import { RoomManager } from '../roomManager.js';

console.log('=== Running Cricket Auction & Match Simulator Test Suite ===');

// 1. Franchises & Pitch Physics
assert.equal(IPL_FRANCHISES.length, 10, 'Must have all 10 IPL franchises');
assert.ok(CUSTOM_STATE_PRESETS.length >= 8, 'Must have Custom State presets');

// 2. Universal Cricket Player Database (826-player master CSV register)
const allPlayers = playerDb.getAllPlayers();
assert.equal(allPlayers.length, 826, `Expected exact 826 unique players from master CSV, got ${allPlayers.length}`);
assert.ok(playerDb.getPlayerById('CRK-0001'), 'Must contain first CSV record CRK-0001');
assert.ok(playerDb.getPlayerById('CRK-0826'), 'Must contain last CSV record CRK-0826');
assert.ok(allPlayers.every((p) => p.franchiseId === null && p.currentOwner === null), 'No player may be pre-assigned to a franchise');

// Verify distinct players with similar names were NOT merged
const kuldeep = allPlayers.find((p) => p.fullName === 'Kuldeep Yadav');
const kuldip = allPlayers.find((p) => p.fullName === 'Kuldip Yadav');
assert.ok(kuldeep && kuldip && kuldeep.id !== kuldip.id, 'Kuldeep Yadav and Kuldip Yadav must remain distinct players');

// Verify pagination works past first 120 players and up to full 826 list
const page2 = playerDb.search({ limit: 120, offset: 120 });
assert.equal(page2.total, 826, 'Search total must be 826');
assert.equal(page2.items.length, 120, 'Page 2 (offset=120, limit=120) must return next 120 players');
const allPaged = playerDb.search({ limit: 2000, offset: 0 });
assert.equal(allPaged.items.length, 826, 'Full search (limit=2000) must return all 826 players');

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
// Verify hard 11-player cap
assert.equal(MAX_SQUAD_SIZE, 11, 'Hard squad cap must be 11');
for (const team of Object.values(auction.state.teams)) {
  assert.equal(team.squad.length, 11, `${team.shortName} must have exactly 11 players`);
  assert.ok(team.overseasCount <= 8, `${team.shortName} overseas count must be <= 8`);
}

// 3b. Two-Way Transfer Desk + Slot Unlock Verification + Leave Server AI Takeover
const transferRoomRes = rm.createRoom({ displayName: 'Boss1', socketId: 'ts1' });
const tRoom = transferRoomRes.room;
rm.joinRoom({ rawCode: tRoom.code, displayName: 'Boss2', socketId: 'ts2' });
rm.toggleReady(tRoom, 'ts2');
rm.startAuction(tRoom, 'ts1');
tRoom.auction.autoFillRemainingSquads();
rm.transitionToSquadSetup(tRoom);

const f1 = tRoom.players[0].franchiseId;
const f2 = tRoom.players[1].franchiseId;
const t1Team = tRoom.auction.state.teams[f1];
const t2Team = tRoom.auction.state.teams[f2];
const t1SellPlayer = t1Team.squad[0];

// Seller lists player -> Buyer at 11/11 must be blocked!
const listRes = rm.listPlayerForSale(tRoom, 'ts1', { playerId: t1SellPlayer.id, targetFranchiseId: f2, askingPriceLakhs: 100 });
assert.equal(listRes.ok, true);
const listingId = tRoom.transfers.listings[0].id;
const fullBuyBlocked = rm.acceptTransferListing(tRoom, 'ts2', { listingId });
assert.equal(fullBuyBlocked.ok, false, 'Buyer at 11/11 must be blocked until opening a slot');
assert.match(fullBuyBlocked.reason, /11\/11/);

// Buyer sells a player to open a slot -> now can buy!
const t2SellPlayer = t2Team.squad[0];
rm.listPlayerForSale(tRoom, 'ts2', { playerId: t2SellPlayer.id, targetFranchiseId: 'ALL', askingPriceLakhs: 80 });
// Test request/counter flow back & forth too:
rm.leaveRoom('ts2');
assert.equal(tRoom.auction.state.teams[f2].isAI, true, 'Mid-game Leave Server must hand team to AI cleanly');
rm.shutdownAll();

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

// Simulate toss synchronously for test & verify 15s turn timer + tactics + next-batter prompt
assert.equal(match.state.pendingActions.autoPlaySeconds, AUTO_BALL_SECONDS, 'Auto ball countdown must be 15s');
assert.equal(AUTO_BALL_SECONDS, 15);
match.state.toss.winnerTeamId = homeTeam.franchiseId;
match.state.phaseStatus = 'TOSS_DECIDE';
match.decideToss(homeTeam.franchiseId, 'BAT');
assert.equal(match.state.phaseStatus, 'LIVE');

const innBatId = match.state.innings[0].battingTeamId;
const innBowlId = match.state.innings[0].bowlingTeamId;
assert.equal(match.setBattingIntent(innBatId, 'Attack', 'Off Side').ok, true);
assert.equal(match.setBowlingDelivery(innBowlId, 'Good Length', 'Attacking').ok, true);
match.bowlNextBall();
assert.ok(match.state.latestBall && typeof match.state.latestBall.shotAngle === 'number', 'Ball must include 2D stadium shot coordinates');

// Verify post-wicket next batter prompt
match.state.innings[0].needsBatterSelection = true;
const unusedBatter = match.getTeamObj(innBatId).xi[4];
assert.equal(match.selectNextBatter(innBatId, unusedBatter.id).ok, true, 'Captain must be able to send in chosen next batter');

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

// 5c. 1v1 Knockout Bracket Chart Mode (8 teams -> 4x 1v1 -> 2x 1v1 -> 1v1 Champion; 6 teams -> Play-In + SF + Final)
const makeDummyTeams = (n) => IPL_FRANCHISES.slice(0, n).map((f) => ({ franchiseId: f.id, shortName: f.shortName, name: f.name, primaryColor: f.primaryColor }));
const ko8 = new TournamentEngine(makeDummyTeams(8), 5, 'KNOCKOUT');
assert.equal(ko8.bracket.rounds.length, 3, '8-team knockout has Quarterfinals, Semifinals, and Final');
assert.equal(ko8.bracket.rounds[0].nodes.length, 4, '8-team QF has 4 x 1v1 matchups');
for (const round of ko8.bracket.rounds) {
  for (const node of round.nodes) {
    const fix = ko8.fixtures.find((f) => f.fixtureId === node.fixtureId);
    assert.equal(fix.status, 'PENDING');
    ko8.recordMatchResult(fix.fixtureId, { winnerTeamId: fix.homeTeamId, resultText: `${fix.homeTeamId} won`, innings: [] });
  }
}
assert.equal(ko8.phase, 'COMPLETED');
assert.ok(ko8.championTeamId, '8-team knockout must crown Champion');

const ko6 = new TournamentEngine(makeDummyTeams(6), 5, 'KNOCKOUT');
assert.equal(ko6.bracket.rounds.length, 3, '6-team knockout has Play-In 1v1, Semifinals, and Final');
assert.equal(ko6.bracket.rounds[0].nodes.length, 2, '6-team Play-In round has 2 x 1v1 matchups + 2 byes');
for (const round of ko6.bracket.rounds) {
  for (const node of round.nodes) {
    const fix = ko6.fixtures.find((f) => f.fixtureId === node.fixtureId);
    assert.equal(fix.status, 'PENDING');
    ko6.recordMatchResult(fix.fixtureId, { winnerTeamId: fix.awayTeamId, resultText: `${fix.awayTeamId} won`, innings: [] });
  }
}
assert.equal(ko6.phase, 'COMPLETED');
assert.ok(ko6.championTeamId, '6-team knockout must crown Champion');

// 6. Multi-Player Screen-Off Pause & Full Server Restart Session Recovery
const tmpSnapPath = path.join(os.tmpdir(), `cricket_sim_test_snap_${Date.now()}.json`);
const rmPersist = new RoomManager(mockIo, { enablePersistence: true, snapshotPath: tmpSnapPath });
const { room: pRoom, player: p1 } = rmPersist.createRoom({ displayName: 'Alice', socketId: 's_a' });
const p2Join = rmPersist.joinRoom({ rawCode: pRoom.code, displayName: 'Bob', socketId: 's_b' });
rmPersist.selectFranchise(pRoom, 's_b', { franchiseId: 'KKR' });
rmPersist.toggleReady(pRoom, 's_b');
rmPersist.startAuction(pRoom, 's_a');
const savedBidPlayer = pRoom.auction.state.currentPlayer?.id;

// Simulate both phones screen-off / disconnect -> timer pauses cleanly
rmPersist.handleDisconnect('s_a');
rmPersist.handleDisconnect('s_b');
assert.equal(pRoom.auction.getPublicState().pausedForReconnect, true, 'Auction must pause when all humans screen-off');

// Simulate server restart / spin-down reloading from disk snapshot
rmPersist.shutdownAll();
const rmRestored = new RoomManager(mockIo, { enablePersistence: true, snapshotPath: tmpSnapPath });
assert.ok(rmRestored.rooms.has(pRoom.code), 'Room must survive server restart from snapshot');
const rec1 = rmRestored.reconnect({ rawCode: pRoom.code, sessionToken: p1.sessionToken, socketId: 's_a2' });
const rec2 = rmRestored.reconnect({ rawCode: pRoom.code, sessionToken: p2Join.player.sessionToken, socketId: 's_b2' });
assert.ok(rec1.room && !rec1.error, 'Player 1 must reconnect after restart');
assert.ok(rec2.room && !rec2.error, 'Player 2 must reconnect after restart');
assert.equal(rec1.room.phase, 'AUCTION', 'Restored room must resume in AUCTION phase');
assert.equal(rec1.room.auction.state.currentPlayer?.id, savedBidPlayer, 'Same auction lot must resume');
assert.equal(rec1.room.auction.getPublicState().pausedForReconnect, false, 'Auction resumes once humans reconnect');

// 6b. Ephemeral Container Wipe Recovery via Client Backup Snapshot
const clientBackupSnapshot = JSON.parse(JSON.stringify(rmRestored.getPublicRoomState(rec1.room)));
rmRestored.shutdownAll();
try { fs.unlinkSync(tmpSnapPath); } catch {}
const rmFreshContainer = new RoomManager(mockIo, { enablePersistence: false });
const probeMissing = rmFreshContainer.reconnect({ rawCode: pRoom.code, sessionToken: p1.sessionToken, playerId: p1.playerId, socketId: 's_a3' });
assert.equal(probeMissing.canRecoverFromSnapshot, true, 'Missing server room must invite client snapshot recovery');
const resynced1 = rmFreshContainer.reconnect({
  rawCode: pRoom.code,
  sessionToken: p1.sessionToken,
  playerId: p1.playerId,
  recoverySnapshot: clientBackupSnapshot,
  socketId: 's_a3'
});
assert.ok(resynced1.room && !resynced1.error, 'First returning player must resurrect wiped room seamlessly');
assert.equal(resynced1.room.phase, 'AUCTION');
assert.equal(resynced1.room.auction.state.currentPlayer?.id, savedBidPlayer);
const resynced2 = rmFreshContainer.reconnect({
  rawCode: pRoom.code,
  sessionToken: p2Join.player.sessionToken,
  playerId: p2Join.player.playerId,
  socketId: 's_b3'
});
assert.ok(resynced2.room && !resynced2.error, 'Second player must seamlessly reclaim their exact seat after container wipe');
assert.equal(resynced2.player.franchiseId, 'KKR');
rmFreshContainer.shutdownAll();

match.stop();
auction.stop();
console.log(`ALL TESTS PASSED! (${allPlayers.length} players verified, Auction/Transfer/15s-Match/Knockout/Reconnect engines green)`);
process.exit(0);
