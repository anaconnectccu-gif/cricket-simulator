import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, FastForward, Zap, RotateCcw, Trophy, Award, Flame, ShieldAlert, ArrowLeftRight, Droplets, Home, Sparkles } from 'lucide-react';
import { socket, ballBadgeClass, speakCommentary } from '../utils/formatters.js';
import { sfx } from '../utils/sfx.js';
import Stadium2D from './Stadium2D.jsx';

const BATTING_INTENTS = ['Defensive', 'Push & Rotate', 'Balanced', 'Attack', 'Slog'];
const BATTING_ZONES = ['Balanced', 'Off Side', 'Straight', 'Leg Side'];
const PACE_DELIVERIES = ['Good Length', 'Yorker', 'Bouncer', 'Slower Ball', 'Outswinger', 'Inswinger'];
const SPIN_DELIVERIES = ['Stock Ball', 'Flighted', 'Arm Ball', 'Googly / Doosra', 'Quicker One'];
const FIELD_PRESETS = ['Attacking', 'Balanced', 'Defensive'];

function isSpinnerStyle(style = '') {
  const s = String(style).toLowerCase();
  return s.includes('spin') || s.includes('orthodox') || s.includes('legbreak') || s.includes('offbreak') || s.includes('googly') || s.includes('chinaman');
}

export default function MatchArena({ roomState, playerId, sfxEnabled = true, deviceMode = 'auto' }) {
  const match = roomState.match;
  const me = roomState.players.find((p) => p.playerId === playerId);
  const myFranchiseId = me?.franchiseId;
  const isHost = Boolean(me?.isHost);

  const [ttsEnabled, setTtsEnabled] = useState(false);
  const tabStorageKey = `cricket_sim_match_tab_${roomState.code}_${match.matchId}`;
  const [activeTab, setActiveTabState] = useState(() => sessionStorage.getItem(tabStorageKey) || 'LIVE'); // LIVE | SCORECARD | ANALYTICS
  const setActiveTab = (tab) => {
    setActiveTabState(tab);
    sessionStorage.setItem(tabStorageKey, tab);
  };
  const [bowlerErr, setBowlerErr] = useState('');
  const [batterErr, setBatterErr] = useState('');
  const [tossErr, setTossErr] = useState('');
  const [tossBusy, setTossBusy] = useState(false);
  const [showImpactModal, setShowImpactModal] = useState(false);
  const [subOutId, setSubOutId] = useState('');
  const [subInId, setSubInId] = useState('');
  const [subErr, setSubErr] = useState('');
  const [tacticAdvice, setTacticAdvice] = useState(null);
  const [tacticLoading, setTacticLoading] = useState(false);
  const lastSpokenId = useRef(null);
  const prevPhaseStatus = useRef(match?.phaseStatus);

  useEffect(() => {
    setTossBusy(false);
    setTossErr('');
    if (match?.phaseStatus === 'TOSS_FLIPPING' && prevPhaseStatus.current !== 'TOSS_FLIPPING') {
      sfx.coin(sfxEnabled);
    }
    prevPhaseStatus.current = match?.phaseStatus;
  }, [match?.phaseStatus, sfxEnabled]);

  useEffect(() => {
    setTacticAdvice(null);
    setTacticLoading(false);
  }, [match?.latestBall?.id]);

  useEffect(() => {
    if (match?.latestBall && match.latestBall.id !== lastSpokenId.current) {
      lastSpokenId.current = match.latestBall.id;
      speakCommentary(match.latestBall.text, ttsEnabled);
      if (match.latestBall.badge === 'DRS') sfx.drs(sfxEnabled);
      else if (match.latestBall.isWicket) sfx.wicket(sfxEnabled);
      else if (match.latestBall.isBoundary) sfx.boundary(sfxEnabled, match.latestBall.badge === '6');
    }
  }, [match?.latestBall?.id, ttsEnabled, sfxEnabled]);

  // =========================================================================
  // 1. INTERACTIVE 2D COIN TOSS SEQUENCE
  // =========================================================================
  if (['TOSS_CALL', 'TOSS_FLIPPING', 'TOSS_DECIDE'].includes(match.phaseStatus)) {
    const { toss, homeTeam, awayTeam } = match;
    const callerTeam = toss.callerTeamId === homeTeam.franchiseId ? homeTeam : awayTeam;
    const winnerTeam = toss.winnerTeamId === homeTeam.franchiseId ? homeTeam : awayTeam;
    const amCaller = myFranchiseId === toss.callerTeamId || (isHost && callerTeam?.isAI);
    const amWinner = myFranchiseId === toss.winnerTeamId || (isHost && winnerTeam?.isAI);

    return (
      <div className="max-w-3xl mx-auto p-4 md:p-8 pb-24">
        <div className="bg-[#131A2A] border border-slate-800 rounded-3xl p-6 md:p-8 text-center space-y-6 shadow-2xl">
          <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
            {match.isSuperOver ? 'SUPER OVER COIN TOSS' : 'PRE-MATCH OFFICIAL COIN TOSS'} • {match.venue}
          </div>

          <div className="flex items-center justify-center gap-6">
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center font-black text-lg text-slate-950" style={{ backgroundColor: homeTeam.primaryColor }}>
                {homeTeam.shortName}
              </div>
              <div className="text-xs font-bold text-white mt-2">{homeTeam.name}</div>
            </div>
            <span className="text-slate-500 font-black text-lg">VS</span>
            <div className="text-center">
              <div className="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center font-black text-lg text-slate-950" style={{ backgroundColor: awayTeam.primaryColor }}>
                {awayTeam.shortName}
              </div>
              <div className="text-xs font-bold text-white mt-2">{awayTeam.name}</div>
            </div>
          </div>

          <div className="py-3 flex justify-center">
            <div
              className={`w-28 h-28 rounded-full border-4 border-amber-300 bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 flex items-center justify-center shadow-xl shadow-amber-500/20 ${
                match.phaseStatus === 'TOSS_FLIPPING' ? 'animate-coin-flip' : ''
              }`}
            >
              <span className="text-2xl font-black text-slate-950 tracking-wider">
                {match.phaseStatus === 'TOSS_FLIPPING' ? '★' : toss.result || 'IPL'}
              </span>
            </div>
          </div>

          {match.phaseStatus === 'TOSS_CALL' && (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                <strong className="text-white">{callerTeam.shortName}</strong> Captain to call Heads or Tails!
              </p>
              {tossErr && <div className="text-xs text-rose-400 font-semibold">{tossErr}</div>}
              {amCaller ? (
                <div className="flex justify-center gap-3">
                  <button
                    disabled={tossBusy}
                    onClick={() => {
                      setTossErr('');
                      setTossBusy(true);
                      socket.emit('toss_call', { call: 'HEADS' }, (res) => {
                        setTossBusy(false);
                        if (res && !res.ok) setTossErr(res.reason || 'Could not call toss');
                      });
                    }}
                    className="px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 font-black text-sm cursor-pointer"
                  >
                    CALL HEADS
                  </button>
                  <button
                    disabled={tossBusy}
                    onClick={() => {
                      setTossErr('');
                      setTossBusy(true);
                      socket.emit('toss_call', { call: 'TAILS' }, (res) => {
                        setTossBusy(false);
                        if (res && !res.ok) setTossErr(res.reason || 'Could not call toss');
                      });
                    }}
                    className="px-6 py-3 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-black text-sm cursor-pointer"
                  >
                    CALL TAILS
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">Waiting for {callerTeam.shortName} captain to call...</p>
              )}
            </div>
          )}

          {match.phaseStatus === 'TOSS_FLIPPING' && (
            <div className="text-sm font-bold text-amber-300 animate-pulse">Coin is in the air... ({callerTeam.shortName} called {toss.call})</div>
          )}

          {match.phaseStatus === 'TOSS_DECIDE' && (
            <div className="space-y-3">
              <div className="text-base font-bold text-emerald-400">
                It&apos;s {toss.result}! {winnerTeam.name} won the toss!
              </div>
              {tossErr && <div className="text-xs text-rose-400 font-semibold">{tossErr}</div>}
              {amWinner ? (
                <div className="flex justify-center gap-3">
                  <button
                    disabled={tossBusy}
                    onClick={() => {
                      setTossErr('');
                      setTossBusy(true);
                      socket.emit('toss_decide', { decision: 'BAT' }, (res) => {
                        setTossBusy(false);
                        if (res && !res.ok) setTossErr(res.reason || 'Could not start innings');
                      });
                    }}
                    className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-sm cursor-pointer"
                  >
                    BAT FIRST
                  </button>
                  <button
                    disabled={tossBusy}
                    onClick={() => {
                      setTossErr('');
                      setTossBusy(true);
                      socket.emit('toss_decide', { decision: 'BOWL' }, (res) => {
                        setTossBusy(false);
                        if (res && !res.ok) setTossErr(res.reason || 'Could not start innings');
                      });
                    }}
                    className="px-6 py-3 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-black text-sm cursor-pointer"
                  >
                    BOWL FIRST
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400">Waiting for {winnerTeam.shortName} captain to choose Bat or Bowl...</p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. LIVE MATCH HUD & SIMULATION ARENA
  // =========================================================================
  const inn = match.innings[match.currentInningsNum - 1] || match.innings[0];
  const inn1 = match.innings[0];
  const inn2 = match.innings[1];
  const batTeam = inn.battingTeamId === match.homeTeam.franchiseId ? match.homeTeam : match.awayTeam;
  const bowlTeam = inn.bowlingTeamId === match.homeTeam.franchiseId ? match.homeTeam : match.awayTeam;
  const myMatchTeam = myFranchiseId === match.homeTeam.franchiseId ? match.homeTeam : myFranchiseId === match.awayTeam.franchiseId ? match.awayTeam : null;

  const striker = inn.battersStats[inn.strikerId];
  const nonStriker = inn.battersStats[inn.nonStrikerId];
  const currentBowler = inn.bowlersStats[inn.currentBowlerId];
  const currentPartnership = inn.partnerships?.[inn.partnerships.length - 1];

  const crr = inn.legalBalls > 0 ? ((inn.runs / inn.legalBalls) * 6).toFixed(2) : '0.00';
  const ballsLeft = match.totalOvers * 6 - inn.legalBalls;
  const runsNeeded = inn.target ? Math.max(0, inn.target - inn.runs) : null;
  const rrr = inn.target && ballsLeft > 0 ? ((runsNeeded / ballsLeft) * 6).toFixed(2) : '0.00';

  const amBatting = myFranchiseId === inn.battingTeamId;
  const amBowling = myFranchiseId === inn.bowlingTeamId;
  const latest = match.latestBall;

  const deliveryOptions = isSpinnerStyle(currentBowler?.bowlingStyle) ? SPIN_DELIVERIES : PACE_DELIVERIES;
  const isStacked = deviceMode === 'mobile';

  const canUseImpactSub =
    match.impactPlayerRule &&
    match.phaseStatus === 'LIVE' &&
    myMatchTeam &&
    !match.impactSubUsed?.[myMatchTeam.franchiseId] &&
    (myMatchTeam.impactSubs?.length || 0) > 0;

  return (
    <div className="p-3 md:p-4 space-y-4 pb-24">
      {/* Broadcast Lower-Third / Top Score Strip */}
      <div
        className={`bg-[#131A2A] border border-slate-800 rounded-2xl p-4 shadow-xl transition ${
          latest?.isBoundary ? 'animate-boundary-flash' : latest?.isWicket ? 'animate-wicket-shake' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center font-black text-sm text-slate-950 shrink-0" style={{ backgroundColor: inn.battingColor }}>
              {inn.battingShortName}
            </div>
            <div>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <span className="text-3xl sm:text-4xl font-black font-mono-num text-white">
                  {inn.runs}/{inn.wickets}
                </span>
                <span className="text-sm sm:text-base font-bold font-mono-num text-amber-400">
                  ({inn.oversText} / {match.totalOvers} ov)
                </span>
                {inn.isFreeHit && (
                  <span className="px-2 py-0.5 rounded bg-violet-500 text-white text-[10px] font-black animate-pulse">
                    FREE HIT
                  </span>
                )}
                {inn.dewActive && (
                  <span className="px-2 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-bold flex items-center gap-1">
                    <Droplets className="w-3 h-3" /> DEW
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                <span>CRR: <strong className="text-white font-mono-num">{crr}</strong></span>
                {inn.target && (
                  <>
                    <span>•</span>
                    <span>Target: <strong className="text-amber-300 font-mono-num">{inn.target}</strong></span>
                    <span>•</span>
                    <span className="text-emerald-300 font-semibold">{inn.battingShortName} need {runsNeeded} off {ballsLeft}b (RRR {rrr})</span>
                  </>
                )}
                {currentPartnership && (
                  <>
                    <span>•</span>
                    <span>P&apos;ship: <strong className="text-slate-200 font-mono-num">{currentPartnership.runs}({currentPartnership.balls})</strong></span>
                  </>
                )}
                <span>•</span>
                <span>DRS: <strong className="text-sky-300 font-mono-num">{inn.drsReviewsLeft}</strong></span>
                {match.pausedForReconnect && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                    Timer Paused (Reconnect)
                  </span>
                )}
                <span>•</span>
                <span className="truncate max-w-[180px]">{(match.venue || '').split(',')[0]}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              {inn.recentBalls.map((b, i) => (
                <span key={i} className={`w-7 h-7 rounded-lg border text-[11px] font-bold font-mono-num flex items-center justify-center ${ballBadgeClass(b)}`}>
                  {b}
                </span>
              ))}
            </div>
            {canUseImpactSub && (
              <button
                onClick={() => {
                  setSubOutId(myMatchTeam.xi[myMatchTeam.xi.length - 1]?.id || '');
                  setSubInId(myMatchTeam.impactSubs[0]?.id || '');
                  setSubErr('');
                  setShowImpactModal(true);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" /> Impact Sub
              </button>
            )}
            <button
              onClick={() => setTtsEnabled((v) => !v)}
              title="Toggle Voice Commentary (Web Speech)"
              className={`p-2 rounded-xl border cursor-pointer ${ttsEnabled ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-800 text-slate-300 border-slate-700'}`}
            >
              {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-800/80">
          <div className="flex justify-between text-[11px] font-bold mb-1">
            <span style={{ color: match.homeTeam.primaryColor }}>{match.homeTeam.shortName} {inn.winProbabilityHome}%</span>
            <span className="text-slate-500 uppercase tracking-wider">Win Probability</span>
            <span style={{ color: match.awayTeam.primaryColor }}>{100 - inn.winProbabilityHome}% {match.awayTeam.shortName}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden flex">
            <div className="h-full transition-all duration-500" style={{ width: `${inn.winProbabilityHome}%`, backgroundColor: match.homeTeam.primaryColor }} />
            <div className="h-full transition-all duration-500 flex-1" style={{ backgroundColor: match.awayTeam.primaryColor }} />
          </div>
        </div>
      </div>

      {/* DRS REVIEW BANNER */}
      {match.pendingDrs && (
        <div className="bg-amber-500/15 border-2 border-amber-400 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-6 h-6 text-amber-400 shrink-0" />
            <div>
              <div className="text-xs font-black uppercase tracking-wider text-amber-300">
                DRS REVIEW TIMER ({match.pendingDrs.secondsLeft}s)
              </div>
              <div className="text-sm font-bold text-white">
                {match.pendingDrs.batterName} given OUT ({match.pendingDrs.dismissalType})! Challenge with DRS?
              </div>
            </div>
          </div>
          {amBatting && (
            <div className="flex gap-2">
              <button
                onClick={() => socket.emit('match_drs_review')}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer"
              >
                TAKE DRS REVIEW
              </button>
              <button
                onClick={() => socket.emit('match_drs_dismiss')}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                Walk Off
              </button>
            </div>
          )}
        </div>
      )}

      {/* Post-Match Presentation Banner */}
      {match.phaseStatus === 'COMPLETED' && (
        <div className="bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-sky-500/20 border border-amber-400/40 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Trophy className="w-4 h-4" /> POST-MATCH PRESENTATION
            </div>
            <div className="text-2xl font-black text-white">{match.resultText}</div>
            {match.playerOfTheMatch && (
              <div className="text-xs text-emerald-300 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-amber-400" />
                Player of the Match: <strong>{match.playerOfTheMatch.fullName}</strong> ({match.playerOfTheMatch.teamShort})
                {match.playerOfTheMatch.batting ? ` • Bat: ${match.playerOfTheMatch.batting}` : ''}
                {match.playerOfTheMatch.bowling ? ` • Bowl: ${match.playerOfTheMatch.bowling}` : ''}
              </div>
            )}
            {match.aiReport && (
              <div className="mt-2 bg-[#0B0F19]/80 border border-violet-400/35 rounded-xl p-3 text-xs space-y-1 max-w-2xl">
                <div className="text-[10px] font-black uppercase tracking-wider text-violet-300 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> {match.aiReport.poweredBy}
                </div>
                <div className="font-bold text-white">{match.aiReport.headline}</div>
                <div className="text-slate-300"><strong>Turning Point:</strong> {match.aiReport.turningPoint}</div>
                <div className="text-slate-300"><strong>POTM Note:</strong> {match.aiReport.potmSummary}</div>
                <div className="text-slate-400"><strong>Tactical Key:</strong> {match.aiReport.tacticalKey}</div>
              </div>
            )}
          </div>
          {isHost && (
            <div className="flex flex-wrap gap-2">
              {match.winnerTeamId === 'TIE' && (
                <button
                  onClick={() => socket.emit('start_match', { homeFranchiseId: match.homeTeam.franchiseId, awayFranchiseId: match.awayTeam.franchiseId, isSuperOver: true })}
                  className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-black text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Flame className="w-4 h-4" /> PLAY SUPER OVER
                </button>
              )}
              <button
                onClick={() => socket.emit('start_match', { homeFranchiseId: match.homeTeam.franchiseId, awayFranchiseId: match.awayTeam.franchiseId })}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" /> Rematch
              </button>
              {roomState.tournament ? (
                <button
                  onClick={() => socket.emit('return_tournament')}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
                >
                  Back to Tournament
                </button>
              ) : (
                <button
                  onClick={() => socket.emit('return_squad_setup')}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs cursor-pointer"
                >
                  Squad &amp; Transfers
                </button>
              )}
              <button
                onClick={() => socket.emit('return_lobby')}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1 cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" /> New Auction
              </button>
            </div>
          )}
        </div>
      )}

      {match.phaseStatus === 'INNINGS_BREAK' && (
        <div className="bg-amber-500/15 border border-amber-400/40 rounded-2xl p-4 text-center text-sm font-bold text-amber-200 animate-pulse">
          Innings Break! Target: {inn1.runs + 1} runs. Second innings starting momentarily...
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {['LIVE', 'SCORECARD', 'ANALYTICS'].map((t) => (
          <button
            key={t}
            onClick={() => setActiveTab(t)}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer ${
              activeTab === t ? 'bg-amber-400 text-slate-950' : 'bg-[#131A2A] text-slate-300 border border-slate-800'
            }`}
          >
            {t === 'LIVE' ? 'Live 2D Stadium & Controls' : t === 'SCORECARD' ? 'Full Scorecard' : 'Wagon Wheel & Charts'}
          </button>
        ))}
      </div>

      {/* TAB 1: LIVE MATCH CENTER */}
      {activeTab === 'LIVE' && (
        <div className={`grid ${isStacked ? 'grid-cols-1' : 'lg:grid-cols-12'} gap-4`}>
          <div className={`${isStacked ? '' : 'lg:col-span-7'} space-y-4`}>
            {/* 2D Live Cricket Stadium */}
            <Stadium2D match={match} inn={inn} latest={latest} />

            {/* Active Matchup Attribute HUD */}
            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-wider text-slate-400">Active Matchup Stats</span>
                {match.phaseStatus === 'LIVE' && (
                  <span className="font-mono-num text-amber-300 font-bold">Auto-action in {match.pendingActions.autoPlaySeconds}s</span>
                )}
              </div>

              <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                {[
                  { b: striker, tag: 'STRIKER ★', active: true },
                  { b: nonStriker, tag: 'NON-STRIKER', active: false }
                ].map(({ b, tag, active }, idx) => (
                  <div key={idx} className={`p-3 rounded-xl border ${active ? 'bg-[#0B0F19] border-amber-400/50' : 'bg-[#0B0F19]/60 border-slate-800'}`}>
                    <div className="text-[10px] font-bold text-emerald-400">{tag}</div>
                    <div className="font-black text-white truncate mt-0.5">{b?.fullName || 'Selecting...'}</div>
                    <div className="text-amber-400 font-mono-num font-bold">{b ? `${b.runs} (${b.balls}) • SR ${b.sr}` : '—'}</div>
                    {b && (
                      <div className="text-[10px] text-slate-400 mt-1">
                        {b.role} ({b.battingHand}H) • PWR {b.battingPower} / CON {b.battingConsistency}
                      </div>
                    )}
                  </div>
                ))}

                <div className="p-3 rounded-xl border bg-[#0B0F19] border-sky-400/40">
                  <div className="text-[10px] font-bold text-sky-400">BOWLER</div>
                  <div className="font-black text-white truncate mt-0.5">{currentBowler?.fullName}</div>
                  <div className="text-slate-200 font-mono-num font-bold">
                    {currentBowler?.wickets}/{currentBowler?.runs} ({currentBowler?.overs}) • Ec {currentBowler?.economy}
                  </div>
                  {currentBowler && (
                    <div className="text-[10px] text-slate-400 mt-1 truncate">
                      {currentBowler.bowlingStyle} • BWL {currentBowler.bowlingSkill} / ECO {currentBowler.bowlingEconomy}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Tactical Controls */}
            {match.phaseStatus === 'LIVE' && (
              <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-4">
                {inn.needsBatterSelection ? (
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                      Wicket Fallen — Select Next Batter ({batTeam.shortName}) • {match.pendingActions.autoPlaySeconds}s
                    </div>
                    {batterErr && <div className="text-xs text-rose-400">{batterErr}</div>}
                    {amBatting ? (
                      <div className="grid sm:grid-cols-2 gap-2">
                        {batTeam.xi
                          .filter((p) => {
                            const st = inn.battersStats[p.id];
                            return st && !st.out && p.id !== inn.strikerId && p.id !== inn.nonStrikerId;
                          })
                          .map((p) => (
                            <button
                              key={p.id}
                              onClick={() => {
                                setBatterErr('');
                                socket.emit('match_select_batter', { batterId: p.id }, (res) => {
                                  if (!res?.ok) setBatterErr(res?.reason || 'Cannot select batter');
                                });
                              }}
                              className="p-2.5 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-left text-xs flex justify-between items-center cursor-pointer"
                            >
                              <div>
                                <div className="font-bold text-white">{p.fullName}</div>
                                <div className="text-[10px] text-slate-400">{p.primaryRole} • PWR {p.ratings?.battingPower} / CON {p.ratings?.battingConsistency}</div>
                              </div>
                              <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">Send In</span>
                            </button>
                          ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">Waiting for {batTeam.shortName} captain to send in the next batter...</div>
                    )}
                  </div>
                ) : inn.needsBowlerSelection ? (
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                      End of Over — Select Next Bowler ({bowlTeam.shortName}) • {match.pendingActions.autoPlaySeconds}s
                    </div>
                    {bowlerErr && <div className="text-xs text-rose-400">{bowlerErr}</div>}
                    {amBowling ? (
                      <div className="grid sm:grid-cols-2 gap-2">
                        {bowlTeam.xi
                          .filter((p) => p.id !== inn.lastOverBowlerId && inn.bowlersStats[p.id].legalBalls < match.maxBowlerOvers * 6)
                          .map((p) => {
                            const st = inn.bowlersStats[p.id];
                            return (
                              <button
                                key={p.id}
                                onClick={() => {
                                  setBowlerErr('');
                                  socket.emit('match_select_bowler', { bowlerId: p.id }, (res) => {
                                    if (!res?.ok) setBowlerErr(res?.reason || 'Cannot select bowler');
                                  });
                                }}
                                className="p-2.5 rounded-xl bg-[#0B0F19] hover:bg-slate-800 border border-slate-700 text-left text-xs flex justify-between items-center cursor-pointer"
                              >
                                <div>
                                  <div className="font-bold text-white">{p.fullName}</div>
                                  <div className="text-[10px] text-slate-400">{p.bowlingStyle} • BWL {p.ratings?.bowlingSkill}</div>
                                </div>
                                <span className="font-mono-num text-amber-300">{st.overs} ov ({st.wickets}/{st.runs})</span>
                              </button>
                            );
                          })}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">Waiting for bowling captain to pick next bowler...</div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(amBatting || amBowling) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0F19] border border-violet-500/30 rounded-xl px-3 py-2">
                        <div className="text-[11px] text-slate-300 min-w-0 flex-1">
                          {tacticAdvice ? (
                            <div className="space-y-0.5">
                              <span className="font-black text-violet-300 mr-1.5">{tacticAdvice.poweredBy}:</span>
                              {tacticAdvice.role === 'BATTING' ? (
                                <span className="text-emerald-300 font-bold">
                                  {tacticAdvice.suggestedIntent} ({tacticAdvice.suggestedZone})
                                </span>
                              ) : (
                                <span className="text-sky-300 font-bold">
                                  {tacticAdvice.suggestedDelivery} • {tacticAdvice.suggestedField}
                                </span>
                              )}
                              <span className="text-slate-400 ml-1.5">— {tacticAdvice.reason}</span>
                            </div>
                          ) : (
                            <span className="text-slate-400">Get instant AI matchup &amp; pitch read for this delivery</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {tacticAdvice && (
                            <button
                              onClick={() => {
                                if (tacticAdvice.role === 'BATTING' && amBatting) {
                                  socket.emit('match_batting_intent', { intent: tacticAdvice.suggestedIntent, zone: tacticAdvice.suggestedZone });
                                } else if (tacticAdvice.role === 'BOWLING' && amBowling) {
                                  socket.emit('match_bowling_delivery', { delivery: tacticAdvice.suggestedDelivery, fieldPreset: tacticAdvice.suggestedField });
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-black text-[11px] cursor-pointer"
                            >
                              Apply
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setTacticLoading(true);
                              socket.emit('match_tactical_advice', {}, (res) => {
                                setTacticLoading(false);
                                if (res?.ok && res.advice) setTacticAdvice(res.advice);
                              });
                            }}
                            disabled={tacticLoading}
                            className="px-2.5 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" /> {tacticLoading ? 'Analyzing...' : 'AI Tactical Read'}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className={`grid ${isStacked ? 'grid-cols-1' : 'sm:grid-cols-2'} gap-3`}>
                      {/* Batting Tactics */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold uppercase text-emerald-400">
                          <span>Batting Tactics {!amBatting ? '(Opponent)' : ''}</span>
                          {match.pendingActions.battingLocked && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px]">
                              Locked ✓
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {BATTING_INTENTS.map((intent) => (
                            <button
                              key={intent}
                              disabled={!amBatting}
                              onClick={() => socket.emit('match_batting_intent', { intent, zone: match.pendingActions.battingZone })}
                              className={`px-2 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-45 ${
                                match.pendingActions.battingIntent === intent
                                  ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                                  : 'bg-[#0B0F19] text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              {intent}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {BATTING_ZONES.map((z) => (
                            <button
                              key={z}
                              disabled={!amBatting}
                              onClick={() => socket.emit('match_batting_zone', { zone: z })}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer disabled:opacity-45 ${
                                match.pendingActions.battingZone === z
                                  ? 'bg-emerald-400/25 border-emerald-400 text-emerald-200'
                                  : 'bg-[#0B0F19] border-slate-800 text-slate-400'
                              }`}
                            >
                              Zone: {z}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Bowling Tactics */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold uppercase text-sky-400">
                          <span>Bowling &amp; Field {!amBowling ? '(Opponent)' : ''}</span>
                          {match.pendingActions.bowlingLocked && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px]">
                              Locked ✓
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {deliveryOptions.map((delivery) => (
                            <button
                              key={delivery}
                              disabled={!amBowling}
                              onClick={() => socket.emit('match_bowling_delivery', { delivery, fieldPreset: match.pendingActions.fieldPreset })}
                              className={`px-2 py-2 rounded-xl text-xs font-bold border transition cursor-pointer disabled:opacity-45 ${
                                match.pendingActions.bowlingDelivery === delivery
                                  ? 'bg-sky-400 text-slate-950 border-sky-200'
                                  : 'bg-[#0B0F19] text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              {delivery}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {FIELD_PRESETS.map((fp) => (
                            <button
                              key={fp}
                              disabled={!amBowling}
                              onClick={() => socket.emit('match_field_preset', { fieldPreset: fp })}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer disabled:opacity-45 ${
                                match.pendingActions.fieldPreset === fp
                                  ? 'bg-sky-400/25 border-sky-400 text-sky-200'
                                  : 'bg-[#0B0F19] border-slate-800 text-slate-400'
                              }`}
                            >
                              Field: {fp}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {isHost && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
                        <button
                          onClick={() => socket.emit('match_bowl_now')}
                          className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer"
                        >
                          BOWL BALL NOW
                        </button>
                        <button
                          onClick={() => socket.emit('match_sim_over')}
                          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <FastForward className="w-3.5 h-3.5 text-amber-400" /> Sim Over
                        </button>
                        <button
                          onClick={() => socket.emit('match_sim_innings')}
                          className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5 text-emerald-400" /> Sim Innings
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Over-by-Over Commentary Log */}
          <div className={`${isStacked ? '' : 'lg:col-span-5'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4 flex flex-col h-[560px]`}>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Live Ball-by-Ball Commentary</div>
            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {match.captionsLog.length === 0 && (
                <div className="text-xs text-slate-500">Match ready. Lock your tactics or bowl the first delivery!</div>
              )}
              {match.captionsLog.map((c) => (
                <div key={c.id} className="bg-[#0B0F19] border border-slate-800/80 rounded-xl p-3 flex items-start gap-3">
                  <div className="shrink-0 text-center">
                    <span className={`w-7 h-7 rounded-lg border text-[11px] font-bold font-mono-num flex items-center justify-center ${ballBadgeClass(c.badge)}`}>
                      {c.badge}
                    </span>
                    <div className="text-[10px] text-slate-500 font-mono-num mt-1">{c.overBall}</div>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {c.aiEnhanced && (
                      <span className="inline-block mr-1.5 px-1.5 py-0.2 rounded bg-violet-500/25 border border-violet-400/40 text-violet-200 text-[9px] font-black align-middle">
                        AI TV
                      </span>
                    )}
                    {c.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FULL SCORECARD & PARTNERSHIPS */}
      {activeTab === 'SCORECARD' && (
        <div className="space-y-4">
          {[inn1, inn2].filter(Boolean).map((inns) => (
            <div key={inns.inningsNum} className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap justify-between items-center border-b border-slate-800 pb-2 gap-2">
                <h3 className="text-base font-black text-white">
                  {inns.battingShortName} Innings — {inns.runs}/{inns.wickets} ({inns.oversText} ov)
                </h3>
                <span className="text-xs text-slate-400 font-mono-num">
                  Extras: {inns.extras.total} (wd {inns.extras.wd}, nb {inns.extras.nb}, b {inns.extras.b}, lb {inns.extras.lb})
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2">Batter</th>
                      <th className="py-2">Dismissal</th>
                      <th className="py-2 text-right">R</th>
                      <th className="py-2 text-right">B</th>
                      <th className="py-2 text-right">4s</th>
                      <th className="py-2 text-right">6s</th>
                      <th className="py-2 text-right">SR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {Object.values(inns.battersStats).filter((b) => b.balls > 0 || b.out || b.id === inns.strikerId || b.id === inns.nonStrikerId).map((b) => (
                      <tr key={b.id}>
                        <td className="py-2 font-bold text-white">{b.fullName}</td>
                        <td className="py-2 text-slate-400">{b.dismissalText}</td>
                        <td className="py-2 text-right font-mono-num font-bold text-amber-300">{b.runs}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{b.balls}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{b.fours}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{b.sixes}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{b.sr}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto pt-2 border-t border-slate-800">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2">Bowler</th>
                      <th className="py-2 text-right">O</th>
                      <th className="py-2 text-right">M</th>
                      <th className="py-2 text-right">R</th>
                      <th className="py-2 text-right">W</th>
                      <th className="py-2 text-right">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {Object.values(inns.bowlersStats).filter((bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0).map((bw) => (
                      <tr key={bw.id}>
                        <td className="py-2 font-bold text-white">{bw.fullName}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{bw.overs}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{bw.maidens}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{bw.runs}</td>
                        <td className="py-2 text-right font-mono-num font-bold text-rose-400">{bw.wickets}</td>
                        <td className="py-2 text-right font-mono-num text-slate-300">{bw.economy}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid md:grid-cols-2 gap-3 pt-2 border-t border-slate-800 text-xs">
                <div className="space-y-1">
                  <div className="font-bold text-slate-300">Partnerships</div>
                  {inns.partnerships.filter((pt) => pt.balls > 0).map((pt, idx) => (
                    <div key={idx} className="flex justify-between bg-[#0B0F19] px-2.5 py-1.5 rounded-lg border border-slate-800">
                      <span className="text-slate-300 truncate">{pt.batter1Name} &amp; {pt.batter2Name}</span>
                      <span className="font-mono-num text-amber-300 font-bold shrink-0">{pt.runs} ({pt.balls})</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="font-bold text-slate-300">Fall of Wickets</div>
                  {inns.fow.length === 0 ? (
                    <div className="text-slate-500">No wickets fallen yet.</div>
                  ) : (
                    inns.fow.map((f) => (
                      <div key={f.wicketNum} className="bg-[#0B0F19] px-2.5 py-1.5 rounded-lg border border-slate-800 text-slate-300">
                        <strong className="text-rose-400">{f.wicketNum}-{f.score}</strong> ({f.batterName}, {f.over} ov)
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: WAGON WHEEL, PHASE BREAKDOWN, MANHATTAN & WORM CHARTS */}
      {activeTab === 'ANALYTICS' && (
        <div className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">2D Wagon Wheel ({inn.battingShortName})</h3>
                <span className="text-[11px] text-slate-400">6s Gold • 4s Green • Runs Sky</span>
              </div>
              <div className="h-56 bg-[#0B0F19] rounded-xl border border-slate-800 flex items-center justify-center p-2">
                <svg viewBox="-110 -110 220 220" className="w-52 h-52">
                  <circle cx="0" cy="0" r="98" fill="#064E3B" fillOpacity="0.35" stroke="#10B981" strokeOpacity="0.4" strokeWidth="1.5" />
                  <circle cx="0" cy="0" r="55" fill="none" stroke="#334155" strokeDasharray="3 3" strokeWidth="1" />
                  <rect x="-5" y="-16" width="10" height="32" rx="2" fill="#C8AD7F" fillOpacity="0.7" />
                  {(inn.wagonShots || []).map((s, idx) => {
                    const rad = (s.angle * Math.PI) / 180;
                    const x2 = Math.cos(rad) * s.distance;
                    const y2 = Math.sin(rad) * s.distance;
                    const color = s.runs === 6 ? '#FACC15' : s.runs === 4 ? '#10B981' : '#38BDF8';
                    return (
                      <g key={idx}>
                        <line x1="0" y1="0" x2={x2} y2={y2} stroke={color} strokeWidth={s.runs >= 4 ? '2' : '1.1'} strokeOpacity="0.85" />
                        <circle cx={x2} cy={y2} r={s.runs >= 4 ? '2.5' : '1.5'} fill={color} />
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-white">Phase-by-Phase Scoring</h3>
              <div className="space-y-3">
                {[inn1, inn2].filter(Boolean).map((inns) => (
                  <div key={inns.inningsNum} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-3 space-y-2">
                    <div className="text-xs font-black" style={{ color: inns.battingColor }}>{inns.battingShortName} Innings</div>
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      {['Powerplay', 'Middle', 'Death'].map((ph) => {
                        const ps = inns.phaseStats?.[ph] || { runs: 0, wickets: 0 };
                        return (
                          <div key={ph} className="bg-[#131A2A] rounded-lg p-2 border border-slate-800">
                            <div className="text-[10px] text-slate-400">{ph}</div>
                            <div className="font-mono-num font-black text-white mt-0.5">{ps.runs}/{ps.wickets}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-white">Manhattan Chart (Runs per Over)</h3>
              <div className="h-52 flex items-end gap-1.5 bg-[#0B0F19] p-3 rounded-xl border border-slate-800 overflow-x-auto">
                {Array.from({ length: match.totalOvers }, (_, i) => i + 1).map((ov) => {
                  const o1 = inn1?.overSummary.find((x) => x.over === ov);
                  const o2 = inn2?.overSummary.find((x) => x.over === ov);
                  const h1 = o1 ? Math.min(100, (o1.runs / 24) * 100) : 0;
                  const h2 = o2 ? Math.min(100, (o2.runs / 24) * 100) : 0;
                  return (
                    <div key={ov} className="flex-1 min-w-[14px] h-full flex flex-col justify-end items-center gap-0.5">
                      <div className="w-full h-full flex items-end justify-center gap-0.5">
                        {o1 && <div title={`${inn1.battingShortName} Ov ${ov}: ${o1.runs}r`} className="w-2 rounded-t" style={{ height: `${Math.max(6, h1)}%`, backgroundColor: inn1.battingColor }} />}
                        {o2 && <div title={`${inn2.battingShortName} Ov ${ov}: ${o2.runs}r`} className="w-2 rounded-t" style={{ height: `${Math.max(6, h2)}%`, backgroundColor: inn2.battingColor }} />}
                      </div>
                      <span className="text-[9px] text-slate-500 font-mono-num">{ov}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-white">Worm Chart (Cumulative Score Comparison)</h3>
              <div className="h-52 bg-[#0B0F19] p-3 rounded-xl border border-slate-800">
                {(() => {
                  const maxRuns = Math.max(50, inn1?.runs || 0, inn2?.runs || 0);
                  const buildPts = (summary) => {
                    if (!summary || summary.length === 0) return '';
                    const pts = ['0,100'];
                    for (const s of summary) {
                      const x = (s.over / match.totalOvers) * 100;
                      const y = 100 - (s.cumulativeRuns / maxRuns) * 90;
                      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
                    }
                    return pts.join(' ');
                  };
                  return (
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                      <line x1="0" y1="50" x2="100" y2="50" stroke="#1E293B" strokeWidth="0.6" strokeDasharray="2 2" />
                      {inn1?.overSummary.length > 0 && <polyline fill="none" stroke={inn1.battingColor} strokeWidth="1.8" points={buildPts(inn1.overSummary)} />}
                      {inn2?.overSummary.length > 0 && <polyline fill="none" stroke={inn2.battingColor} strokeWidth="1.8" points={buildPts(inn2.overSummary)} />}
                    </svg>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Impact Player Modal */}
      {showImpactModal && myMatchTeam && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#131A2A] border border-slate-700 rounded-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-emerald-400" /> Activate Impact Player ({myMatchTeam.shortName})
            </h3>
            {subErr && <div className="text-xs text-rose-400">{subErr}</div>}
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Player Leaving XI (Sub Out)</label>
                <select value={subOutId} onChange={(e) => setSubOutId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#0B0F19] border border-slate-700 text-white">
                  {myMatchTeam.xi.map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName} ({p.primaryRole})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Impact Sub Entering (Sub In)</label>
                <select value={subInId} onChange={(e) => setSubInId(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#0B0F19] border border-slate-700 text-white">
                  {(myMatchTeam.impactSubs || []).map((p) => (
                    <option key={p.id} value={p.id}>{p.fullName} ({p.primaryRole}{p.isOverseas ? ', OS' : ''})</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowImpactModal(false)} className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold cursor-pointer">Cancel</button>
              <button
                onClick={() => {
                  socket.emit('match_impact_sub', { subOutId, subInId }, (res) => {
                    if (!res?.ok) setSubErr(res?.reason || 'Substitution failed');
                    else setShowImpactModal(false);
                  });
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                Confirm Impact Sub
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TV-STYLE LIVE CLOSED-CAPTION TICKER */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-[#090D16]/95 backdrop-blur-md border-t-2 border-amber-400/70 px-4 py-2.5 shadow-2xl">
        <div className="max-w-7xl mx-auto flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black tracking-wider shrink-0">
            LIVE CC
          </span>
          {latest ? (
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <span className={`w-6 h-6 rounded border text-[10px] font-bold font-mono-num flex items-center justify-center shrink-0 ${ballBadgeClass(latest.badge)}`}>
                {latest.badge}
              </span>
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {latest.text}
              </p>
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-slate-300">Broadcast feed live from {match.venue}...</p>
          )}
        </div>
      </div>
    </div>
  );
}
