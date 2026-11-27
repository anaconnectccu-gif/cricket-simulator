import React, { useState } from 'react';
import { ArrowLeftRight, X, Check, Ban, DollarSign, Users, Send } from 'lucide-react';
import { socket, formatLakhs } from '../utils/formatters.js';

export default function TransferDeskModal({ roomState, playerId, onClose, initialTab = 'MARKET', initialTargetTeam = '', initialPlayerId = '' }) {
  const auction = roomState.auction;
  const transfers = roomState.transfers || { listings: [], requests: [] };
  const me = roomState.players.find((p) => p.playerId === playerId);
  const myTeam = me && auction ? auction.teams[me.franchiseId] : null;
  const teamsList = auction ? Object.values(auction.teams) : [];
  const otherTeams = teamsList.filter((t) => t.franchiseId !== myTeam?.franchiseId);

  const [tab, setTab] = useState(initialTab); // MARKET | SELL | REQUEST
  const [err, setErr] = useState('');
  const [okMsg, setOkMsg] = useState('');

  // Sell form state
  const [sellPlayerId, setSellPlayerId] = useState(initialPlayerId || myTeam?.squad[0]?.id || '');
  const [sellTargetFid, setSellTargetFid] = useState('ALL');
  const [sellPrice, setSellPrice] = useState(200);

  // Request form state
  const [reqTeamId, setReqTeamId] = useState(initialTargetTeam || otherTeams[0]?.franchiseId || '');
  const [reqPlayerId, setReqPlayerId] = useState(initialPlayerId || '');
  const [reqPrice, setReqPrice] = useState(200);

  // Inline counter price map
  const [counterPrices, setCounterPrices] = useState({});

  if (!auction || !myTeam) return null;

  const isSquadFull = myTeam.squad.length >= 11;
  const selectedRival = otherTeams.find((t) => t.franchiseId === reqTeamId) || otherTeams[0];
  const rivalSquad = selectedRival?.squad || [];

  const handleSellSubmit = (e) => {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    socket.emit('transfer_sell', {
      playerId: sellPlayerId || myTeam.squad[0]?.id,
      targetFranchiseId: sellTargetFid,
      askingPriceLakhs: Number(sellPrice)
    }, (res) => {
      if (!res?.ok) setErr(res?.reason || 'Could not list player');
      else {
        setOkMsg('Player listed on Transfer Market!');
        setTab('MARKET');
      }
    });
  };

  const handleRequestSubmit = (e) => {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    const pid = reqPlayerId || rivalSquad[0]?.id;
    socket.emit('transfer_request', {
      sellerFranchiseId: selectedRival?.franchiseId,
      playerId: pid,
      offerPriceLakhs: Number(reqPrice)
    }, (res) => {
      if (!res?.ok) setErr(res?.reason || 'Could not send request');
      else {
        setOkMsg('Buy request sent to owning franchise!');
        setTab('MARKET');
      }
    });
  };

  const visibleListings = transfers.listings.filter(
    (l) => l.targetFranchiseId === 'ALL' || l.targetFranchiseId === myTeam.franchiseId || l.sellerFranchiseId === myTeam.franchiseId
  );
  const myRequests = transfers.requests.filter(
    (r) => r.sellerFranchiseId === myTeam.franchiseId || r.buyerFranchiseId === myTeam.franchiseId
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className="bg-[#131A2A] border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-4 py-3.5 bg-[#0E1422] border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">Two-Way Player Transfer Desk</h3>
              <p className="text-[11px] text-slate-400">
                {myTeam.shortName}: Squad <strong className={isSquadFull ? 'text-rose-400' : 'text-emerald-400'}>{myTeam.squad.length}/11</strong> • Purse <strong className="text-amber-300 font-mono-num">{formatLakhs(myTeam.purseRemaining)}</strong>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap gap-2 bg-[#0B0F19]">
          <button
            onClick={() => { setTab('MARKET'); setErr(''); setOkMsg(''); }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${tab === 'MARKET' ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
          >
            Market &amp; Offers ({visibleListings.length + myRequests.length})
          </button>
          <button
            onClick={() => { setTab('SELL'); setErr(''); setOkMsg(''); }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${tab === 'SELL' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
          >
            Sell My Player
          </button>
          <button
            onClick={() => { setTab('REQUEST'); setErr(''); setOkMsg(''); }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer ${tab === 'REQUEST' ? 'bg-sky-400 text-slate-950' : 'bg-slate-800 text-slate-300'}`}
          >
            Request Player
          </button>
        </div>

        {/* Feedback */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {err && <div className="bg-rose-500/15 border border-rose-500/40 text-rose-200 px-3.5 py-2 rounded-xl text-xs font-semibold">{err}</div>}
          {okMsg && <div className="bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 px-3.5 py-2 rounded-xl text-xs font-semibold">{okMsg}</div>}
          {isSquadFull && (
            <div className="bg-amber-500/10 border border-amber-400/30 text-amber-200 px-3.5 py-2 rounded-xl text-xs">
              <strong>SLOT FULL (11/11):</strong> You cannot buy or acquire more players unless you sell a player first to open a slot.
            </div>
          )}

          {/* TAB 1: MARKET & OFFERS */}
          {tab === 'MARKET' && (
            <div className="grid md:grid-cols-2 gap-4">
              {/* Open & Targeted Listings */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4" /> Players Listed For Sale ({visibleListings.length})
                </div>
                {visibleListings.length === 0 && (
                  <div className="text-xs text-slate-500 bg-[#0B0F19] border border-slate-800 rounded-xl p-4">No active transfer listings yet.</div>
                )}
                {visibleListings.map((l) => {
                  const isMine = l.sellerFranchiseId === myTeam.franchiseId;
                  return (
                    <div key={l.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">
                            {l.playerName} {l.isOverseas && <span className="text-[10px] px-1 rounded bg-sky-500/20 text-sky-300">OS</span>}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {l.primaryRole} • OVR {l.overall} • From <strong>{l.sellerShortName}</strong> ({l.targetFranchiseId === 'ALL' ? 'Open Market' : `Direct to ${l.targetFranchiseId}`})
                          </div>
                        </div>
                        <span className="text-sm font-black font-mono-num text-amber-400">{formatLakhs(l.priceLakhs)}</span>
                      </div>
                      <div className="flex gap-2">
                        {!isMine ? (
                          <>
                            <button
                              disabled={isSquadFull}
                              onClick={() => {
                                setErr('');
                                socket.emit('transfer_accept_listing', { listingId: l.id }, (res) => {
                                  if (!res?.ok) setErr(res?.reason || 'Cannot buy');
                                });
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Check className="w-3.5 h-3.5" /> Buy Now
                            </button>
                            {l.targetFranchiseId === myTeam.franchiseId && (
                              <button
                                onClick={() => socket.emit('transfer_decline_listing', { listingId: l.id })}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
                              >
                                Decline
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            onClick={() => socket.emit('transfer_decline_listing', { listingId: l.id })}
                            className="px-3 py-1.5 rounded-lg bg-rose-500/20 text-rose-300 font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" /> Cancel Listing
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Buy Requests & Counter-Offers */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-400 flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Buy Requests &amp; Counters ({myRequests.length})
                </div>
                {myRequests.length === 0 && (
                  <div className="text-xs text-slate-500 bg-[#0B0F19] border border-slate-800 rounded-xl p-4">No active buy requests for your team.</div>
                )}
                {myRequests.map((r) => {
                  const amSeller = r.sellerFranchiseId === myTeam.franchiseId;
                  const amBuyer = r.buyerFranchiseId === myTeam.franchiseId;
                  const canAccept = (r.status === 'PENDING' && amSeller) || (r.status === 'COUNTERED' && amBuyer);
                  const displayPrice = r.status === 'COUNTERED' ? r.counterPriceLakhs : r.offerPriceLakhs;

                  return (
                    <div key={r.id} className="bg-[#0B0F19] border border-slate-800 rounded-xl p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white">{r.playerName}</div>
                          <div className="text-[11px] text-slate-400">
                            {r.buyerShortName} wants from {r.sellerShortName} •{' '}
                            <span className={r.status === 'COUNTERED' ? 'text-amber-300 font-bold' : 'text-sky-300 font-bold'}>
                              {r.status === 'COUNTERED' ? 'COUNTER-OFFER' : 'PENDING'}
                            </span>
                          </div>
                        </div>
                        <span className="text-sm font-black font-mono-num text-amber-400">{formatLakhs(displayPrice)}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canAccept && (
                          <button
                            disabled={amBuyer && isSquadFull}
                            onClick={() => {
                              setErr('');
                              socket.emit('transfer_respond_request', { requestId: r.id, action: 'ACCEPT' }, (res) => {
                                if (!res?.ok) setErr(res?.reason || 'Transfer failed');
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-xs cursor-pointer"
                          >
                            Accept
                          </button>
                        )}
                        {amSeller && r.status === 'PENDING' && (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={10}
                              step={10}
                              placeholder="Counter ₹L"
                              value={counterPrices[r.id] ?? r.offerPriceLakhs + 50}
                              onChange={(e) => setCounterPrices({ ...counterPrices, [r.id]: e.target.value })}
                              className="w-24 px-2 py-1 rounded-lg bg-[#131A2A] border border-slate-700 text-xs text-white font-mono-num"
                            />
                            <button
                              onClick={() => {
                                setErr('');
                                socket.emit('transfer_respond_request', {
                                  requestId: r.id,
                                  action: 'COUNTER',
                                  counterPriceLakhs: Number(counterPrices[r.id] ?? r.offerPriceLakhs + 50)
                                }, (res) => {
                                  if (!res?.ok) setErr(res?.reason || 'Counter failed');
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs cursor-pointer"
                            >
                              Counter
                            </button>
                          </div>
                        )}
                        <button
                          onClick={() => socket.emit('transfer_respond_request', { requestId: r.id, action: 'DECLINE' })}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
                        >
                          {amBuyer && r.status === 'PENDING' ? 'Cancel' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: SELL MY PLAYER */}
          {tab === 'SELL' && (
            <form onSubmit={handleSellSubmit} className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-4 space-y-4 max-w-xl">
              {myTeam.squad.length === 0 ? (
                <div className="text-xs text-slate-400">You don&apos;t own any players yet. Buy players in the auction first!</div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">Select Player to Sell</label>
                    <select
                      value={sellPlayerId || myTeam.squad[0]?.id}
                      onChange={(e) => setSellPlayerId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-white"
                    >
                      {myTeam.squad.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.fullName} ({p.primaryRole} • OVR {p.ratings?.overall} • Bought {formatLakhs(p.soldPrice)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-400 mb-1">Offer To</label>
                      <select
                        value={sellTargetFid}
                        onChange={(e) => setSellTargetFid(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-white"
                      >
                        <option value="ALL">All Teams (Open Listing)</option>
                        {otherTeams.map((t) => (
                          <option key={t.franchiseId} value={t.franchiseId}>
                            {t.shortName} — {t.ownerName} ({t.squad.length}/11)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-400 mb-1">Asking Price (in ₹ Lakhs, 100 = ₹1 Cr)</label>
                      <input
                        type="number"
                        min={10}
                        step={10}
                        value={sellPrice}
                        onChange={(e) => setSellPrice(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-amber-300 font-mono-num font-bold"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> List Player for {formatLakhs(Number(sellPrice) || 0)}
                  </button>
                </>
              )}
            </form>
          )}

          {/* TAB 3: REQUEST PLAYER FROM ANOTHER TEAM */}
          {tab === 'REQUEST' && (
            <form onSubmit={handleRequestSubmit} className="bg-[#0B0F19] border border-slate-800 rounded-2xl p-4 space-y-4 max-w-xl">
              {otherTeams.length === 0 ? (
                <div className="text-xs text-slate-400">No rival teams available.</div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 mb-1">Target Franchise</label>
                    <select
                      value={selectedRival?.franchiseId || ''}
                      onChange={(e) => {
                        setReqTeamId(e.target.value);
                        const nxt = otherTeams.find((t) => t.franchiseId === e.target.value);
                        setReqPlayerId(nxt?.squad[0]?.id || '');
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-white"
                    >
                      {otherTeams.map((t) => (
                        <option key={t.franchiseId} value={t.franchiseId}>
                          {t.name} ({t.squad.length}/11 • Purse {formatLakhs(t.purseRemaining)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {rivalSquad.length === 0 ? (
                    <div className="text-xs text-slate-400">This franchise does not own any players yet.</div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-400 mb-1">Select Player to Request</label>
                        <select
                          value={reqPlayerId || rivalSquad[0]?.id}
                          onChange={(e) => setReqPlayerId(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-white"
                        >
                          {rivalSquad.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.fullName} ({p.primaryRole} • OVR {p.ratings?.overall} • Val {formatLakhs(p.soldPrice)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-400 mb-1">Your Offer Price (in ₹ Lakhs, 100 = ₹1 Cr)</label>
                        <input
                          type="number"
                          min={10}
                          step={10}
                          value={reqPrice}
                          onChange={(e) => setReqPrice(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-[#131A2A] border border-slate-700 text-sm text-amber-300 font-mono-num font-bold"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSquadFull}
                        className="px-5 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-40 text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Send className="w-3.5 h-3.5" /> Send Offer ({formatLakhs(Number(reqPrice) || 0)})
                      </button>
                    </>
                  )}
                </>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
