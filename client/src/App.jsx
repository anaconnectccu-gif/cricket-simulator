import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX, Monitor, Tablet, Smartphone, Sparkles, LogOut } from 'lucide-react';
import { socket } from './utils/formatters.js';
import LandingAndLobby from './components/LandingAndLobby.jsx';
import AuctionRoom from './components/AuctionRoom.jsx';
import SquadSetup from './components/SquadSetup.jsx';
import MatchArena from './components/MatchArena.jsx';
import TournamentView from './components/TournamentView.jsx';
import PlayerDatabaseModal from './components/PlayerDatabaseModal.jsx';
import RoomChatDrawer from './components/RoomChatDrawer.jsx';

const SESSION_KEY = 'cricket_sim_private_session_v1';
const DEVICE_KEY = 'cricket_sim_device_mode_v1';

export default function App() {
  const [roomState, setRoomState] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [showDatabase, setShowDatabase] = useState(false);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [kickedMsg, setKickedMsg] = useState('');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [socketConnected, setSocketConnected] = useState(socket.connected);
  const [deviceMode, setDeviceMode] = useState(() => localStorage.getItem(DEVICE_KEY) || 'auto'); // auto | mobile | tablet | pc

  const changeDeviceMode = (mode) => {
    setDeviceMode(mode);
    localStorage.setItem(DEVICE_KEY, mode);
  };

  useEffect(() => {
    const attemptReconnect = () => {
      setSocketConnected(true);
      const saved = localStorage.getItem(SESSION_KEY);
      if (!saved) return;
      try {
        const parsed = JSON.parse(saved);
        if (parsed?.code && parsed?.sessionToken) {
          socket.emit('reconnect_room', { code: parsed.code, sessionToken: parsed.sessionToken }, (res) => {
            if (res?.ok) {
              setPlayerId(res.playerId);
              setRoomState(res.roomState);
            } else {
              localStorage.removeItem(SESSION_KEY);
              setRoomState(null);
              setPlayerId(null);
            }
          });
        }
      } catch {
        localStorage.removeItem(SESSION_KEY);
      }
    };

    const onDisconnect = () => setSocketConnected(false);

    const onRoomState = (nextState) => {
      setRoomState(nextState);
    };

    const onKicked = ({ reason }) => {
      localStorage.removeItem(SESSION_KEY);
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

    socket.on('connect', attemptReconnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room_state', onRoomState);
    socket.on('kicked', onKicked);
    socket.on('room_reaction', onReaction);

    if (socket.connected) {
      attemptReconnect();
    }

    return () => {
      socket.off('connect', attemptReconnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room_state', onRoomState);
      socket.off('kicked', onKicked);
      socket.off('room_reaction', onReaction);
    };
  }, []);

  const handleCreatedOrJoined = ({ code, playerId: pid, sessionToken, username, teamId, roomState: initialRoom }) => {
    setKickedMsg('');
    setPlayerId(pid);
    setRoomState(initialRoom);
    localStorage.setItem(SESSION_KEY, JSON.stringify({ code, playerId: pid, sessionToken, username, teamId }));
  };

  const confirmLeaveServer = () => {
    setShowLeaveModal(false);
    localStorage.removeItem(SESSION_KEY);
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

      {kickedMsg && (
        <div className="max-w-xl mx-auto mt-4 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs text-center font-semibold">
          {kickedMsg}
        </div>
      )}

      {/* Main Content Container (+ Docked Chat in PC mode) */}
      <div className={containerWidthCls}>
        <div className={dockChatOnSide ? 'flex gap-4 items-start px-3 pt-2' : ''}>
          <div className="flex-1 min-w-0">
            {(!roomState || roomState.phase === 'LOBBY') && (
              <LandingAndLobby
                roomState={roomState}
                playerId={playerId}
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
