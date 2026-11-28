import React, { useEffect, useRef, useState } from 'react';
import { Gavel, Pause, Play, FastForward, Zap, AlertTriangle, CheckCircle2, Ban, Database, Sparkles, Hammer, ArrowLeftRight } from 'lucide-react';
import { socket, formatLakhs } from '../utils/formatters.js';
import { sfx } from '../utils/sfx.js';
import TransferDeskModal from './TransferDeskModal.jsx';

export default function AuctionRoom({ roomState, playerId, sfxEnabled = true, onOpenDatabase, deviceMode = 'auto' }) {
  const auction = roomState.auction;
  const transfers = roomState.transfers || { listings: [], requests: [] };
  const me = roomState.players.find((p) => p.playerId === playerId);
  const myTeam = me ? auction.teams[me.franchiseId] : null;
  const isHost = Boolean(me?.isHost);
  const [bidErr, setBidErr] = useState('');
  const [inspectTeamId, setInspectTeamId] = useState(null);
  const [transferModal, setTransferModal] = useState(null); // null | { tab, targetTeam, playerId }
  const [scoutReport, setScoutReport] = useState(null);
  const [scoutLoading, setScoutLoading] = useState(false);

  const player = auction.currentPlayer;

  useEffect(() => {
    setScoutReport(null);
    setScoutLoading(false);
  }, [player?.id]);

  const requestScoutReport = () => {
    if (!myTeam || !player || scoutLoading) return;
    setScoutLoading(true);
    socket.emit('auction_scout_report', {}, (res) => {
      setScoutLoading(false);
      if (res?.ok && res.report) setScoutReport(res.report);
    });
  };
  const secLeft = (auction.timeLeftMs / 1000).toFixed(1);
  const hasPassed = myTeam && auction.passedTeams.includes(myTeam.franchiseId);
  const isLeading = myTeam && auction.highestBidderId === myTeam.franchiseId;

  const prevBidCount = useRef(0);
  const prevGavel = useRef('');

  useEffect(() => {
    if (auction.bidHistory.length > prevBidCount.current) {
      sfx.bid(sfxEnabled);
    }
    prevBidCount.current = auction.bidHistory.length;
  }, [auction.bidHistory.length, sfxEnabled]);

  useEffect(() => {
    if (auction.gavelStage !== prevGavel.current) {
      if (auction.gavelStage === 'SOLD') sfx.sold(sfxEnabled);
      else if (auction.gavelStage === 'UNSOLD') sfx.unsold(sfxEnabled);
      prevGavel.current = auction.gavelStage;
    }
  }, [auction.gavelStage, sfxEnabled]);

  // Hard 11-player cap & purse reserve check
  const maxCap = auction.maxSquadSize || 11;
  const isSquadFull = myTeam && myTeam.squad.length >= maxCap;
  let canBidReason = '';
  let maxAllowedBid = myTeam?.purseRemaining || 0;
  if (myTeam && player) {
    if (isSquadFull) canBidReason = `Your squad is full (${maxCap}/${maxCap}). Sell a player to open a slot.`;
    else if (player.isOverseas && myTeam.overseasCount >= auction.maxOverseas) canBidReason = '8/8 Overseas limit reached';
    else {
      const slotsAfter = Math.max(0, maxCap - (myTeam.squad.length + 1));
      const minReserve = slotsAfter * 30;
      maxAllowedBid = myTeam.purseRemaining - minReserve;
      if (auction.nextBidAmount > maxAllowedBid) {
        canBidReason = `Must reserve ${formatLakhs(minReserve)} for remaining ${slotsAfter} slot(s)`;
      }
    }
  }

  let fitHint = null;
  if (myTeam && player) {
    if (player.isOverseas && myTeam.overseasCount >= 7) {
      fitHint = { text: 'Caution: Last Overseas Slot', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    } else if (myTeam.wkCount === 0 && player.isWicketkeeper) {
      fitHint = { text: 'High Fit: Mandatory WK Needed', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    } else if (myTeam.bowlerOptionsCount < 5 && (player.primaryRole === 'Bowler' || player.primaryRole === 'All-Rounder')) {
      fitHint = { text: 'High Fit: Bowling Core Need', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' };
    } else if (player.ratings.overall >= 90) {
      fitHint = { text: 'Marquee Star Upgrade', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30' };
    }
  }

  const handleBid = (customAmount = null) => {
    setBidErr('');
    socket.emit('auction_bid', { customAmount }, (res) => {
      if (!res?.ok) setBidErr(res?.reason || 'Bid rejected');
    });
  };

  const gavelBadge = () => {
    if (auction.gavelStage === 'SOLD') return <span className="px-3 py-1 rounded-full bg-emerald-500 text-slate-950 font-black text-xs animate-gavel-slam">SOLD!</span>;
    if (auction.gavelStage === 'UNSOLD') return <span className="px-3 py-1 rounded-full bg-rose-500 text-white font-black text-xs animate-gavel-slam">UNSOLD</span>;
    if (auction.gavelStage === 'GOING_TWICE') return <span className="px-3 py-1 rounded-full bg-rose-500/20 border border-rose-400 text-rose-300 font-black text-xs animate-pulse">GOING TWICE...</span>;
    if (auction.gavelStage === 'GOING_ONCE') return <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400 text-amber-300 font-black text-xs animate-pulse">GOING ONCE...</span>;
    return <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-xs">BIDDING OPEN</span>;
  };

  const incomingTransferCount = myTeam
    ? transfers.listings.filter((l) => l.targetFranchiseId === myTeam.franchiseId || (l.targetFranchiseId === 'ALL' && l.sellerFranchiseId !== myTeam.franchiseId)).length
      + transfers.requests.filter((r) => (r.status === 'PENDING' && r.sellerFranchiseId === myTeam.franchiseId) || (r.status === 'COUNTERED' && r.buyerFranchiseId === myTeam.franchiseId)).length
    : 0;

  const teamsArray = Object.values(auction.teams);
  const inspectedTeam = inspectTeamId ? auction.teams[inspectTeamId] : null;
  const jump50 = auction.nextBidAmount + 50;
  const jump100 = auction.nextBidAmount + 100;
  const isStacked = deviceMode === 'mobile';

  return (
    <div className="p-3 md:p-4 space-y-4 pb-20">
      {/* Top Broadcast Bar */}
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
            <Gavel className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
              {auction.round === 'ACCELERATED' ? 'Accelerated Round' : 'Main Auction'} • {player?.auctionSet || 'Complete'}
            </div>
            <div className="text-xs text-slate-400 font-mono-num flex flex-wrap items-center gap-2">
              <span>Room {roomState.code} • Lot {auction.currentIndex + 1}/{auction.totalInQueue} • Strict Cap: {maxCap}/11</span>
              {auction.pausedForReconnect && (
                <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold">
                  Clock Paused (Waiting for Reconnect)
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setTransferModal({ tab: 'MARKET' })}
            className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-xs font-extrabold text-sky-300 flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Transfer Desk
            {incomingTransferCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">{incomingTransferCount}</span>
            )}
          </button>
          <button
            onClick={onOpenDatabase}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-amber-400" /> Pool
          </button>
          {isHost && (
            <>
              <button
                onClick={() => socket.emit('auction_host_action', { action: 'toggle_pause' })}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white flex items-center gap-1 cursor-pointer"
              >
                {auction.status === 'PAUSED' ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5 text-amber-400" />}
                {auction.status === 'PAUSED' ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={() => socket.emit('auction_host_action', { action: 'force_hammer' })}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <Hammer className="w-3.5 h-3.5" /> Hammer
              </button>
              <button
                onClick={() => socket.emit('auction_host_action', { action: 'next_set' })}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5 text-sky-400" /> Next Set
              </button>
              <button
                onClick={() => socket.emit('auction_host_action', { action: 'autofill_finish' })}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" /> Auto-Fill Squads (11/11)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Stage Grid */}
      <div className={`grid ${isStacked ? 'grid-cols-1' : 'lg:grid-cols-12'} gap-4`}>
        {/* Left/Center: Active Player Lot + Bidding Console */}
        <div className={`${isStacked ? '' : 'lg:col-span-8'} space-y-4`}>
          {player && (
            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 relative overflow-hidden">
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    auction.timeLeftMs <= 2000 ? 'bg-rose-500' : auction.timeLeftMs <= 4000 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${Math.min(100, (auction.timeLeftMs / 10000) * 100)}%` }}
                />
              </div>

              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-amber-400/15 text-amber-300 border border-amber-400/30">
                      {player.auctionSet}
                    </span>
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded ${player.isOverseas ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'}`}>
                      {player.isOverseas ? `OVERSEAS (${player.countryCode})` : 'INDIAN'}
                    </span>
                    {player.isLegend && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        CRICKET LEGEND
                      </span>
                    )}
                    {fitHint && (
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded border flex items-center gap-1 ${fitHint.cls}`}>
                        <Sparkles className="w-3 h-3" /> {fitHint.text}
                      </span>
                    )}
                  </div>
                  <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">{player.fullName}</h2>
                  <div className="text-xs sm:text-sm text-slate-300 flex flex-wrap items-center gap-2.5">
                    <span className="font-semibold text-white">{player.primaryRole}</span>
                    <span className="text-slate-600">•</span>
                    <span>{player.battingHand}-Hand Bat</span>
                    <span className="text-slate-600">•</span>
                    <span>{player.bowlingStyle}</span>
                    <span className="text-slate-600">•</span>
                    <span className="text-amber-300 font-mono-num">Base: {formatLakhs(player.basePrice)}</span>
                  </div>
                </div>

                <div className="text-right space-y-1.5">
                  <div className="flex items-center justify-end gap-2">
                    {gavelBadge()}
                  </div>
                  <div className={`text-4xl font-black font-mono-num ${auction.timeLeftMs <= 2000 ? 'text-rose-400' : 'text-white'}`}>
                    {secLeft}s
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  ['OVR', player.ratings.overall, 'text-amber-400'],
                  ['PWR', player.ratings.battingPower, 'text-emerald-400'],
                  ['CON', player.ratings.battingConsistency, 'text-sky-400'],
                  ['BWL', player.ratings.bowlingSkill, 'text-violet-400'],
                  ['ECO', player.ratings.bowlingEconomy, 'text-teal-400'],
                  ['CLT', player.ratings.clutchFielding, 'text-rose-400']
                ].map(([lbl, val, color]) => (
                  <div key={lbl} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-2 text-center">
                    <div className="text-[10px] font-bold text-slate-400">{lbl}</div>
                    <div className={`text-lg sm:text-xl font-black font-mono-num ${color}`}>{val}</div>
                  </div>
                ))}
              </div>

              {/* Current Bid & Action Console */}
              <div className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-slate-400 uppercase tracking-wider font-semibold">
                    {auction.highestBidderId ? 'Current Highest Bid' : 'Opening Base Price'}
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-3xl sm:text-4xl font-black font-mono-num text-amber-400">
                      {formatLakhs(auction.currentBid)}
                    </span>
                    {auction.highestBidderId && (
                      <span
                        className="px-3 py-1 rounded-lg text-xs font-black text-slate-950"
                        style={{ backgroundColor: auction.teams[auction.highestBidderId]?.primaryColor || '#FACC15' }}
                      >
                        {auction.highestBidderName}
                      </span>
                    )}
                  </div>
                </div>

                {myTeam && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      disabled={isLeading || Boolean(canBidReason) || auction.status === 'PAUSED'}
                      onClick={() => handleBid()}
                      className="px-5 py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-black text-sm tracking-wide transition cursor-pointer disabled:cursor-not-allowed shadow-lg shadow-amber-400/15"
                    >
                      {isSquadFull ? 'SLOT FULL (11/11)' : isLeading ? 'HOLDING BID' : `BID ${formatLakhs(auction.nextBidAmount)}`}
                    </button>
                    <button
                      disabled={isLeading || Boolean(canBidReason) || jump50 > maxAllowedBid || auction.status === 'PAUSED'}
                      onClick={() => handleBid(jump50)}
                      title="Jump bid +₹50 L"
                      className="px-3 py-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-35 border border-emerald-500/35 text-emerald-300 font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                    >
                      +50L
                    </button>
                    <button
                      disabled={isLeading || Boolean(canBidReason) || jump100 > maxAllowedBid || auction.status === 'PAUSED'}
                      onClick={() => handleBid(jump100)}
                      title="Jump bid +₹1 Cr"
                      className="px-3 py-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-35 border border-sky-500/35 text-sky-300 font-bold text-xs cursor-pointer disabled:cursor-not-allowed"
                    >
                      +1Cr
                    </button>
                    <button
                      disabled={isLeading || hasPassed || auction.status === 'PAUSED'}
                      onClick={() => socket.emit('auction_pass')}
                      className="px-4 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Ban className="w-4 h-4 text-rose-400" /> {hasPassed ? 'PASSED' : 'PASS'}
                    </button>
                    <button
                      onClick={requestScoutReport}
                      disabled={scoutLoading}
                      title="Get non-chatbot AI Scout Verdict & recommended max bid"
                      className="px-3 py-3.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 disabled:opacity-50 border border-violet-400/40 text-violet-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 text-violet-300" /> {scoutLoading ? 'Scouting...' : 'AI Scout'}
                    </button>
                  </div>
                )}
              </div>

              {scoutReport && (
                <div className="bg-violet-500/10 border border-violet-400/35 rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-black text-violet-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                      {scoutReport.poweredBy}: <span className="px-2 py-0.5 rounded bg-violet-500/25 text-white">{scoutReport.verdict}</span>
                    </span>
                    <div className="flex items-center gap-3 font-mono-num text-[11px]">
                      <span className="text-amber-300 font-bold">Max Bid: {formatLakhs(scoutReport.recommendedMaxLakhs)}</span>
                      <span className="text-emerald-300 font-bold">Venue Fit: {scoutReport.pitchFitScore}/100</span>
                    </div>
                  </div>
                  <ul className="list-disc list-inside text-slate-300 space-y-0.5 text-[11px]">
                    {(scoutReport.bullets || []).map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                </div>
              )}

              {(canBidReason || bidErr) && (
                <div className="flex items-center justify-between gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2">
                  <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {bidErr || canBidReason}</span>
                  {isSquadFull && (
                    <button
                      onClick={() => setTransferModal({ tab: 'SELL' })}
                      className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black text-[11px] shrink-0 cursor-pointer"
                    >
                      Sell Player
                    </button>
                  )}
                </div>
              )}

              {auction.bidHistory.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <span className="text-[11px] text-slate-500 font-bold uppercase shrink-0">Bids:</span>
                  {auction.bidHistory.map((b, i) => (
                    <span
                      key={i}
                      className="shrink-0 text-xs px-2.5 py-1 rounded-lg bg-[#0B0F19] border border-slate-800 flex items-center gap-1.5 font-mono-num"
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.primaryColor }} />
                      <span className="font-bold text-white">{b.shortName}</span>
                      <span className="text-amber-400">{formatLakhs(b.amount)}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {auction.upcomingPlayers?.length > 0 && (
            <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Up Next on the Block</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {auction.upcomingPlayers.map((up) => (
                  <div key={up.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-2.5 text-xs">
                    <div className="font-bold text-white truncate">{up.fullName}</div>
                    <div className="text-[10px] text-slate-400 truncate">{up.primaryRole} • {up.countryCode}</div>
                    <div className="flex justify-between mt-1 font-mono-num text-[10px]">
                      <span className="text-amber-400">{formatLakhs(up.basePrice)}</span>
                      <span className="text-emerald-400">OVR {up.overall}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">Recent Hammer Results</div>
            <div className="grid sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto">
              {auction.soldLog.length === 0 && (
                <div className="text-xs text-slate-500">No players sold yet.</div>
              )}
              {auction.soldLog.map((item, idx) => (
                <div key={idx} className="bg-[#0B0F19] border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-white truncate">{item.playerName}</div>
                    <div className="text-[11px] text-slate-400">{item.role} {item.isOverseas ? '• OS' : ''}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-black px-1.5 py-0.5 rounded text-[10px] text-slate-950" style={{ backgroundColor: item.primaryColor }}>
                      {item.shortName}
                    </span>
                    <div className="text-amber-400 font-mono-num font-bold mt-0.5">{formatLakhs(item.price)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Franchise Purse & Squad Tracker */}
        <div className={`${isStacked ? '' : 'lg:col-span-4'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3 h-fit`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Franchise Purses &amp; Squads</h3>
            <span className="text-[11px] text-slate-400">Cap: {maxCap}/11 • OS ≤ {auction.maxOverseas}</span>
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {teamsArray.map((t) => {
              const isMine = myTeam?.franchiseId === t.franchiseId;
              const isPassed = auction.passedTeams.includes(t.franchiseId);
              const tFull = t.squad.length >= maxCap;
              return (
                <button
                  key={t.franchiseId}
                  onClick={() => setInspectTeamId(inspectTeamId === t.franchiseId ? null : t.franchiseId)}
                  className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                    isMine ? 'bg-slate-800/80 border-amber-400/70' : 'bg-[#0B0F19] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-black text-slate-950 shrink-0" style={{ backgroundColor: t.primaryColor }}>
                        {t.shortName}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                          {t.ownerName}
                          {tFull && <span className="text-[9px] px-1 rounded bg-emerald-500/20 text-emerald-300 font-black">FULL 11/11</span>}
                          {!tFull && isPassed && <span className="text-[9px] px-1 rounded bg-rose-500/20 text-rose-300">OUT</span>}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2">
                          <span>Squad: {t.squad.length}/{maxCap}</span>
                          <span>OS: {t.overseasCount}/8</span>
                          <span className={t.wkCount >= 1 ? 'text-emerald-400' : 'text-amber-400'}>WK:{t.wkCount}</span>
                          <span className={t.bowlerOptionsCount >= 5 ? 'text-emerald-400' : 'text-amber-400'}>BWL:{t.bowlerOptionsCount}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black font-mono-num text-amber-400">{formatLakhs(t.purseRemaining)}</div>
                      {tFull && (
                        <span className="inline-flex items-center gap-0.5 text-[9px] text-emerald-400"><CheckCircle2 className="w-2.5 h-2.5" /> XI Ready</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {inspectedTeam && (
            <div className="bg-[#0B0F19] border border-slate-700 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-white">
                <span>{inspectedTeam.name} ({inspectedTeam.squad.length}/{maxCap})</span>
                <button onClick={() => setInspectTeamId(null)} className="text-slate-400 hover:text-white cursor-pointer">Close</button>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                {inspectedTeam.squad.length === 0 && <div className="text-slate-500 py-2">No players bought yet.</div>}
                {inspectedTeam.squad.map((p) => {
                  const isMineInspected = inspectedTeam.franchiseId === myTeam?.franchiseId;
                  return (
                    <div key={p.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-200 truncate">{p.fullName} <span className="text-slate-500">({p.primaryRole[0]})</span></span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono-num text-amber-400">{formatLakhs(p.soldPrice)}</span>
                        {myTeam && (
                          <button
                            onClick={() => setTransferModal({
                              tab: isMineInspected ? 'SELL' : 'REQUEST',
                              targetTeam: inspectedTeam.franchiseId,
                              playerId: p.id
                            })}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                              isMineInspected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {isMineInspected ? 'Sell' : 'Req'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {transferModal && (
        <TransferDeskModal
          roomState={roomState}
          playerId={playerId}
          initialTab={transferModal.tab}
          initialTargetTeam={transferModal.targetTeam}
          initialPlayerId={transferModal.playerId}
          onClose={() => setTransferModal(null)}
        />
      )}
    </div>
  );
}
