import React, { useEffect, useState } from 'react';
import { X, Search, Database, ShieldAlert, PlusCircle, CheckCircle2, Globe, ExternalLink, Upload, GitCompare } from 'lucide-react';
import { formatLakhs } from '../utils/formatters.js';

export default function PlayerDatabaseModal({ onClose }) {
  const [sections, setSections] = useState([]);
  const [activeSection, setActiveSection] = useState('All Players');
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [nationality, setNationality] = useState('all');
  const PAGE_SIZE = 120;
  const [players, setPlayers] = useState([]);
  const [total, setTotal] = useState(0);
  const [viewStart, setViewStart] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedPlayer, setSelectedPlayer] = useState(null);
  const [comparePlayer, setComparePlayer] = useState(null);
  const [report, setReport] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showImportForm, setShowImportForm] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState('');
  const [customForm, setCustomForm] = useState({
    fullName: '',
    primaryRole: 'Batter',
    nationality: 'India',
    domesticAssociation: '',
    basePriceLakhs: 50,
    tier: 78
  });

  const loadSections = async () => {
    const res = await fetch('/api/players/sections');
    const data = await res.json();
    setSections(data.sections || []);
  };

  const loadPlayers = async ({ nextOffset = 0, append = false, nextShowAll = showAll } = {}) => {
    setLoading(true);
    try {
      const limit = nextShowAll ? 2000 : PAGE_SIZE;
      const effectiveOffset = nextShowAll ? 0 : nextOffset;
      const params = new URLSearchParams({
        q,
        section: activeSection,
        role,
        nationality,
        limit: String(limit),
        offset: String(effectiveOffset)
      });
      const res = await fetch(`/api/players?${params.toString()}`);
      const data = await res.json();
      const items = data.items || [];
      setPlayers((prev) => (append ? [...prev, ...items] : items));
      setTotal(data.total || 0);
      if (!append) {
        setViewStart(effectiveOffset);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadReport = async () => {
    const res = await fetch('/api/players/report');
    const data = await res.json();
    setReport(data);
    setShowReport(true);
  };

  useEffect(() => {
    loadSections();
  }, []);

  useEffect(() => {
    setShowAll(false);
    const t = setTimeout(() => {
      loadPlayers({ nextOffset: 0, append: false, nextShowAll: false });
    }, 150);
    return () => clearTimeout(t);
  }, [q, activeSection, role, nationality]);

  const handleAddCustom = async (e) => {
    e.preventDefault();
    if (!customForm.fullName.trim()) return;
    const res = await fetch('/api/players/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...customForm,
        basePriceLakhs: Number(customForm.basePriceLakhs),
        tier: Number(customForm.tier)
      })
    });
    if (res.ok) {
      setShowAddForm(false);
      setCustomForm({ fullName: '', primaryRole: 'Batter', nationality: 'India', domesticAssociation: '', basePriceLakhs: 50, tier: 78 });
      await loadSections();
      setActiveSection('Custom Added Players');
      await loadPlayers();
    }
  };

  const handleBatchImport = async () => {
    setImportMsg('');
    try {
      let records = [];
      const trimmed = importText.trim();
      if (trimmed.startsWith('[')) {
        records = JSON.parse(trimmed);
      } else {
        // Parse CSV lines: Player Name,Primary Role,Country
        const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
        for (const line of lines) {
          const [name, pRole, country] = line.split(',').map((s) => s?.trim());
          if (!name || name.toLowerCase() === 'player name') continue;
          records.push({ fullName: name, primaryRole: pRole || 'Batter', nationality: country || 'India' });
        }
      }
      const res = await fetch('/api/players/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ records, sourceUrl: 'User Batch Import' })
      });
      const data = await res.json();
      setImportMsg(`Imported: ${data.added} added, ${data.merged} merged, ${data.rejected} rejected.`);
      await loadSections();
      await loadPlayers();
    } catch (err) {
      setImportMsg(`Import error: ${err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6">
      <div className="bg-[#131A2A] border border-slate-700/80 rounded-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-[#0E1422]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white tracking-tight">Universal Cricket Player Universe</h2>
              <p className="text-xs text-slate-400">
                100% Unassigned Auction Pool • Searchable across IPL, International (Full &amp; Associate), Domestic, Leagues &amp; Legends
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => { setShowAddForm((v) => !v); setShowImportForm(false); }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" /> Add Player
            </button>
            <button
              onClick={() => { setShowImportForm((v) => !v); setShowAddForm(false); }}
              className="px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-4 h-4" /> Batch Import
            </button>
            <button
              onClick={loadReport}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <ShieldAlert className="w-4 h-4 text-amber-400" /> Import Report
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Add Custom Player Drawer */}
        {showAddForm && (
          <form onSubmit={handleAddCustom} className="p-4 bg-slate-900/90 border-b border-slate-800 grid grid-cols-2 md:grid-cols-6 gap-2.5 items-end">
            <div className="col-span-2 md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
              <input
                required
                value={customForm.fullName}
                onChange={(e) => setCustomForm({ ...customForm, fullName: e.target.value })}
                placeholder="e.g. Rohan Sharma"
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Primary Role</label>
              <select
                value={customForm.primaryRole}
                onChange={(e) => setCustomForm({ ...customForm, primaryRole: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white"
              >
                <option>Batter</option>
                <option>Bowler</option>
                <option>All-Rounder</option>
                <option>Wicketkeeper-Batter</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Nationality</label>
              <input
                value={customForm.nationality}
                onChange={(e) => setCustomForm({ ...customForm, nationality: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Base Price (₹L)</label>
              <input
                type="number"
                min={30}
                max={200}
                value={customForm.basePriceLakhs}
                onChange={(e) => setCustomForm({ ...customForm, basePriceLakhs: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white"
              />
            </div>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm cursor-pointer">
              Save Player
            </button>
          </form>
        )}

        {/* Batch JSON / CSV Importer Drawer */}
        {showImportForm && (
          <div className="p-4 bg-slate-900/90 border-b border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-sky-300">Batch Import Players (JSON array or CSV: Name, Role, Country)</span>
              {importMsg && <span className="text-emerald-300 font-semibold">{importMsg}</span>}
            </div>
            <textarea
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'Aarav Verma, Batter, India\nLiam Dawson, All-Rounder, England'}
              className="w-full px-3 py-2 rounded-lg bg-[#0B0F19] border border-slate-700 text-xs font-mono-num text-white"
            />
            <button onClick={handleBatchImport} className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs cursor-pointer">
              Run Deduplicating Import
            </button>
          </div>
        )}

        {/* Sections Tabs */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex gap-1.5 overflow-x-auto bg-[#0F1524]">
          {sections.map((s) => (
            <button
              key={s.name}
              onClick={() => setActiveSection(s.name)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeSection === s.name
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800/70 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {s.name} <span className="opacity-75 font-mono-num">({s.count})</span>
            </button>
          ))}
        </div>

        {/* Search & Filters */}
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap gap-2.5 items-center">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, nation, bowling style, or domestic state..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
            />
          </div>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-slate-200"
          >
            <option value="all">All Roles</option>
            <option value="batter">Batter</option>
            <option value="bowler">Bowler</option>
            <option value="all-rounder">All-Rounder</option>
            <option value="wicketkeeper">Wicketkeeper-Batter</option>
            <option value="verification">Needs Verification</option>
          </select>
          <select
            value={nationality}
            onChange={(e) => setNationality(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F19] border border-slate-700 text-sm text-slate-200"
          >
            <option value="all">All Nationalities</option>
            <option value="indian">Indian Only</option>
            <option value="overseas">Overseas Only</option>
          </select>
          <div className="text-xs text-slate-400 font-mono-num">
            {total === 0
              ? 'Showing 0 of 0'
              : `Showing ${viewStart + 1}–${Math.min(viewStart + players.length, total)} of ${total}`}
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Player List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60">
            {loading && <div className="p-8 text-center text-slate-400 text-sm">Loading players...</div>}
            {!loading && players.length === 0 && (
              <div className="p-8 text-center text-slate-500 text-sm">No players match your filter.</div>
            )}
            {players.map((p) => (
              <button
                key={p.id}
                onClick={() => setSelectedPlayer(p)}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/50 transition cursor-pointer ${
                  selectedPlayer?.id === p.id ? 'bg-slate-800/80 border-l-2 border-amber-400' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-white truncate">{p.fullName}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300 font-mono-num">
                      {p.countryCode}
                    </span>
                    {p.isLegend && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        LEGEND
                      </span>
                    )}
                    {p.needsVerification && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        Verify Role
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 flex items-center gap-2 mt-0.5">
                    <span>{p.primaryRole}</span>
                    <span>•</span>
                    <span>{p.bowlingStyle !== 'None' ? p.bowlingStyle : `${p.battingHand}-Hand Bat`}</span>
                    <span>•</span>
                    <span className="text-emerald-400">Unassigned</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-xs font-bold text-amber-400 font-mono-num">OVR {p.ratings.overall}</div>
                  <div className="text-[11px] text-slate-400 font-mono-num">Base {formatLakhs(p.basePrice)}</div>
                </div>
              </button>
            ))}

            {total > 0 && (
              <div className="p-3 bg-[#0E1422] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-400 font-mono-num">
                  Viewing {viewStart + 1}–{Math.min(viewStart + players.length, total)} of {total}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {viewStart > 0 && !showAll && (
                    <button
                      onClick={() => loadPlayers({ nextOffset: Math.max(0, viewStart - PAGE_SIZE), append: false, nextShowAll: false })}
                      disabled={loading}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 border border-slate-700 cursor-pointer"
                    >
                      Prev 120
                    </button>
                  )}
                  {viewStart + players.length < total && (
                    <>
                      <button
                        onClick={() => loadPlayers({ nextOffset: viewStart + players.length, append: true, nextShowAll: false })}
                        disabled={loading}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 text-xs font-semibold text-amber-300 border border-amber-500/40 cursor-pointer"
                      >
                        Load Next {Math.min(PAGE_SIZE, total - (viewStart + players.length))}
                      </button>
                      <button
                        onClick={() => loadPlayers({ nextOffset: viewStart + players.length, append: false, nextShowAll: false })}
                        disabled={loading}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 border border-slate-700 cursor-pointer"
                      >
                        Next Page
                      </button>
                      <button
                        onClick={() => {
                          setShowAll(true);
                          loadPlayers({ nextOffset: 0, append: false, nextShowAll: true });
                        }}
                        disabled={loading}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 text-xs font-semibold text-emerald-300 border border-emerald-500/40 cursor-pointer"
                      >
                        Show All ({total})
                      </button>
                    </>
                  )}
                  {showAll && total > PAGE_SIZE && (
                    <button
                      onClick={() => {
                        setShowAll(false);
                        loadPlayers({ nextOffset: 0, append: false, nextShowAll: false });
                      }}
                      disabled={loading}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 border border-slate-700 cursor-pointer"
                    >
                      Paginate (120/page)
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Detail Inspector + Optional Comparison */}
          <div className="w-full md:w-[400px] border-t md:border-t-0 md:border-l border-slate-800 bg-[#0E1422] overflow-y-auto p-4">
            {selectedPlayer ? (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider text-amber-400 font-bold">{selectedPlayer.auctionSet}</span>
                    <button
                      onClick={() => setComparePlayer(comparePlayer?.id === selectedPlayer.id ? null : selectedPlayer)}
                      className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 flex items-center gap-1 cursor-pointer"
                    >
                      <GitCompare className="w-3 h-3" /> {comparePlayer?.id === selectedPlayer.id ? 'Pinned' : 'Pin to Compare'}
                    </button>
                  </div>
                  <h3 className="text-xl font-black text-white mt-1">{selectedPlayer.fullName}</h3>
                  <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                    <Globe className="w-3.5 h-3.5" /> {selectedPlayer.nationality} ({selectedPlayer.countryCode}) • {selectedPlayer.status}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-[#131A2A] p-3 rounded-xl border border-slate-800">
                  <div><span className="text-slate-400">Primary Role:</span> <div className="font-semibold text-white">{selectedPlayer.primaryRole}</div></div>
                  <div><span className="text-slate-400">Base Price:</span> <div className="font-semibold text-amber-400 font-mono-num">{formatLakhs(selectedPlayer.basePrice)}</div></div>
                  <div><span className="text-slate-400">Batting:</span> <div className="font-semibold text-white">{selectedPlayer.battingHand}-Hand</div></div>
                  <div><span className="text-slate-400">Bowling:</span> <div className="font-semibold text-white">{selectedPlayer.bowlingStyle}</div></div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold uppercase tracking-wider text-slate-400">
                    <span>Simulated Match Ratings</span>
                    {comparePlayer && comparePlayer.id !== selectedPlayer.id && (
                      <span className="text-sky-300">vs {comparePlayer.fullName}</span>
                    )}
                  </div>
                  {[
                    ['Batting Power', 'battingPower', 'bg-emerald-400'],
                    ['Batting Consistency', 'battingConsistency', 'bg-sky-400'],
                    ['Bowling Skill', 'bowlingSkill', 'bg-amber-400'],
                    ['Bowling Economy', 'bowlingEconomy', 'bg-violet-400'],
                    ['Wicket Taking', 'wicketTaking', 'bg-rose-400'],
                    ['Clutch / Fielding', 'clutchFielding', 'bg-teal-400']
                  ].map(([label, key, barColor]) => {
                    const val = selectedPlayer.ratings[key];
                    const cmpVal = comparePlayer && comparePlayer.id !== selectedPlayer.id ? comparePlayer.ratings[key] : null;
                    return (
                      <div key={label}>
                        <div className="flex justify-between text-xs mb-0.5">
                          <span className="text-slate-300">{label}</span>
                          <span className="font-mono-num font-bold text-white">
                            {val}
                            {cmpVal !== null && (
                              <span className={`ml-1.5 text-[11px] ${val >= cmpVal ? 'text-emerald-400' : 'text-rose-400'}`}>
                                ({val >= cmpVal ? `+${val - cmpVal}` : val - cmpVal})
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                          <div className={`h-full ${barColor}`} style={{ width: `${val}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-[#131A2A] p-3 rounded-xl border border-slate-800 text-xs space-y-1.5">
                  <div className="font-bold text-slate-300">Historical Career Stats (Section G)</div>
                  <p className="text-slate-400">
                    {selectedPlayer.stats.ipl || selectedPlayer.stats.t20i
                      ? 'Verified stats attached.'
                      : 'NULL — Unverified historical match figures are kept null rather than fabricated.'}
                  </p>
                  {selectedPlayer.sourceUrl && (
                    <div className="pt-1 text-[11px] text-sky-400 flex items-start gap-1 break-all">
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{selectedPlayer.sourceUrl}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-center text-slate-500 text-xs p-6">
                Select any player to inspect their complete 44-skill profile, compare players side-by-side, and check source provenance.
              </div>
            )}
          </div>
        </div>

        {/* Import Verification Report Overlay */}
        {showReport && report && (
          <div className="fixed inset-0 z-60 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-[#131A2A] border border-slate-700 rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" /> Database Completeness &amp; Verification Report
                </h3>
                <button onClick={() => setShowReport(false)} className="text-slate-400 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="bg-[#0B0F19] p-3 rounded-xl border border-slate-800">
                  <div className="text-xl font-black text-white font-mono-num">{report.successfulUniquePlayers}</div>
                  <div className="text-[11px] text-slate-400">Unique Players</div>
                </div>
                <div className="bg-[#0B0F19] p-3 rounded-xl border border-slate-800">
                  <div className="text-xl font-black text-amber-400 font-mono-num">{report.duplicatesMergedCount}</div>
                  <div className="text-[11px] text-slate-400">Duplicates Merged</div>
                </div>
                <div className="bg-[#0B0F19] p-3 rounded-xl border border-slate-800">
                  <div className="text-xl font-black text-rose-400 font-mono-num">{report.unresolvedIdentitiesCount}</div>
                  <div className="text-[11px] text-slate-400">Needs Verification</div>
                </div>
                <div className="bg-[#0B0F19] p-3 rounded-xl border border-slate-800">
                  <div className="text-xl font-black text-slate-300 font-mono-num">{report.rejectedCount}</div>
                  <div className="text-[11px] text-slate-400">Rejected</div>
                </div>
              </div>
              <div className="text-xs text-slate-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
                <strong>Coverage &amp; Source Honesty Note:</strong> {report.coverageDisclaimer}
              </div>
              <div className="space-y-2 text-xs">
                <div className="font-bold text-slate-300">Source Datasets</div>
                {report.sourceDatasets.map((ds, i) => (
                  <div key={i} className="bg-[#0B0F19] p-3 rounded-xl border border-slate-800 space-y-1">
                    <div className="font-semibold text-white">{ds.name}</div>
                    <div className="text-slate-400">Import Date: {ds.importDate} • Reported Source Records: {ds.officialCountReported}</div>
                    <div className="text-slate-400">{ds.note}</div>
                  </div>
                ))}
              </div>
              {report.unresolvedIdentities.length > 0 && (
                <div className="text-xs space-y-1">
                  <div className="font-bold text-rose-300">Unresolved Roles Flagged</div>
                  {report.unresolvedIdentities.map((u) => (
                    <div key={u.id} className="bg-[#0B0F19] p-2 rounded-lg border border-slate-800 text-slate-300">
                      <strong>{u.fullName}</strong> ({u.nationality}) — {u.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
