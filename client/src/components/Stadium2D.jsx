import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

// Base field coordinates (viewBox -140 -140 280 280; Batter faces toward +Y top/bowler at bottom +Y or top -Y)
// Center pitch: y from -24 (batting crease at -16) to +24 (bowling crease at +16)
const FIELD_COORDS = {
  Attacking: [
    { x: 0, y: -32, label: 'WK' },
    { x: 14, y: -30, label: 'SL1' },
    { x: 24, y: -26, label: 'SL2' },
    { x: 46, y: -8, label: 'PT' },
    { x: 42, y: 18, label: 'CV' },
    { x: 24, y: 44, label: 'MF' },
    { x: -24, y: 44, label: 'MN' },
    { x: -46, y: 18, label: 'MW' },
    { x: -48, y: -10, label: 'SLG' },
    { x: 78, y: 38, label: 'DP' },
    { x: -78, y: 38, label: 'DMW' }
  ],
  Balanced: [
    { x: 0, y: -32, label: 'WK' },
    { x: 15, y: -28, label: 'SL' },
    { x: 50, y: -4, label: 'PT' },
    { x: 44, y: 26, label: 'CV' },
    { x: -46, y: 22, label: 'MW' },
    { x: -50, y: -6, label: 'SLG' },
    { x: 32, y: 84, label: 'LOF' },
    { x: -32, y: 84, label: 'LON' },
    { x: 84, y: 12, label: 'DPT' },
    { x: -84, y: 12, label: 'DSQ' },
    { x: 42, y: -76, label: '3M' }
  ],
  Defensive: [
    { x: 0, y: -32, label: 'WK' },
    { x: 46, y: 10, label: 'CV' },
    { x: -46, y: 10, label: 'MW' },
    { x: 24, y: 46, label: 'MF' },
    { x: -24, y: 46, label: 'MN' },
    { x: 34, y: 88, label: 'LOF' },
    { x: -34, y: 88, label: 'LON' },
    { x: 88, y: 24, label: 'DCV' },
    { x: -88, y: 24, label: 'DMW' },
    { x: 64, y: -66, label: '3M' },
    { x: -64, y: -66, label: 'FL' }
  ]
};

export default function Stadium2D({ match, inn, latest }) {
  const [animStage, setAnimStage] = useState('IDLE'); // IDLE | DELIVER | SHOT
  const [showWagon, setShowWagon] = useState(false);

  const bowlTeam = inn.bowlingTeamId === match.homeTeam.franchiseId ? match.homeTeam : match.awayTeam;
  const batTeam = inn.battingTeamId === match.homeTeam.franchiseId ? match.homeTeam : match.awayTeam;
  const fieldPreset = match.pendingActions?.fieldPreset || 'Balanced';
  const phaseOvers = Math.floor(inn.legalBalls / 6);
  const ppEnd = Math.max(1, Math.ceil(match.totalOvers * 0.3));
  const inPowerplay = phaseOvers < ppEnd;

  useEffect(() => {
    if (!latest?.id) return;
    setAnimStage('DELIVER');
    const t1 = setTimeout(() => setAnimStage('SHOT'), 320);
    const t2 = setTimeout(() => setAnimStage('IDLE'), 1550);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [latest?.id]);

  // Adjust fielders dynamically for Powerplay rule (max 2 outside 30-yd circle of radius 62)
  const rawField = FIELD_COORDS[fieldPreset] || FIELD_COORDS.Balanced;
  let outsideCount = 0;
  const fielders = rawField.map((f, idx) => {
    const dist = Math.hypot(f.x, f.y);
    if (inPowerplay && dist > 60) {
      outsideCount++;
      if (outsideCount > 2) {
        const scale = 52 / dist;
        return { ...f, x: f.x * scale, y: f.y * scale, idx };
      }
    }
    return { ...f, idx };
  });

  // Ball coordinates during animation
  const strikerX = 0;
  const strikerY = -16;
  const bowlerX = 0;
  const bowlerY = 22;

  const shotAngleRad = ((latest?.shotAngle ?? 45) * Math.PI) / 180;
  const shotDist = Math.min(104, latest?.shotDistance ?? 0);
  const shotEndX = Math.cos(shotAngleRad) * shotDist;
  const shotEndY = Math.sin(shotAngleRad) * shotDist;
  const bounceX = latest?.lineX || 0;
  const bounceY = (latest?.bounceY ?? 12) * 0.25;

  const badgeStr = String(latest?.badge || '');
  const overlayBanner =
    animStage === 'SHOT'
      ? badgeStr === '6'
        ? { text: 'MASSIVE SIX!', cls: 'bg-amber-400 text-slate-950' }
        : badgeStr === '4'
          ? { text: 'FOUR!', cls: 'bg-emerald-400 text-slate-950' }
          : latest?.isWicket
            ? { text: `OUT! (${latest.dismissalType || 'WICKET'})`, cls: 'bg-rose-600 text-white' }
            : latest?.milestoneReached
              ? { text: `${latest.milestoneReached}! MILESTONE!`, cls: 'bg-amber-300 text-slate-950' }
              : latest?.isMaidenOver
                ? { text: 'MAIDEN OVER!', cls: 'bg-sky-400 text-slate-950' }
                : latest?.wasFreeHit
                  ? { text: 'FREE HIT', cls: 'bg-violet-500 text-white' }
                  : null
      : null;

  const isRunning = animStage === 'SHOT' && !latest?.isWicket && !latest?.isBoundary && Number(latest?.runs) >= 1 && Number(latest?.runs) <= 3;
  const isBowled = animStage === 'SHOT' && latest?.isWicket && latest?.dismissalType === 'Bowled';

  return (
    <div className="bg-[#131A2A] border border-slate-800 rounded-2xl p-3 sm:p-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-black uppercase tracking-wider text-white">2D Live Stadium</span>
          <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-bold">
            {inPowerplay ? 'POWERPLAY' : 'POST-PP'} • Field: {fieldPreset}
          </span>
        </div>
        <button
          onClick={() => setShowWagon((v) => !v)}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
            showWagon ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-[#0B0F19] text-slate-300 border-slate-700'
          }`}
        >
          {showWagon ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          Wagon Wheel
        </button>
      </div>

      <div className="relative bg-[#070B14] border border-slate-800 rounded-2xl overflow-hidden flex items-center justify-center p-2">
        {overlayBanner && (
          <div className={`absolute top-3 left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 rounded-full font-black text-xs sm:text-sm tracking-wider shadow-xl animate-bounce ${overlayBanner.cls}`}>
            {overlayBanner.text}
          </div>
        )}

        <svg viewBox="-132 -132 264 264" className="w-full max-w-[390px] aspect-square select-none">
          {/* Outer stadium concrete bowl + floodlights */}
          <circle cx="0" cy="0" r="127" fill="#0F172A" stroke="#1E293B" strokeWidth="3" />
          <circle cx="-94" cy="-94" r="4" fill="#FDE68A" opacity="0.75" />
          <circle cx="94" cy="-94" r="4" fill="#FDE68A" opacity="0.75" />
          <circle cx="-94" cy="94" r="4" fill="#FDE68A" opacity="0.75" />
          <circle cx="94" cy="94" r="4" fill="#FDE68A" opacity="0.75" />

          {/* Outfield grass + mowing stripes */}
          <circle cx="0" cy="0" r="110" fill="#065F46" />
          <circle cx="0" cy="0" r="88" fill="#047857" opacity="0.55" />
          <circle cx="0" cy="0" r="64" fill="#065F46" opacity="0.5" />

          {/* Boundary rope */}
          <circle cx="0" cy="0" r="105" fill="none" stroke="#FACC15" strokeWidth="2" strokeDasharray="5 2" opacity="0.9" />

          {/* 30-yard Powerplay circle */}
          <circle cx="0" cy="0" r="62" fill="none" stroke="#E2E8F0" strokeWidth="1" strokeDasharray="3 3" opacity="0.6" />

          {/* 22-yard center pitch */}
          <rect x="-8" y="-26" width="16" height="52" rx="2" fill="#D2B48C" stroke="#A88960" strokeWidth="0.8" />
          {/* Popping creases */}
          <line x1="-11" y1="-18" x2="11" y2="-18" stroke="#FFFFFF" strokeWidth="0.9" />
          <line x1="-11" y1="18" x2="11" y2="18" stroke="#FFFFFF" strokeWidth="0.9" />

          {/* Top stumps (batting end) & bottom stumps (bowling end) */}
          <g className={isBowled ? 'animate-pulse' : ''}>
            <line x1="-2.5" y1="-21" x2={isBowled ? -6 : -2.5} y2="-24" stroke="#F8FAFC" strokeWidth="1.2" />
            <line x1="0" y1="-21" x2="0" y2="-24" stroke="#F8FAFC" strokeWidth="1.2" />
            <line x1="2.5" y1="-21" x2={isBowled ? 6 : 2.5} y2="-24" stroke="#F8FAFC" strokeWidth="1.2" />
          </g>
          <line x1="-2.5" y1="21" x2="-2.5" y2="24" stroke="#F8FAFC" strokeWidth="1.2" />
          <line x1="0" y1="21" x2="0" y2="24" stroke="#F8FAFC" strokeWidth="1.2" />
          <line x1="2.5" y1="21" x2="2.5" y2="24" stroke="#F8FAFC" strokeWidth="1.2" />

          {/* Optional Wagon Wheel Overlay */}
          {showWagon && (inn.wagonShots || []).map((s, idx) => {
            const rad = (s.angle * Math.PI) / 180;
            const x2 = Math.cos(rad) * s.distance;
            const y2 = Math.sin(rad) * s.distance;
            const color = s.runs === 6 ? '#FACC15' : s.runs === 4 ? '#34D399' : '#38BDF8';
            return (
              <line
                key={idx}
                x1="0"
                y1="-16"
                x2={x2}
                y2={y2}
                stroke={color}
                strokeWidth={s.runs >= 4 ? '1.6' : '0.9'}
                strokeOpacity="0.7"
              />
            );
          })}

          {/* 11 Fielders */}
          {fielders.map((f) => {
            const chasing = animStage === 'SHOT' && latest?.fielderIdx === f.idx;
            const fx = chasing && shotDist > 12 ? f.x * 0.6 + shotEndX * 0.4 : f.x;
            const fy = chasing && shotDist > 12 ? f.y * 0.6 + shotEndY * 0.4 : f.y;
            return (
              <g key={f.idx} style={{ transition: 'all 0.45s ease-out' }} transform={`translate(${fx}, ${fy})`}>
                <circle r="4.2" fill={bowlTeam.primaryColor || '#38BDF8'} stroke="#0B0F19" strokeWidth="1" />
                <text y="8.5" textAnchor="middle" fill="#CBD5E1" fontSize="4.6" fontWeight="bold">
                  {f.label}
                </text>
              </g>
            );
          })}

          {/* Bowler & Striker / Non-Striker */}
          <g transform={`translate(${bowlerX}, ${bowlerY + 4})`}>
            <circle r="4.5" fill={bowlTeam.primaryColor || '#38BDF8'} stroke="#FFFFFF" strokeWidth="1.2" />
            <text y="9" textAnchor="middle" fill="#FFFFFF" fontSize="4.8" fontWeight="bold">BWL</text>
          </g>

          <g style={{ transition: 'all 0.5s ease-in-out' }} transform={`translate(${strikerX - 3}, ${isRunning ? 12 : strikerY})`}>
            <circle r="4.8" fill={batTeam.primaryColor || '#FACC15'} stroke="#FFFFFF" strokeWidth="1.3" />
            <text y="-6.5" textAnchor="middle" fill="#FDE047" fontSize="5" fontWeight="bold">BAT*</text>
          </g>

          <g style={{ transition: 'all 0.5s ease-in-out' }} transform={`translate(${strikerX + 6}, ${isRunning ? -14 : 15})`}>
            <circle r="4.2" fill={batTeam.primaryColor || '#FACC15'} stroke="#0B0F19" strokeWidth="1" opacity="0.88" />
          </g>

          {/* Delivery Path & Shot Arc */}
          {animStage !== 'IDLE' && (
            <>
              <line
                x1={bowlerX}
                y1={bowlerY}
                x2={bounceX}
                y2={bounceY}
                stroke="#F8FAFC"
                strokeWidth="1"
                strokeDasharray="2 2"
                opacity="0.7"
              />
              <circle cx={bounceX} cy={bounceY} r="2.2" fill="#F43F5E" opacity="0.9" />
            </>
          )}

          {animStage === 'DELIVER' && (
            <circle cx={bounceX} cy={bounceY - 8} r="2.8" fill="#FFFFFF" stroke="#EF4444" strokeWidth="1" />
          )}

          {animStage === 'SHOT' && shotDist > 5 && (
            <>
              {latest?.shotLofted ? (
                <path
                  d={`M 0 -16 Q ${(shotEndX) * 0.5} ${(shotEndY - 16) * 0.5 - 26} ${shotEndX} ${shotEndY}`}
                  fill="none"
                  stroke="#FACC15"
                  strokeWidth="2"
                  strokeDasharray="3 2"
                />
              ) : (
                <line
                  x1="0"
                  y1="-16"
                  x2={shotEndX}
                  y2={shotEndY}
                  stroke={badgeStr === '4' ? '#34D399' : '#38BDF8'}
                  strokeWidth="1.8"
                />
              )}
              <circle cx={shotEndX} cy={shotEndY} r="3" fill="#FFFFFF" stroke="#EF4444" strokeWidth="1.2" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
