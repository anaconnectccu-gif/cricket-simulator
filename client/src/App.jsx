import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { socket } from './utils/formatters.js';
import LandingAndLobby from './components/LandingAndLobby.jsx';
import AuctionRoom from './components/AuctionRoom.jsx';
import SquadSetup from './components/SquadSetup.jsx';
import MatchArena from './components/MatchArena.jsx';
import TournamentView from './components/TournamentView.jsx';
import PlayerDatabaseModal from './components/PlayerDatabaseModal.jsx';
import RoomChatDrawer from './components/RoomChatDrawer.jsx';

const SESSION_KEY = 'cricket_sim_private_session_v1';

export default function App() {
  const [roomState, setRoomState] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [showDatabase, setShowDatabase] = useState(false);
  const [kickedMsg, setKickedMsg] = useState('');
  const [sfxEnabled, setSfxEnabled] = useState(true);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [socketConnected, setSocketConnected] = useState(socket.connected);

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

  const handleCreatedOrJoined = ({ code, playerId: pid, sessionToken, roomState: initialRoom }) => {
    setKickedMsg('');
    setPlayerId(pid);
    setRoomState(initialRoom);
    localStorage.setItem(SESSION_KEY, JSON.stringify({ code, playerId: pid, sessionToken }));
  };

  const handleLeaveRoom = () => {
    localStorage.removeItem(SESSION_KEY);
    window.location.reload();
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100">
      {/* Persistent Top Broadcast Navbar when inside a room */}
      {roomState && (
        <header className="sticky top-0 z-30 bg-[#0B0F19]/90 backdrop-blur-md border-b border-slate-800/80 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-black text-sm tracking-tight text-white">
                CRICKET <span className="text-amber-400">SIM</span>
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono-num text-amber-300">
                CODE: {roomState.code}
              </span>
              <span className="hidden sm:inline text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
                {roomState.phase}
              </span>
              {!socketConnected && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold animate-pulse">
                  Reconnecting...
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setSfxEnabled((v) => !v)}
                title="Toggle Broadcast Sound Effects"
                className={`text-xs px-2.5 py-1.5 rounded-lg border font-semibold flex items-center gap-1.5 cursor-pointer ${
                  sfxEnabled
                    ? 'bg-amber-400/15 border-amber-400/30 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{sfxEnabled ? 'SFX On' : 'SFX Off'}</span>
              </button>
              <button
                onClick={handleLeaveRoom}
                className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 border border-slate-700 text-slate-300 font-semibold cursor-pointer"
              >
                Exit Room
              </button>
            </div>
          </div>
        </header>
      )}

      {kickedMsg && (
        <div className="max-w-xl mx-auto mt-4 px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs text-center font-semibold">
          {kickedMsg}
        </div>
      )}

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
          onOpenDatabase={() => setShowDatabase(true)}
        />
      )}

      {roomState?.phase === 'SQUAD_SETUP' && (
        <SquadSetup roomState={roomState} playerId={playerId} />
      )}

      {roomState?.phase === 'MATCH' && roomState.match && (
        <MatchArena roomState={roomState} playerId={playerId} sfxEnabled={sfxEnabled} />
      )}

      {roomState?.phase === 'TOURNAMENT' && roomState.tournament && (
        <TournamentView roomState={roomState} playerId={playerId} />
      )}

      {roomState && (
        <RoomChatDrawer
          messages={roomState.chatMessages || []}
          floatingReactions={floatingReactions}
        />
      )}

      {showDatabase && <PlayerDatabaseModal onClose={() => setShowDatabase(false)} />}
    </div>
  );
}
