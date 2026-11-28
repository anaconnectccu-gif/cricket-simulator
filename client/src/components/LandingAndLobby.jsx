import React, { useEffect, useState } from 'react';
import { Copy, Check, Lock, Unlock, Users, Shield, Sparkles, Database, Play, UserX, MapPin, PlusSquare, RefreshCw, Trash2 } from 'lucide-react';
import { socket, formatLakhs } from '../utils/formatters.js';

export default function LandingAndLobby({
  roomState,
  playerId,
  savedSession,
  autoReconnect = true,
  reconnecting = false,
  onToggleAutoReconnect,
  onResumeSession,
  onDiscardSession,
  onCreatedOrJoined,
  onOpenDatabase
}) {
  const [displayName, setDisplayName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [franchises, setFranchises] = useState([]);
  const [customStates, setCustomStates] = useState([]);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customStateChoice, setCustomStateChoice] = useState({ state: 'Kerala', teamName: 'Kerala Tuskers', shortName: 'KER', primaryColor: '#10B981' });

  useEffect(() => {
    fetch('/api/franchises')
      .then((r) => r.json())
      .then((data) => {
        setFranchises(data.iplFranchises || []);
        setCustomStates(data.customStatePresets || []);
      });
  }, []);

  const handleCreate = (e) => {
    e.preventDefault();
    setError('');
    socket.emit('create_room', { displayName: displayName.trim() || 'Host Manager' }, (res) => {
      if (!res?.ok) return setError(res?.error || 'Could not create room');
      onCreatedOrJoined(res);
    });
  };

  const handleJoin = (e) => {
    e.preventDefault();
    setError('');
    socket.emit('join_room', { code: joinCode, displayName: displayName.trim() || 'Manager' }, (res) => {
      if (!res?.ok) return setError(res?.error || 'Failed to join room');
      onCreatedOrJoined(res);
    });
  };

  const formatCodeInput = (val) => {
    const digits = val.replace(/[^0-9]/g, '').slice(0, 6);
    return digits.split('').join('-');
  };

  // =========================================================================
  // LANDING SCREEN (Private Rooms Only — No Public Server Browser)
  // =========================================================================
  if (!roomState) {
    return (
      <div className="min-h-screen bg-[#0B0F19] flex flex-col items-center justify-center p-4 relative overflow-hidden">
        {/* Subtle broadcast ambient glow */}
        <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[720px] h-[360px] bg-amber-500/10 blur-[140px] rounded-full" />

        <div className="w-full max-w-4xl space-y-6 relative z-10">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-400/30 text-amber-300 text-xs font-semibold tracking-wide">
              <Shield className="w-3.5 h-3.5" /> PRIVATE ROOMS ONLY • REAL-TIME MULTIPLAYER
            </div>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
              CRICKET <span className="text-amber-400">AUCTION</span> &amp; MATCH SIM
            </h1>
            <p className="text-sm text-slate-400 max-w-xl mx-auto">
              Draft your franchise squad in a live IPL-style bidding war, set your Playing XI, flip the coin, and battle ball-by-ball with broadcast commentary.
            </p>
          </div>

          {savedSession && (
            <div className="bg-emerald-500/10 border border-emerald-400/40 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
              <div className="space-y-1">
                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-300">
                  Saved Match / Room Session Available
                </div>
                <div className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                  <span>Room <span className="font-mono-num text-amber-300">{savedSession.code}</span></span>
                  <span className="text-slate-500">•</span>
                  <span>{savedSession.username || 'Player'} ({savedSession.teamId || 'Team'})</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[11px] text-emerald-300 font-bold">
                    Phase: {savedSession.phase || 'ACTIVE'}
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  Your seat, squad, purse &amp; match progress remain preserved when screen locks or browser closes.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onToggleAutoReconnect && (
                  <button
                    type="button"
                    onClick={onToggleAutoReconnect}
                    className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                      autoReconnect
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                        : 'bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Auto-Reconnect: {autoReconnect ? 'ON' : 'OFF'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onResumeSession}
                  disabled={reconnecting}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
                  {reconnecting ? 'Resuming...' : 'Resume Where I Left Off'}
                </button>
                {onDiscardSession && (
                  <button
                    type="button"
                    onClick={onDiscardSession}
                    title="Clear saved session"
                    className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 text-xs font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            {/* Create Private Room Card */}
            <form onSubmit={handleCreate} className="bg-[#131A2A] border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">Host Private Room</h2>
                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                  2–10 Players
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Generate an exclusive 6-digit <code className="text-amber-300">X-X-X-X-X-X</code> room code. No public servers or matchmaking queues.
              </p>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5 font-medium">Your Manager Name</label>
                <input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Captain Vikram"
                  maxLength={24}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm tracking-wide transition cursor-pointer shadow-lg shadow-amber-400/15"
              >
                CREATE PRIVATE ROOM
              </button>
            </form>

            {/* Join via Code Card */}
            <form onSubmit={handleJoin} className="bg-[#131A2A] border border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">Join With Code</h2>
                <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
                  Invite Only
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Enter the exact 6-digit hyphenated code shared by your friend to enter their private auction table.
              </p>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5 font-medium">Your Manager Name</label>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Coach Arjun"
                    maxLength={24}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-700 text-sm text-white focus:outline-none focus:border-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5 font-medium">6-Digit Private Code (X-X-X-X-X-X)</label>
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(formatCodeInput(e.target.value))}
                    placeholder="6-3-4-5-6-7"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B0F19] border border-slate-700 text-center text-lg font-mono-num font-bold tracking-[0.25em] text-amber-300 focus:outline-none focus:border-sky-400"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-sm tracking-wide transition cursor-pointer"
              >
                ENTER PRIVATE ROOM
              </button>
            </form>
          </div>

          {error && (
            <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 px-4 py-3 rounded-xl text-sm text-center font-medium">
              {error}
            </div>
          )}

          {/* Player Universe Explorer CTA */}
          <div className="bg-[#131A2A]/80 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Database className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <div className="text-sm font-bold text-white">Universal Cricket Player Database</div>
                <div className="text-xs text-slate-400">
                  Browse the unassigned IPL 2026/2027 register, International Full &amp; Associate stars, Indian Domestic, T20 Leagues &amp; Legends.
                </div>
              </div>
            </div>
            <button
              onClick={onOpenDatabase}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white cursor-pointer"
            >
              Browse Player Universe
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // PRIVATE ROOM LOBBY
  // =========================================================================
  const me = roomState.players.find((p) => p.playerId === playerId);
  const isHost = Boolean(me?.isHost);
  const cfg = roomState.config;

  const copyCode = () => {
    navigator.clipboard?.writeText(roomState.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleStartAuction = () => {
    setError('');
    socket.emit('start_auction', {}, (res) => {
      if (!res?.ok) setError(res?.reason || 'Cannot start auction');
    });
  };

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
      {/* Top Room Header */}
      <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-2">
            <span>Private Auction Room</span>
            {roomState.locked && (
              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px]">LOCKED</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-2xl sm:text-3xl font-black font-mono-num tracking-[0.18em] text-amber-400">
              {roomState.code}
            </span>
            <button
              onClick={copyCode}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Copy Code'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onOpenDatabase}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <Database className="w-4 h-4 text-amber-400" /> Player Universe
          </button>
          {isHost && (
            <button
              onClick={() => socket.emit('update_config', { locked: !roomState.locked })}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              {roomState.locked ? <Lock className="w-4 h-4 text-rose-400" /> : <Unlock className="w-4 h-4 text-emerald-400" />}
              {roomState.locked ? 'Unlock Room' : 'Lock Room'}
            </button>
          )}
          {!isHost && (
            <button
              onClick={() => socket.emit('toggle_ready')}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer ${
                me?.ready ? 'bg-emerald-500 text-slate-950' : 'bg-amber-400 text-slate-950'
              }`}
            >
              {me?.ready ? 'READY ✓' : 'CLICK TO READY UP'}
            </button>
          )}
          {isHost && (
            <button
              onClick={handleStartAuction}
              disabled={roomState.players.length < 2}
              title={roomState.players.length < 2 ? 'At least 2 real human players must join to start' : 'Start live auction'}
              className="px-5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-slate-950 font-black text-xs tracking-wide flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-400/20"
            >
              <Play className="w-4 h-4 fill-current" />
              {roomState.players.length < 2 ? 'NEED 2+ REAL PLAYERS' : 'START LIVE AUCTION'}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 px-4 py-2.5 rounded-xl text-xs font-semibold">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left: Franchise Selection (10 IPL + Custom State) */}
        <div className="lg:col-span-8 bg-[#131A2A] border border-slate-800 rounded-2xl p-4 md:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-white">Choose Your Franchise &amp; Home Venue</h2>
              <p className="text-xs text-slate-400">Home stadium pitch physics impact spin, pace, bounce &amp; boundary odds during matches.</p>
            </div>
            <button
              onClick={() => setShowCustomForm((v) => !v)}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <PlusSquare className="w-3.5 h-3.5" /> Custom State Team
            </button>
          </div>

          {showCustomForm && (
            <div className="p-3.5 rounded-xl bg-[#0B0F19] border border-emerald-500/30 grid sm:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Indian State</label>
                <select
                  value={customStateChoice.state}
                  onChange={(e) => {
                    const preset = customStates.find((c) => c.state === e.target.value);
                    if (preset) {
                      setCustomStateChoice({
                        state: preset.state,
                        teamName: preset.defaultName,
                        shortName: preset.shortName,
                        primaryColor: preset.primaryColor
                      });
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white"
                >
                  {customStates.map((c) => <option key={c.state} value={c.state}>{c.state}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Team Name</label>
                <input
                  value={customStateChoice.teamName}
                  onChange={(e) => setCustomStateChoice({ ...customStateChoice, teamName: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Code (3-4 chars)</label>
                <input
                  maxLength={4}
                  value={customStateChoice.shortName}
                  onChange={(e) => setCustomStateChoice({ ...customStateChoice, shortName: e.target.value.toUpperCase() })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white uppercase"
                />
              </div>
              <button
                onClick={() => {
                  socket.emit('select_franchise', { customState: customStateChoice }, (res) => {
                    if (!res?.ok) setError(res?.reason || 'Error');
                    else setShowCustomForm(false);
                  });
                }}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Use State Team
              </button>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-2.5">
            {franchises.map((f) => {
              const owner = roomState.players.find((p) => p.franchiseId === f.id);
              const isMine = me?.franchiseId === f.id;
              return (
                <button
                  key={f.id}
                  disabled={Boolean(owner && !isMine)}
                  onClick={() => socket.emit('select_franchise', { franchiseId: f.id }, (res) => {
                    if (!res?.ok) setError(res?.reason || 'Unavailable');
                  })}
                  className={`p-3 rounded-xl border text-left transition relative overflow-hidden cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                    isMine
                      ? 'bg-slate-800/90 border-amber-400 ring-1 ring-amber-400/50'
                      : 'bg-[#0B0F19]/80 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-9 h-9 rounded-lg flex items-center justify-center font-black text-xs text-slate-950 shrink-0"
                        style={{ backgroundColor: f.primaryColor }}
                      >
                        {f.shortName}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-white truncate">{f.name}</div>
                        <div className="text-[11px] text-slate-400">{f.state}</div>
                      </div>
                    </div>
                    {owner && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-200 shrink-0">
                        {isMine ? 'YOU' : owner.displayName}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 gap-2">
                    <span className="flex items-center gap-1 truncate"><MapPin className="w-3 h-3 shrink-0" /> {f.venue.split(',')[0]}</span>
                    <span className="text-amber-300/90 shrink-0">{f.pitchSummary.split(',')[0]}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Host Settings & Connected Managers */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-sky-400" /> Managers in Room ({roomState.players.length}/10)
            </h3>
            <div className="space-y-2">
              {roomState.players.map((p) => {
                const teamLabel = p.customTeam ? p.customTeam.shortName : p.franchiseId;
                return (
                  <div key={p.playerId} className="flex items-center justify-between bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${p.connected ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                        <span className="truncate">{p.displayName}</span>
                        {p.isHost && <span className="text-[10px] text-amber-400">(HOST)</span>}
                      </div>
                      <div className="text-[11px] text-slate-400">Franchise: {teamLabel}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] px-2 py-0.5 rounded font-bold ${p.ready ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                        {p.ready ? 'READY' : 'WAIT'}
                      </span>
                      {isHost && !p.isHost && (
                        <button
                          onClick={() => socket.emit('kick_player', { targetPlayerId: p.playerId })}
                          title="Kick player"
                          className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> Room Rules &amp; Auction Settings
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Match Format</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[5, 10, 20].map((ov) => (
                    <button
                      key={ov}
                      disabled={!isHost}
                      onClick={() => socket.emit('update_config', { matchOvers: ov })}
                      className={`py-1.5 rounded-lg font-bold border cursor-pointer disabled:cursor-default ${
                        cfg.matchOvers === ov
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-[#0B0F19] text-slate-300 border-slate-800'
                      }`}
                    >
                      {ov} Overs
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-400 mb-1">Starting Purse</label>
                  <select
                    disabled={!isHost}
                    value={cfg.startingPurseLakhs}
                    onChange={(e) => socket.emit('update_config', { startingPurseLakhs: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-white"
                  >
                    <option value={10000}>₹100 Cr</option>
                    <option value={12500}>₹125 Cr (IPL)</option>
                    <option value={15000}>₹150 Cr</option>
                    <option value={20000}>₹200 Cr</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Squad Cap</label>
                  <div className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-emerald-300 font-bold text-xs">
                    Strict 11 / 11 Players
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Auction Player Pool</label>
                <select
                  disabled={!isHost}
                  value={cfg.poolScope}
                  onChange={(e) => socket.emit('update_config', { poolScope: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-800 text-white"
                >
                  <option value="ipl_universe">Universal Pool (IPL + Intl + Associate + Domestic)</option>
                  <option value="ipl_register_only">2026/2027 IPL Auction Register Only</option>
                </select>
              </div>

              <label className="flex items-center justify-between bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800 cursor-pointer">
                <span className="text-slate-200 font-medium">Include Cricket Legends Pack</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={cfg.includeLegends}
                  onChange={(e) => socket.emit('update_config', { includeLegends: e.target.checked })}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800 cursor-pointer">
                <span className="text-slate-200 font-medium">IPL Impact Player Substitution Rule</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={Boolean(cfg.impactPlayerRule)}
                  onChange={(e) => socket.emit('update_config', { impactPlayerRule: e.target.checked })}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>

              <label className="flex items-center justify-between bg-[#0B0F19] px-3 py-2 rounded-xl border border-slate-800 cursor-pointer">
                <span className="text-slate-200 font-medium">2nd Innings Evening Dew Factor</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={Boolean(cfg.dewFactor)}
                  onChange={(e) => socket.emit('update_config', { dewFactor: e.target.checked })}
                  className="accent-amber-400 w-4 h-4"
                />
              </label>

              <div className="text-[11px] text-slate-400">
                Purse baseline: {formatLakhs(cfg.startingPurseLakhs)} • Strict 11/11 Cap • Transfer Desk Enabled • Max 8 Overseas
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
