import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Monitor, Tablet, Smartphone, Sparkles, LogOut, RefreshCw, WifiOff } from 'lucide-react';
import { socket } from './utils/formatters.js';
import LandingAndLobby from './components/LandingAndLobby.jsx';
import AuctionRoom from './components/AuctionRoom.jsx';
import SquadSetup from './components/SquadSetup.jsx';
import MatchArena from './components/MatchArena.jsx';
import TournamentView from './components/TournamentView.jsx';
import PlayerDatabaseModal from './components/PlayerDatabaseModal.jsx';
import RoomChatDrawer from './components/RoomChatDrawer.jsx';

const SESSION_KEY = 'cricket_sim_private_session_v1';
const BACKUP_KEY = 'cricket_sim_room_backup_v1';
const DEVICE_KEY = 'cricket_sim_device_mode_v1';
const AUTO_RECONNECT_KEY = 'cricket_sim_auto_reconnect_v1';

function readSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.code && parsed?.sessionToken ? parsed : null;
  } catch {
    return null;
  }
}

function readBackupSnapshot(expectedCode) {
  try {
    const raw = localStorage.getItem(BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.code || (expectedCode && parsed.code !== expectedCode)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const [roomState, setRoomState] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [savedSession, setSavedSession] = useState(() => readSavedSession());
  const [autoReconnect, setAutoReconnect] = useState(() => localStorage.getItem(AUTO_RECONNECT_KEY) !== 'false');
  const [reconnecting, setReconnecting] = useState(() => Boolean(readSavedSession()) && localStorage.getItem(AUTO_RECONNECT_KEY) !== 'false');
  const [reconnectNotice, setReconnectNotice] = useState('');
  const [showDatabase, setShowDatabase] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [kickedMsg, setKickedMsg] = useState('');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [socketConnected, setSocketConnected] = useState(socket.connected);
  const [deviceMode, setDeviceMode] = useState(() => localStorage.getItem(DEVICE_KEY) || 'auto'); // auto | mobile | tablet | pc

  const autoReconnectRef = useRef(autoReconnect);
  const roomStateRef = useRef(roomState);
  const reconnectInFlightRef = useRef(false);

  useEffect(() => {
    autoReconnectRef.current = autoReconnect;
  }, [autoReconnect]);

  useEffect(() => {
    roomStateRef.current = roomState;
  }, [roomState]);

  const changeDeviceMode = (mode) => {
    setDeviceMode(mode);
    localStorage.setItem(DEVICE_KEY, mode);
  };

  const toggleAutoReconnect = () => {
    setAutoReconnect((prev) => {
      const next = !prev;
      localStorage.setItem(AUTO_RECONNECT_KEY, String(next));
      autoReconnectRef.current = next;
      return next;
    });
  };

  const persistSessionMeta = useCallback((patch) => {
    const prev = readSavedSession() || {};
    const next = { ...prev, ...patch, updatedAt: Date.now() };
    if (!next.code || !next.sessionToken) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSavedSession(next);
  }, []);

  const clearSavedSession = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(BACKUP_KEY);
    setSavedSession(null);
    setReconnectNotice('');
    setReconnecting(false);
  }, []);

  // Keep savedSession & compact room backup synchronized whenever live roomState updates
  useEffect(() => {
    if (!roomState || !playerId) return;
    const me = roomState.players?.find((p) => p.playerId === playerId);
    persistSessionMeta({
      code: roomState.code,
      playerId,
      username: me?.displayName,
      teamId: me?.franchiseId,
      phase: roomState.phase
    });
    try {
      const compactBackup = {
        code: roomState.code,
        phase: roomState.phase,
        locked: roomState.locked,
        config: roomState.config,
        players: roomState.players,
        transfers: roomState.transfers,
        squadsSetup: roomState.squadsSetup,
        activeFixtureId: roomState.activeFixtureId,
        chatMessages: (roomState.chatMessages || []).slice(-60),
        auction: roomState.auction,
        match: roomState.match,
        tournament: roomState.tournament
      };
      localStorage.setItem(BACKUP_KEY, JSON.stringify(compactBackup));
    } catch {
      // Ignore quota errors on unusually restricted storage modes
    }
  }, [roomState, playerId, persistSessionMeta]);

  const performReconnect = useCallback(({ manual = false, withRecovery = false } = {}) => {
    const saved = readSavedSession();
    if (!saved) {
      setReconnecting(false);
      return;
    }
    if (!manual && !autoReconnectRef.current && !roomStateRef.current) {
      setReconnecting(false);
      return;
    }
    if (reconnectInFlightRef.current && !withRecovery) return;

    reconnectInFlightRef.current = true;
    setReconnecting(true);

    if (!socket.connected) {
      socket.connect();
      reconnectInFlightRef.current = false;
      setReconnectNotice('Connecting to game server...');
      return;
    }

    const recoverySnapshot = withRecovery ? readBackupSnapshot(saved.code) : null;
    socket.timeout(7000).emit(
      'reconnect_room',
      {
        code: saved.code,
        sessionToken: saved.sessionToken,
        playerId: saved.playerId,
        recoverySnapshot
      },
      (err, res) => {
        reconnectInFlightRef.current = false;
        if (err) {
          // Transient timeout (e.g. cold Render server wake-up or waking phone): NEVER wipe session!
          setReconnectNotice(`Server waking up / network busy for room ${saved.code}. Retrying...`);
          return;
        }
        if (res?.ok) {
          setKickedMsg('');
          setReconnectNotice('');
          setReconnecting(false);
          setPlayerId(res.playerId);
          setRoomState(res.roomState);
          persistSessionMeta({
            code: res.code,
            playerId: res.playerId,
            sessionToken: res.sessionToken,
            username: res.username,
            teamId: res.teamId,
            phase: res.roomState?.phase
          });
        } else if (res?.canRecoverFromSnapshot && !withRecovery) {
          const hasBackup = Boolean(readBackupSnapshot(saved.code));
          if (hasBackup) {
            performReconnect({ manual: true, withRecovery: true });
          } else {
            clearSavedSession();
            setRoomState(null);
            setPlayerId(null);
            setKickedMsg('Previous room expired on server.');
          }
        } else if (res?.permanent) {
          clearSavedSession();
          setRoomState(null);
          setPlayerId(null);
          setKickedMsg(res.error || 'Your previous room session has ended.');
        } else {
          setReconnecting(false);
          setReconnectNotice(res?.error || 'Could not sync room yet — tap Reconnect to retry.');
        }
      }
    );
  }, [clearSavedSession, persistSessionMeta]);

  useEffect(() => {
    const onConnect = () => {
      setSocketConnected(true);
      const hasSession = Boolean(readSavedSession());
      if (hasSession && (autoReconnectRef.current || roomStateRef.current)) {
        performReconnect({ manual: Boolean(roomStateRef.current) });
      }
    };

    const onDisconnect = () => {
      setSocketConnected(false);
      reconnectInFlightRef.current = false;
      if (readSavedSession() && (autoReconnectRef.current || roomStateRef.current)) {
        setReconnectNotice('Connection paused (screen off / network switch) — auto-reconnecting...');
      }
    };

    const onRoomState = (nextState) => {
      setRoomState(nextState);
      setReconnecting(false);
      setReconnectNotice('');
    };

    const onKicked = ({ reason }) => {
      clearSavedSession();
      setRoomState(null);
      setPlayerId(null);
      setKickedMsg(reason || 'You were removed from the room.');
    };

    const onReaction = (reaction) => {
      setFloatingReactions((prev) => [...prev.slice(-4), reaction]);
      setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      }, 2800);
    };

    // Recover seamlessly after 15s-30s mobile screen timeout, tab switch, or app resume
    const handleWakeResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const saved = readSavedSession();
      if (!saved) return;
      if (!autoReconnectRef.current && !roomStateRef.current) return;

      if (!socket.connected) {
        setSocketConnected(false);
        socket.connect();
        performReconnect({ manual: Boolean(roomStateRef.current) });
        return;
      }

      // Probe for a half-open dead socket left over from mobile screen sleep
      socket.timeout(1800).emit('client_ping', {}, (err, ack) => {
        if (err || !ack?.ok) {
          setSocketConnected(false);
          socket.disconnect();
          socket.connect();
        } else {
          setSocketConnected(true);
          performReconnect({ manual: true });
        }
      });
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room_state', onRoomState);
    socket.on('kicked', onKicked);
    socket.on('room_reaction', onReaction);

    document.addEventListener('visibilitychange', handleWakeResume);
    window.addEventListener('pageshow', handleWakeResume);
    window.addEventListener('focus', handleWakeResume);
    window.addEventListener('online', handleWakeResume);

    if (socket.connected && readSavedSession() && autoReconnectRef.current) {
      performReconnect({ manual: false });
    }

    // Gentle retry loop while awaiting cold-start server wake or flaky cellular restore
    const retryTimer = setInterval(() => {
      const saved = readSavedSession();
      if (!saved || !autoReconnectRef.current) return;
      if (!roomStateRef.current || !socket.connected) {
        performReconnect({ manual: false });
      }
    }, 3500);

    return () => {
      clearInterval(retryTimer);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room_state', onRoomState);
      socket.off('kicked', onKicked);
      socket.off('room_reaction', onReaction);
      document.removeEventListener('visibilitychange', handleWakeResume);
      window.removeEventListener('pageshow', handleWakeResume);
      window.removeEventListener('focus', handleWakeResume);
      window.removeEventListener('online', handleWakeResume);
    };
  }, [clearSavedSession, performReconnect]);

  const handleCreatedOrJoined = ({ code, playerId: pid, sessionToken, username, teamId, roomState: initialRoom }) => {
    setKickedMsg('');
    setReconnectNotice('');
    setReconnecting(false);
    setPlayerId(pid);
    setRoomState(initialRoom);
    persistSessionMeta({ code, playerId: pid, sessionToken, username, teamId, phase: initialRoom?.phase });
  };

  const confirmLeaveServer = () => {
    setShowLeaveModal(false);
    clearSavedSession();
    socket.emit('leave_room', {}, () => {
      setRoomState(null);
      setPlayerId(null);
    });
  };

  // Manual Device Mode layout classes
  const containerWidthCls =
    deviceMode === 'mobile'
      ? 'max-w-[430px] mx-auto border-x border-slate-800/70 min-h-screen shadow-2xl'
      : deviceMode === 'tablet'
        ? 'max-w-[900px] mx-auto'
        : deviceMode === 'pc'
          ? 'max-w-[1480px] mx-auto'
          : 'max-w-7xl mx-auto';

  const dockChatOnSide = Boolean(roomState) && deviceMode === 'pc';

  return (
    <div data-device-mode={deviceMode} className="min-h-screen bg-[#0B0F19] text-slate-100">
      {/* Persistent Top Broadcast & Device Navbar */}
      <header className="sticky top-0 z-40 bg-[#0B0F19]/95 backdrop-blur-md border-b border-slate-800/80 px-3 sm:px-4 py-2">
        <div className="max-w-[1480px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="font-black text-sm tracking-tight text-white">
              CRICKET <span className="text-amber-400">SIM</span>
            </span>
            {roomState && (
              <>
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono-num text-amber-300">
                  CODE: {roomState.code}
                </span>
                <span className="hidden sm:inline text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                  {roomState.phase}
                </span>
              </>
            )}
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-bold border ${
                socketConnected
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300 animate-pulse'
              }`}
            >
              {socketConnected ? '● Live' : 'Reconnecting...'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Auto-Reconnect Option Toggle + Manual Reconnect */}
            <button
              onClick={toggleAutoReconnect}
              title="Automatically resume room after screen timeout, refresh, or leaving browser"
              className={`text-[10px] px-2 py-1 rounded-lg border font-bold flex items-center gap-1 cursor-pointer transition ${
                autoReconnect
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              <RefreshCw className={`w-3 h-3 ${reconnecting ? 'animate-spin' : ''}`} />
              <span>Auto-Reconnect: {autoReconnect ? 'ON' : 'OFF'}</span>
            </button>

            {(!socketConnected || (savedSession && !roomState)) && (
              <button
                onClick={() => performReconnect({ manual: true })}
                title="Reconnect immediately to your room"
                className="text-[10px] px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Reconnect Now
              </button>
            )}

            {/* Manual Device Mode Switcher */}
            <div className="flex items-center bg-[#131A2A] border border-slate-800 rounded-lg p-0.5 text-[10px] font-bold">
              {[
                { id: 'auto', label: 'Auto', Icon: Sparkles },
                { id: 'mobile', label: 'Mobile', Icon: Smartphone },
                { id: 'tablet', label: 'Tablet', Icon: Tablet },
                { id: 'pc', label: 'PC', Icon: Monitor }
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => changeDeviceMode(id)}
                  title={`Switch to ${label} layout`}
                  className={`px-2 py-1 rounded-md flex items-center gap-1 cursor-pointer transition ${
                    deviceMode === id ? 'bg-amber-400 text-slate-950 font-black' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden md:inline">{label}</span>
                </button>
              ))}
            </div>

            <button
              onClick={() => setSfxEnabled((v) => !v)}
              title="Toggle Broadcast Sound Effects"
              className={`text-xs px-2.5 py-1.5 rounded-lg border font-semibold flex items-center gap-1 cursor-pointer ${
                sfxEnabled
                  ? 'bg-amber-400/15 border-amber-400/30 text-amber-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{sfxEnabled ? 'SFX' : 'Muted'}</span>
            </button>

            {roomState && (
              <button
                onClick={() => setShowLeaveModal(true)}
                className="text-xs px-2.5 sm:px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 font-bold flex items-center gap-1 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Leave Server</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {(reconnectNotice || (reconnecting && savedSession && !roomState)) && (
        <div className="max-w-2xl mx-auto mt-3 px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2 font-semibold">
          <div className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0 text-amber-300" />
            <span>
              {reconnectNotice || `Resuming Room ${savedSession?.code} (${savedSession?.phase || 'SESSION'}) where you left off...`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => performReconnect({ manual: true })}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black cursor-pointer"
            >
              Reconnect Now
            </button>
            {!roomState && (
              <button
                onClick={clearSavedSession}
                className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 font-bold cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {kickedMsg && (
        <div className="max-w-xl mx-auto mt-4 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs text-center font-semibold">
          {kickedMsg}
        </div>
      )}

      {/* Main Content Container (+ Docked Chat in PC mode) */}
      <div className={containerWidthCls}>
        <div className={dockChatOnSide ? 'flex gap-4 items-start px-3 pt-2' : ''}>
          <div className="flex-1 min-w-0">
            {!roomState && savedSession && (autoReconnect || reconnecting) ? (
              <div className="min-h-[70vh] flex items-center justify-center p-4">
                <div className="bg-[#131A2A] border border-amber-400/35 rounded-3xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl">
                  <div className="w-12 h-12 rounded-2xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center mx-auto text-amber-300">
                    <RefreshCw className="w-6 h-6 animate-spin" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-black uppercase tracking-widest text-amber-400">
                      Restoring Your Exact Position
                    </div>
                    <h2 className="text-xl font-black text-white">
                      Room <span className="font-mono-num text-amber-300">{savedSession.code}</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      {savedSession.username || 'Player'} ({savedSession.teamId || 'Team'}) • Phase:{' '}
                      <strong className="text-emerald-300">{savedSession.phase || 'LIVE'}</strong>
                    </p>
                  </div>
                  <p className="text-xs text-slate-300">
                    {reconnectNotice || 'Reconnecting automatically to pick up right where every player left off...'}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button
                      onClick={() => performReconnect({ manual: true })}
                      className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                    >
                      Retry Now
                    </button>
                    <button
                      onClick={toggleAutoReconnect}
                      className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Switch to Manual
                    </button>
                    <button
                      onClick={clearSavedSession}
                      className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-300 text-xs font-bold cursor-pointer"
                    >
                      Discard Session
                    </button>
                  </div>
                </div>
              </div>
            ) : (!roomState || roomState.phase === 'LOBBY') && (
              <LandingAndLobby
                roomState={roomState}
                playerId={playerId}
                savedSession={savedSession}
                autoReconnect={autoReconnect}
                reconnecting={reconnecting}
                onToggleAutoReconnect={toggleAutoReconnect}
                onResumeSession={() => performReconnect({ manual: true })}
                onDiscardSession={clearSavedSession}
                onCreatedOrJoined={handleCreatedOrJoined}
                onOpenDatabase={() => setShowDatabase(true)}
              />
            )}

            {roomState?.phase === 'AUCTION' && roomState.auction && (
              <AuctionRoom
                roomState={roomState}
                playerId={playerId}
                sfxEnabled={sfxEnabled}
                deviceMode={deviceMode}
                onOpenDatabase={() => setShowDatabase(true)}
              />
            )}

            {roomState?.phase === 'SQUAD_SETUP' && (
              <SquadSetup roomState={roomState} playerId={playerId} deviceMode={deviceMode} />
            )}

            {roomState?.phase === 'MATCH' && roomState.match && (
              <MatchArena roomState={roomState} playerId={playerId} sfxEnabled={sfxEnabled} deviceMode={deviceMode} />
            )}

            {roomState?.phase === 'TOURNAMENT' && roomState.tournament && (
              <TournamentView roomState={roomState} playerId={playerId} deviceMode={deviceMode} />
            )}
          </div>

          {dockChatOnSide && (
            <RoomChatDrawer
              messages={roomState.chatMessages || []}
              floatingReactions={floatingReactions}
              docked={true}
            />
          )}
        </div>
      </div>

      {roomState && !dockChatOnSide && (
        <RoomChatDrawer
          messages={roomState.chatMessages || []}
          floatingReactions={floatingReactions}
          docked={false}
        />
      )}

      {/* Leave Server Confirmation Modal */}
      {showLeaveModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131A2A] border border-slate-700 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-black text-white flex items-center gap-2">
              <LogOut className="w-5 h-5 text-rose-400" /> Leave Private Server?
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Leaving will clear your saved session and exit room <strong className="text-amber-300 font-mono-num">{roomState?.code}</strong>.
              {roomState?.phase !== 'LOBBY' ? ' An AI Manager will take over your franchise so other players can continue playing.' : ''}
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowLeaveModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Stay in Room
              </button>
              <button
                onClick={confirmLeaveServer}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
              >
                Confirm Leave Server
              </button>
            </div>
          </div>
        </div>
      )}

      {showDatabase && <PlayerDatabaseModal onClose={() => setShowDatabase(false)} />}
    </div>
  );
}
