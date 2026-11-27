import React from 'react';
import { Trophy, Play, ArrowLeft, Award, Flame } from 'lucide-react';
import { socket } from '../utils/formatters.js';

export default function TournamentView({ roomState, playerId }) {
  const tournament = roomState.tournament;
  const me = roomState.players.find((p) => p.playerId === playerId);
  const isHost = Boolean(me?.isHost);
  const leaders = tournament.leaders || { orangeCap: [], purpleCap: [], mostSixes: [] };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5 pb-20">
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Trophy className="w-7 h-7 text-amber-400" />
          <div>
            <h2 className="text-xl font-black text-white">Private Room League &amp; Playoffs</h2>
            <p className="text-xs text-slate-400">
              {tournament.championTeamId
                ? `CHAMPION CROWNED: ${tournament.championTeamId}!`
                : `Stage: ${tournament.phase} • Top 4 qualify for Qualifier 1, Eliminator, Qualifier 2 & Final`}
            </p>
          </div>
        </div>
        {isHost && (
          <button
            onClick={() => socket.emit('return_squad_setup')}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Edit Playing XIs
          </button>
        )}
      </div>

      {/* Orange Cap, Purple Cap & Most Sixes */}
      <div className="grid md:grid-cols-3 gap-4">
        <div className="bg-[#131A2A] border border-orange-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-black uppercase tracking-wider text-orange-400 flex items-center gap-1.5">
            <Award className="w-4 h-4" /> Orange Cap (Most Runs)
          </div>
          {leaders.orangeCap.length === 0 ? (
            <div className="text-xs text-slate-500">Complete a match to populate standings.</div>
          ) : (
            leaders.orangeCap.map((p, idx) => (
              <div key={p.id} className="flex items-center justify-between text-xs bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800">
                <span className="text-white font-semibold truncate">{idx + 1}. {p.fullName} <span className="text-slate-500">({p.teamShort})</span></span>
                <span className="font-mono-num font-black text-orange-400">{p.runs} ({p.balls})</span>
              </div>
            ))
          )}
        </div>

        <div className="bg-[#131A2A] border border-purple-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-black uppercase tracking-wider text-purple-400 flex items-center gap-1.5">
            <Award className="w-4 h-4" /> Purple Cap (Most Wickets)
          </div>
          {leaders.purpleCap.length === 0 ? (
            <div className="text-xs text-slate-500">Complete a match to populate standings.</div>
          ) : (
            leaders.purpleCap.map((p, idx) => (
              <div key={p.id} className="flex items-center justify-between text-xs bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800">
                <span className="text-white font-semibold truncate">{idx + 1}. {p.fullName} <span className="text-slate-500">({p.teamShort})</span></span>
                <span className="font-mono-num font-black text-purple-400">{p.wickets} wkts</span>
              </div>
            ))
          )}
        </div>

        <div className="bg-[#131A2A] border border-amber-500/30 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Flame className="w-4 h-4" /> Maximum Sixes
          </div>
          {leaders.mostSixes.length === 0 ? (
            <div className="text-xs text-slate-500">Complete a match to populate standings.</div>
          ) : (
            leaders.mostSixes.map((p, idx) => (
              <div key={p.id} className="flex items-center justify-between text-xs bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800">
                <span className="text-white font-semibold truncate">{idx + 1}. {p.fullName} <span className="text-slate-500">({p.teamShort})</span></span>
                <span className="font-mono-num font-black text-amber-400">{p.sixes} sixes</span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Points Table */}
        <div className="lg:col-span-6 bg-[#131A2A] border border-slate-800 rounded-2xl p-4">
          <h3 className="text-sm font-bold text-white mb-3">Points Table &amp; Net Run Rate (NRR)</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2">#</th>
                  <th className="py-2">Team</th>
                  <th className="py-2 text-right">P</th>
                  <th className="py-2 text-right">W</th>
                  <th className="py-2 text-right">L</th>
                  <th className="py-2 text-right">NRR</th>
                  <th className="py-2 text-right">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {tournament.standings.map((s, idx) => (
                  <tr key={s.franchiseId} className={idx < 4 ? 'bg-emerald-500/5' : ''}>
                    <td className="py-2.5 font-mono-num text-slate-400">{idx + 1}</td>
                    <td className="py-2.5 font-bold text-white flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.primaryColor }} />
                      {s.shortName}
                    </td>
                    <td className="py-2.5 text-right font-mono-num text-slate-300">{s.played}</td>
                    <td className="py-2.5 text-right font-mono-num text-emerald-400">{s.won}</td>
                    <td className="py-2.5 text-right font-mono-num text-rose-400">{s.lost}</td>
                    <td className="py-2.5 text-right font-mono-num text-slate-300">{s.nrr >= 0 ? `+${s.nrr}` : s.nrr}</td>
                    <td className="py-2.5 text-right font-mono-num font-black text-amber-400">{s.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Fixtures & Playoffs */}
        <div className="lg:col-span-6 bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-white">Fixtures &amp; Playoffs</h3>
          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {tournament.fixtures.map((f) => (
              <div key={f.fixtureId} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-amber-400">
                    {f.label || `Match ${f.fixtureId}`} • {f.stage}
                  </div>
                  <div className="text-sm font-black text-white mt-0.5">
                    {f.homeTeamId} <span className="text-slate-500">vs</span> {f.awayTeamId}
                  </div>
                  {f.resultText && <div className="text-xs text-emerald-400 mt-0.5">{f.resultText}</div>}
                </div>
                {f.status === 'PENDING' && isHost && (
                  <button
                    onClick={() => socket.emit('launch_fixture', { fixtureId: f.fixtureId })}
                    className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" /> Play
                  </button>
                )}
                {f.status === 'COMPLETED' && (
                  <span className="text-[10px] px-2 py-1 rounded bg-slate-800 text-slate-300 font-bold">DONE</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
