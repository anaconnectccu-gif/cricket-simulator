import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { socket } from '../utils/formatters.js';

const REACTIONS = ['🔥', '🔨', '🏏', '💀', '👏'];

function formatTime(ts) {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function RoomChatDrawer({ messages = [], floatingReactions = [], docked = false }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [unread, setUnread] = useState(0);
  const prevCount = useRef(messages.length);
  const bottomRef = useRef(null);

  useEffect(() => {
    if (messages.length > prevCount.current) {
      if (!open && !docked) setUnread((u) => u + (messages.length - prevCount.current));
      prevCount.current = messages.length;
    }
    if (open || docked) {
      setUnread(0);
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, open, docked]);

  const sendMsg = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    socket.emit('room_chat', { text: text.trim() });
    setText('');
  };

  const renderMessageList = () => (
    <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
      {messages.length === 0 && (
        <div className="text-slate-500 text-center py-6">No messages yet. Say hi or talk tactics!</div>
      )}
      {messages.map((m) => (
        <div
          key={m.id}
          className={`rounded-xl px-2.5 py-1.5 border ${
            m.isSystem
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              : 'bg-[#0B0F19] border-slate-800/80'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <span className="font-bold flex items-center gap-1.5 truncate">
              {m.teamShort && (
                <span
                  className="px-1.5 py-0.2 rounded text-[9px] font-black text-slate-950"
                  style={{ backgroundColor: m.teamColor || '#FACC15' }}
                >
                  {m.teamShort}
                </span>
              )}
              <span className={m.isSystem ? 'text-amber-300' : 'text-white'}>{m.sender}</span>
            </span>
            <span className="text-[9px] text-slate-500 font-mono-num shrink-0">{formatTime(m.timestamp)}</span>
          </div>
          <div className="text-slate-200 break-words leading-snug">{m.text}</div>
        </div>
      ))}
      <div ref={bottomRef} />
    </div>
  );

  // PC Docked Right Side Panel Mode
  if (docked) {
    return (
      <>
        <div className="fixed bottom-16 right-4 z-40 pointer-events-none flex flex-col items-end gap-1.5">
          {floatingReactions.map((r) => (
            <div key={r.id} className="px-2.5 py-1 rounded-full bg-[#131A2A]/95 border border-amber-400/40 text-xs font-bold text-white shadow-lg flex items-center gap-1.5 animate-bounce">
              <span className="text-base">{r.emoji}</span>
              <span className="text-amber-300">{r.sender}</span>
            </div>
          ))}
        </div>

        <aside className="w-80 shrink-0 bg-[#131A2A] border border-slate-800 rounded-2xl flex flex-col h-[calc(100vh-9.5rem)] sticky top-16 overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#0E1422] border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-amber-400" /> Live Table Chat
            </span>
            <span className="text-[10px] text-slate-500 font-mono-num">{messages.length} msgs</span>
          </div>
          {renderMessageList()}
          <div className="flex justify-around py-1.5 border-t border-slate-800 bg-[#0E1422]">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => socket.emit('room_reaction', { emoji })}
                className="w-7 h-7 rounded-full hover:bg-slate-800 flex items-center justify-center text-sm transition hover:scale-125 cursor-pointer"
                title={`React ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
          <form onSubmit={sendMsg} className="p-2 border-t border-slate-800 flex gap-1.5 bg-[#0E1422]">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message table..."
              maxLength={180}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </aside>
      </>
    );
  }

  return (
    <>
      <div className="fixed bottom-16 right-4 z-40 pointer-events-none flex flex-col items-end gap-1.5">
        {floatingReactions.map((r) => (
          <div
            key={r.id}
            className="px-2.5 py-1 rounded-full bg-[#131A2A]/95 border border-amber-400/40 text-xs font-bold text-white shadow-lg flex items-center gap-1.5 animate-bounce"
          >
            <span className="text-base">{r.emoji}</span>
            <span className="text-amber-300">{r.sender}</span>
          </div>
        ))}
      </div>

      {/* Chat Toggle Button */}
      <div className="fixed bottom-14 left-4 z-40 flex items-center gap-2">
        <button
          onClick={() => setOpen((v) => !v)}
          className="px-3.5 py-2 rounded-full bg-[#131A2A] hover:bg-slate-800 border border-slate-700 text-xs font-bold text-white shadow-xl flex items-center gap-2 cursor-pointer"
        >
          <MessageSquare className="w-4 h-4 text-amber-400" />
          <span>Room Chat</span>
          {unread > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">{unread}</span>
          )}
        </button>

        <div className="hidden sm:flex items-center gap-1 bg-[#131A2A]/95 border border-slate-800 rounded-full px-2 py-1 shadow-xl">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              onClick={() => socket.emit('room_reaction', { emoji })}
              className="w-7 h-7 rounded-full hover:bg-slate-800 flex items-center justify-center text-sm transition hover:scale-125 cursor-pointer"
              title={`React ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Panel */}
      {open && (
        <div className="fixed bottom-24 left-4 z-50 w-80 max-w-[calc(100vw-2rem)] h-96 bg-[#131A2A] border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 bg-[#0E1422] border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold text-white">Private Table Chat ({messages.length})</span>
            <button onClick={() => setOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          {renderMessageList()}
          <div className="flex sm:hidden justify-around py-1.5 border-t border-slate-800 bg-[#0E1422]">
            {REACTIONS.map((emoji) => (
              <button key={emoji} onClick={() => socket.emit('room_reaction', { emoji })} className="text-base cursor-pointer">{emoji}</button>
            ))}
          </div>
          <form onSubmit={sendMsg} className="p-2 border-t border-slate-800 flex gap-1.5 bg-[#0E1422]">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Message table..."
              maxLength={180}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button type="submit" className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer">
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
