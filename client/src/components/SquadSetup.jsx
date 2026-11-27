import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, ShieldCheck, Trophy, Swords, Check, ArrowLeftRight, Zap, GitBranch } from 'lucide-react';
import { socket, formatLakhs } from '../utils/formatters.js';
import TransferDeskModal from './TransferDeskModal.jsx';

export default function SquadSetup({ roomState, playerId, deviceMode = 'auto' }) {
  const auction = roomState.auction;
  const transfers = roomState.transfers || { listings: [], requests: [] };
  const me = roomState.players.find((p) => p.playerId === playerId);
  const myTeam = me ? auction.teams[me.franchiseId] : null;
  const mySetup = myTeam ? roomState.squadsSetup[myTeam.franchiseId] : null;
  const isHost = Boolean(me?.isHost);

  const [xiIds, setXiIds] = useState(mySetup?.xiIds || []);
  const [captainId, setCaptainId] = useState(mySetup?.captainId || '');
  const [wkId, setWkId] = useState(mySetup?.wkId || '');
  const [err, setErr] = useState('');
  const [showTransfer, setShowTransfer] = useState(false);

  const teamList = Object.values(auction.teams);
  const [homeId, setHomeId] = useState(teamList[0]?.franchiseId || '');
  const [awayId, setAwayId] = useState(teamList[1]?.franchiseId || '');

  useEffect(() => {
    if (mySetup) {
      setXiIds(mySetup.xiIds || []);
      setCaptainId(mySetup.captainId || '');
      setWkId(mySetup.wkId || '');
    }
  }, [mySetup?.ready, myTeam?.squad.length]);

  const xiPlayers = xiIds.map((id) => myTeam?.squad.find((p) => p.id === id)).filter(Boolean);
  const benchPlayers = (myTeam?.squad || []).filter((p) => !xiIds.includes(p.id));
  const overseasInXI = xiPlayers.filter((p) => p.isOverseas).length;

  const swapIn = (benchPlayerId) => {
    if (xiIds.length < 11) {
      setXiIds([...xiIds, benchPlayerId]);
    }
  };

  const removeOut = (id) => {
    setXiIds(xiIds.filter((x) => x !== id));
  };

  const moveOrder = (idx, dir) => {
    const next = [...xiIds];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setXiIds(next);
  };

  const saveSetup = (readyFlag) => {
    setErr('');
    socket.emit('update_squad_setup', { xiIds, captainId, wkId, ready: readyFlag }, (res) => {
      if (!res?.ok) setErr(res?.reason || 'Could not save Playing XI');
    });
  };

  const pendingTransferCount = myTeam
    ? transfers.listings.filter((l) => l.targetFranchiseId === myTeam.franchiseId || (l.targetFranchiseId === 'ALL' && l.sellerFranchiseId !== myTeam.franchiseId)).length
      + transfers.requests.filter((r) => (r.status === 'PENDING' && r.sellerFranchiseId === myTeam.franchiseId) || (r.status === 'COUNTERED' && r.buyerFranchiseId === myTeam.franchiseId)).length
    : 0;

  const isStacked = deviceMode === 'mobile';

  return (
    <div className="p-3 md:p-5 space-y-5 pb-20">
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-white">Pre-Match Transfer Window &amp; Playing XI</h2>
          <p className="text-xs text-slate-400">
            All teams hold 11 players. Trade via Transfer Desk, assign Captain (C) &amp; Wicketkeeper (WK), and lock batting order.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowTransfer(true)}
            className="px-3.5 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-300 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" /> Transfer Desk
            {pendingTransferCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black">{pendingTransferCount}</span>
            )}
          </button>

          {myTeam && myTeam.squad.length < 11 && (
            <button
              onClick={() => {
                setErr('');
                socket.emit('squad_quick_fill', {}, (res) => {
                  if (!res?.ok) setErr(res?.reason || 'Could not quick-fill');
                });
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Zap className="w-4 h-4" /> Quick-Fill Missing Slot ({myTeam.squad.length}/11)
            </button>
          )}
        </div>

        {isHost && (
          <div className="flex flex-wrap items-center gap-2 bg-[#0B0F19] p-2.5 rounded-xl border border-slate-800 w-full xl:w-auto">
            <select
              value={homeId}
              onChange={(e) => setHomeId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white"
            >
              {teamList.map((t) => <option key={t.franchiseId} value={t.franchiseId}>{t.shortName} (Home)</option>)}
            </select>
            <span className="text-xs font-bold text-slate-500">VS</span>
            <select
              value={awayId}
              onChange={(e) => setAwayId(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white"
            >
              {teamList.map((t) => <option key={t.franchiseId} value={t.franchiseId}>{t.shortName} (Away)</option>)}
            </select>
            <button
              onClick={() => {
                setErr('');
                socket.emit('start_match', { homeFranchiseId: homeId, awayFranchiseId: awayId }, (res) => {
                  if (!res?.ok) setErr(res?.reason || 'Error starting match');
                });
              }}
              className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Swords className="w-4 h-4" /> Play 1v1 Match
            </button>
            <button
              onClick={() => {
                setErr('');
                socket.emit('start_tournament', { mode: 'KNOCKOUT' }, (res) => {
                  if (!res?.ok) setErr(res?.reason || 'Error starting knockout bracket');
                });
              }}
              className="px-3.5 py-2 rounded-lg bg-purple-500 hover:bg-purple-400 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <GitBranch className="w-4 h-4" /> 1v1 Knockout Bracket
            </button>
            <button
              onClick={() => {
                setErr('');
                socket.emit('start_tournament', { mode: 'LEAGUE' }, (res) => {
                  if (!res?.ok) setErr(res?.reason || 'Error starting league');
                });
              }}
              className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Trophy className="w-4 h-4" /> Full League &amp; Playoffs
            </button>
          </div>
        )}
      </div>

      {err && (
        <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold">
          {err}
        </div>
      )}

      {myTeam && (
        <div className={`grid ${isStacked ? 'grid-cols-1' : 'lg:grid-cols-12'} gap-5`}>
          <div className={`${isStacked ? '' : 'lg:col-span-7'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-white">{myTeam.name} — Playing XI ({xiPlayers.length}/11)</h3>
                <div className="text-xs text-slate-400">
                  Squad: <strong className="text-white">{myTeam.squad.length}/11</strong> • Overseas in XI:{' '}
                  <span className={overseasInXI > 4 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>{overseasInXI}/4</span> • Purse:{' '}
                  <span className="text-amber-300 font-mono-num">{formatLakhs(myTeam.purseRemaining)}</span>
                </div>
              </div>
              <button
                onClick={() => saveSetup(!mySetup?.ready)}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                  mySetup?.ready ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                }`}
              >
                {mySetup?.ready ? <><Check className="w-4 h-4" /> XI Locked</> : <><ShieldCheck className="w-4 h-4" /> Save &amp; Ready XI</>}
              </button>
            </div>

            <div className="space-y-1.5">
              {xiPlayers.map((p, idx) => (
                <div key={p.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded bg-slate-800 text-slate-300 font-mono-num text-xs font-bold flex items-center justify-center shrink-0">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                        {p.fullName}
                        {p.isOverseas && <span className="text-[9px] px-1 rounded bg-sky-500/20 text-sky-300">OS</span>}
                      </div>
                      <div className="text-[10px] text-slate-400">{p.primaryRole} • OVR {p.ratings?.overall} • {p.battingHand}H</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => setCaptainId(p.id)}
                      className={`px-2 py-1 rounded text-[10px] font-black cursor-pointer ${captainId === p.id ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400'}`}
                    >
                      C
                    </button>
                    <button
                      onClick={() => setWkId(p.id)}
                      className={`px-2 py-1 rounded text-[10px] font-black cursor-pointer ${wkId === p.id ? 'bg-emerald-400 text-slate-950' : 'bg-slate-800 text-slate-400'}`}
                    >
                      WK
                    </button>
                    <button onClick={() => moveOrder(idx, -1)} className="p-1 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button onClick={() => moveOrder(idx, 1)} className="p-1 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"><ArrowDown className="w-3.5 h-3.5" /></button>
                    <button onClick={() => removeOut(p.id)} className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold cursor-pointer">Bench</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={`${isStacked ? '' : 'lg:col-span-5'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3 h-fit`}>
            <h3 className="text-sm font-bold text-white">Benched / All Franchise Squads</h3>
            <div className="space-y-1.5 max-h-[220px] overflow-y-auto">
              {benchPlayers.length === 0 && <div className="text-xs text-slate-500">All 11 players are active in your Playing XI. Trade via Transfer Desk!</div>}
              {benchPlayers.map((p) => (
                <div key={p.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      {p.fullName} {p.isOverseas && <span className="text-[9px] px-1 rounded bg-sky-500/20 text-sky-300">OS</span>}
                    </div>
                    <div className="text-[10px] text-slate-400">{p.primaryRole} • OVR {p.ratings?.overall} • {formatLakhs(p.soldPrice)}</div>
                  </div>
                  <button
                    disabled={xiIds.length >= 11}
                    onClick={() => swapIn(p.id)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 text-sky-300 text-[11px] font-bold cursor-pointer disabled:cursor-not-allowed"
                  >
                    + Add to XI
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Room Squads Readiness</div>
              {teamList.map((t) => (
                <div key={t.franchiseId} className="bg-[#0B0F19] border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.primaryColor }} />
                    {t.shortName} ({t.ownerName})
                  </span>
                  <span className={`font-mono-num font-bold ${t.squad.length === 11 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {t.squad.length}/11 • {formatLakhs(t.purseRemaining)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showTransfer && (
        <TransferDeskModal
          roomState={roomState}
          playerId={playerId}
          onClose={() => setShowTransfer(false)}
        />
      )}
    </div>
  );
}
