import React from 'react';
import { Trophy, Play, ArrowLeft, Award, Flame, GitBranch } from 'lucide-react';
import { socket } from '../utils/formatters.js';

export default function TournamentView({ roomState, playerId, deviceMode = 'auto' }) {
  const tournament = roomState.tournament;
  const me = roomState.players.find((p) => p.playerId === playerId);
  const isHost = Boolean(me?.isHost);
  const leaders = tournament.leaders || { orangeCap: [], purpleCap: [], mostSixes: [] };
  const teamsMeta = tournament.teamsMeta || {};
  const isKnockout = tournament.mode === 'KNOCKOUT';

  const getTeamLabel = (fid) => {
    if (!fid) return 'TBD';
    return teamsMeta[fid]?.shortName || fid;
  };
  const getTeamColor = (fid) => teamsMeta[fid]?.primaryColor || '#64748B';

  return (
    <div className="p-3 md:p-5 space-y-5 pb-20">
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isKnockout ? <GitBranch className="w-7 h-7 text-purple-400" /> : <Trophy className="w-7 h-7 text-amber-400" />}
          <div>
            <h2 className="text-lg sm:text-xl font-black text-white">
              {isKnockout ? '1v1 Knockout Bracket Championship' : 'Private Room League & Playoffs'}
            </h2>
            <p className="text-xs text-slate-400">
              {tournament.championTeamId
                ? `CHAMPION CROWNED: ${teamsMeta[tournament.championTeamId]?.name || tournament.championTeamId}!`
                : isKnockout
                  ? 'Randomized 1v1 Single-Elimination Draw — Win to advance!'
                  : `Stage: ${tournament.phase} • Top 4 qualify for Qualifier 1, Eliminator, Qualifier 2 & Final`}
            </p>
          </div>
        </div>
        {isHost && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => socket.emit('return_squad_setup')}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Edit XIs &amp; Transfers
            </button>
          </div>
        )}
      </div>

      {/* Champion Banner */}
      {tournament.championTeamId && (
        <div className="bg-gradient-to-r from-amber-500/25 via-emerald-500/15 to-purple-500/25 border-2 border-amber-400 rounded-2xl p-5 text-center space-y-1 shadow-xl">
          <div className="text-xs font-black uppercase tracking-widest text-amber-300">🏆 TOURNAMENT WINNER 🏆</div>
          <div className="text-2xl sm:text-3xl font-black text-white">
            {teamsMeta[tournament.championTeamId]?.name || tournament.championTeamId}
          </div>
        </div>
      )}

      {/* Visual 1v1 Knockout Bracket Chart (when mode === 'KNOCKOUT') */}
      {isKnockout && tournament.bracket?.rounds && (
        <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black uppercase tracking-wider text-purple-300 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4" /> Knockout Bracket Tree Chart
            </h3>
            <span className="text-[11px] text-slate-400">Randomized 1v1 Seeding</span>
          </div>

          <div className="overflow-x-auto pb-2">
            <div className="flex gap-5 min-w-max items-stretch">
              {tournament.bracket.rounds.map((round, rIdx) => (
                <div key={rIdx} className="w-64 flex flex-col justify-around gap-3">
                  <div className="text-center text-[11px] font-black uppercase tracking-wider text-amber-400 bg-[#0B0F19] border border-slate-800 rounded-lg py-1.5">
                    {round.roundName}
                  </div>
                  <div className="flex-1 flex flex-col justify-around gap-3">
                    {round.nodes.map((node) => {
                      const f = tournament.fixtures.find((x) => x.fixtureId === node.fixtureId);
                      if (!f) return null;
                      const hWin = f.winnerTeamId && f.winnerTeamId === f.homeTeamId;
                      const aWin = f.winnerTeamId && f.winnerTeamId === f.awayTeamId;
                      return (
                        <div key={f.fixtureId} className="bg-[#0B0F19] border border-slate-700/80 rounded-xl p-3 space-y-2 shadow-lg">
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                            <span>{f.label}</span>
                            <span className={f.status === 'COMPLETED' ? 'text-emerald-400' : f.status === 'PENDING' ? 'text-amber-300' : 'text-slate-500'}>
                              {f.status}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <div className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs font-bold ${hWin ? 'bg-emerald-500/15 border-emerald-400 text-white' : 'bg-[#131A2A] border-slate-800 text-slate-200'}`}>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getTeamColor(f.homeTeamId) }} />
                                {getTeamLabel(f.homeTeamId)}
                              </span>
                              {hWin && <span className="text-[10px] text-emerald-400 font-black">WIN</span>}
                            </div>

                            <div className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between text-xs font-bold ${aWin ? 'bg-emerald-500/15 border-emerald-400 text-white' : 'bg-[#131A2A] border-slate-800 text-slate-200'}`}>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: getTeamColor(f.awayTeamId) }} />
                                {getTeamLabel(f.awayTeamId)}
                              </span>
                              {aWin && <span className="text-[10px] text-emerald-400 font-black">WIN</span>}
                            </div>
                          </div>

                          {f.scoreSummary && <div className="text-[10px] text-slate-400 font-mono-num">{f.scoreSummary}</div>}
                          {f.resultText && <div className="text-[10px] text-emerald-300 font-semibold">{f.resultText}</div>}

                          {f.status === 'PENDING' && isHost && (
                            <button
                              onClick={() => socket.emit('launch_fixture', { fixtureId: f.fixtureId })}
                              className="w-full py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" /> Play 1v1
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Final Trophy Column */}
              <div className="w-48 flex flex-col justify-center items-center gap-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-400">Winner</div>
                <div className={`w-full rounded-2xl border-2 p-4 text-center ${tournament.championTeamId ? 'bg-amber-400/20 border-amber-400' : 'bg-[#0B0F19] border-slate-800'}`}>
                  <Trophy className="w-8 h-8 text-amber-400 mx-auto mb-1.5" />
                  <div className="text-sm font-black text-white">
                    {tournament.championTeamId ? getTeamLabel(tournament.championTeamId) : 'TBD'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Orange Cap, Purple Cap & Most Sixes */}
      <div className={`grid ${deviceMode === 'mobile' ? 'grid-cols-1' : 'md:grid-cols-3'} gap-4`}>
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

      {/* Points Table + Fixtures List (Full for League; Fixtures overview for Knockout) */}
      <div className={`grid ${deviceMode === 'mobile' ? 'grid-cols-1' : 'lg:grid-cols-12'} gap-5`}>
        <div className={`${deviceMode === 'mobile' ? '' : 'lg:col-span-6'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4`}>
          <h3 className="text-sm font-bold text-white mb-3">Standings &amp; Net Run Rate (NRR)</h3>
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

        <div className={`${deviceMode === 'mobile' ? '' : 'lg:col-span-6'} bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3`}>
          <h3 className="text-sm font-bold text-white">{isKnockout ? 'All Bracket Matchups' : 'Fixtures & Playoffs'}</h3>
          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {tournament.fixtures.map((f) => (
              <div key={f.fixtureId} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-amber-400">
                    {f.label || `Match ${f.fixtureId}`} • {f.stage}
                  </div>
                  <div className="text-sm font-black text-white mt-0.5">
                    {getTeamLabel(f.homeTeamId)} <span className="text-slate-500">vs</span> {getTeamLabel(f.awayTeamId)}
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
                {f.status === 'WAITING' && (
                  <span className="text-[10px] px-2 py-1 rounded bg-slate-800 text-slate-500 font-bold">WAITING</span>
                )}
                {f.status === 'COMPLETED' && (
                  <span className="text-[10px] px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 font-bold">DONE</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
