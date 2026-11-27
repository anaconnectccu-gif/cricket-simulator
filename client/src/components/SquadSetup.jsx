import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, ShieldCheck, Trophy, Swords, Check } from 'lucide-react';
import { socket, formatLakhs } from '../utils/formatters.js';

export default function SquadSetup({ roomState, playerId }) {
  const auction = roomState.auction;
  const me = roomState.players.find((p) => p.playerId === playerId);
  const myTeam = me ? auction.teams[me.franchiseId] : null;
  const mySetup = myTeam ? roomState.squadsSetup[myTeam.franchiseId] : null;
  const isHost = Boolean(me?.isHost);

  const [xiIds, setXiIds] = useState(mySetup?.xiIds || []);
  const [captainId, setCaptainId] = useState(mySetup?.captainId || '');
  const [wkId, setWkId] = useState(mySetup?.wkId || '');
  const [err, setErr] = useState('');

  const teamList = Object.values(auction.teams);
  const [homeId, setHomeId] = useState(teamList[0]?.franchiseId || '');
  const [awayId, setAwayId] = useState(teamList[1]?.franchiseId || '');

  useEffect(() => {
    if (mySetup) {
      setXiIds(mySetup.xiIds || []);
      setCaptainId(mySetup.captainId || '');
      setWkId(mySetup.wkId || '');
    }
  }, [mySetup?.ready]);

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

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-white">Pre-Match Playing XI &amp; Batting Order</h2>
          <p className="text-xs text-slate-400">
            Select 11 players from your auctioned squad (max 4 overseas), assign Captain (C) &amp; Wicketkeeper (WK), and lock your batting order.
          </p>
        </div>

        {isHost && (
          <div className="flex flex-wrap items-center gap-2.5 bg-[#0B0F19] p-2.5 rounded-xl border border-slate-800">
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
              className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Swords className="w-4 h-4" /> Play Match
            </button>
            <button
              onClick={() => {
                socket.emit('start_tournament', {}, (res) => {
                  if (!res?.ok) setErr(res?.reason || 'Error starting league');
                });
              }}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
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
        <div className="grid lg:grid-cols-12 gap-5">
          {/* Selected Playing XI */}
          <div className="lg:col-span-7 bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-white">{myTeam.name} — Playing XI ({xiPlayers.length}/11)</h3>
                <div className="text-xs text-slate-400">
                  Overseas in XI: <span className={overseasInXI > 4 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>{overseasInXI}/4</span>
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
                      <div className="text-[10px] text-slate-400">{p.primaryRole} • OVR {p.ratings.overall}</div>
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

          {/* Bench Squad */}
          <div className="lg:col-span-5 bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
            <h3 className="text-sm font-bold text-white">Bought Squad Bench ({benchPlayers.length})</h3>
            <div className="space-y-1.5 max-h-[480px] overflow-y-auto">
              {benchPlayers.length === 0 && <div className="text-xs text-slate-500">All squad players are in your XI.</div>}
              {benchPlayers.map((p) => (
                <div key={p.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">
                      {p.fullName} {p.isOverseas && <span className="text-[9px] px-1 rounded bg-sky-500/20 text-sky-300">OS</span>}
                    </div>
                    <div className="text-[10px] text-slate-400">{p.primaryRole} • OVR {p.ratings.overall} • {formatLakhs(p.soldPrice)}</div>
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
          </div>
        </div>
      )}
    </div>
  );
}
