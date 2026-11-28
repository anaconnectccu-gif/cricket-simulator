/**
 * Groq AI Cricket Intelligence Service (Non-Chatbot)
 * Powers:
 *  1. Broadcast-grade TV commentary for high-impact deliveries (wickets, sixes, milestones, death overs)
 *  2. Structured Post-Match Presentation & Turning-Point Broadcast Reports
 *  3. Live Auction Scout Verdict & Recommended Max Bid (with strict 11-slot purse-guard respect)
 *  4. Live Matchup Tactical Advisor (Batting Intent+Zone / Bowling Delivery+Field)
 *
 * Reads process.env.GROQ_API_KEY only (loaded from Render Environment or local git-ignored .env).
 * Always fails fast with deterministic local analytics so real-time clocks never stall.
 */

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const FAST_MODEL = 'openai/gpt-oss-20b';
const SMART_MODEL = 'openai/gpt-oss-120b';

const scoutCache = new Map();

export function isGroqEnabled() {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim().startsWith('gsk_'));
}

async function callGroq({ model = FAST_MODEL, messages, json = false, temperature = 0.55, maxTokens = 450, timeoutMs = 4500 }) {
  if (!isGroqEnabled()) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      reasoning_effort: 'low'
    };
    if (json) {
      body.response_format = { type: 'json_object' };
    }
    const res = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content) return null;
    if (json) {
      return JSON.parse(content);
    }
    return String(content).trim();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function formatLakhs(lakhs) {
  if (lakhs == null) return '₹0';
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2)} Cr`;
  }
  return `₹${lakhs} L`;
}

export async function enhanceBallCommentary(meta) {
  if (!isGroqEnabled()) return null;
  const venueShort = String(meta.venue || 'Stadium').split(',')[0];
  const prompt = [
    `Cricket delivery summary:`,
    `Batter: ${meta.batterName} (${meta.batterRunsAfter}* off ${meta.batterBallsAfter}b)`,
    `Bowler: ${meta.bowlerName} delivering ${meta.deliveryType}`,
    `Batting Intent: ${meta.intent}, Zone: ${meta.zone || 'Balanced'}`,
    `Outcome: ${meta.isWicket ? `WICKET (${meta.dismissalType}${meta.fielderName ? `, fielder ${meta.fielderName}` : ''})` : `${meta.runs} runs`}`,
    meta.milestoneReached ? `Milestone: ${meta.milestoneReached}!` : '',
    meta.isHatTrickBall ? `Hat-trick ball tension!` : '',
    `Team Score: ${meta.teamScore}/${meta.wickets} at ${venueShort}`,
    meta.inningsNum === 2 && meta.target ? `Target: ${meta.target}, Balls left: ${meta.ballsRemaining}` : ''
  ].filter(Boolean).join('\n');

  const line = await callGroq({
    model: FAST_MODEL,
    json: false,
    temperature: 0.72,
    maxTokens: 280,
    timeoutMs: 3200,
    messages: [
      {
        role: 'system',
        content: 'You are an IPL live TV cricket commentator. Write ONE punchy, vivid sentence (max 28 words) describing ONLY the exact delivery, player names, and numbers given. Never invent statistics or extra facts. Return plain text only.'
      },
      { role: 'user', content: prompt }
    ]
  });

  if (!line || line.length < 15 || line.length > 220) return null;
  return line.replace(/^["']|["']$/g, '').trim();
}

export async function generatePostMatchReport(matchState) {
  const inn1 = matchState.innings?.[0];
  const inn2 = matchState.innings?.[1];
  const potm = matchState.playerOfTheMatch;

  const fallback = {
    poweredBy: 'Match Analytics Engine',
    headline: matchState.resultText || 'Thrilling Finish Completed',
    turningPoint: inn2
      ? `${inn2.battingShortName} posted ${inn2.runs}/${inn2.wickets} (${inn2.oversText} ov) chasing ${inn1?.runs + 1 || 'target'} at ${String(matchState.venue || '').split(',')[0]}.`
      : 'Tight bowling through the middle overs decided the contest.',
    potmSummary: potm
      ? `${potm.fullName} (${potm.teamShort}) led all impact ratings${potm.batting ? ` with ${potm.batting}` : ''}${potm.bowling ? ` and ${potm.bowling}` : ''}.`
      : 'All-round team effort sealed the result.',
    tacticalKey: matchState.dewFactor ? 'Dew and pitch pace/spin balance shaped death-over execution.' : 'Disciplined length bowling under pressure proved decisive.'
  };

  if (!isGroqEnabled() || !inn1 || !inn2) return fallback;

  const topBat = (inn) => Object.values(inn.battersStats || {})
    .filter((b) => b.balls > 0)
    .sort((a, b) => b.runs - a.runs)
    .slice(0, 3)
    .map((b) => `${b.fullName} ${b.runs}(${b.balls})`)
    .join(', ');

  const topBowl = (inn) => Object.values(inn.bowlersStats || {})
    .filter((bw) => bw.legalBalls > 0)
    .sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)
    .slice(0, 3)
    .map((bw) => `${bw.fullName} ${bw.wickets}/${bw.runs} (${bw.overs})`)
    .join(', ');

  const summary = {
    venue: matchState.venue,
    result: matchState.resultText,
    innings1: `${inn1.battingShortName} ${inn1.runs}/${inn1.wickets} (${inn1.oversText} ov) | Bat: ${topBat(inn1)} | Bowl vs: ${topBowl(inn1)}`,
    innings2: `${inn2.battingShortName} ${inn2.runs}/${inn2.wickets} (${inn2.oversText} ov) | Bat: ${topBat(inn2)} | Bowl vs: ${topBowl(inn2)}`,
    playerOfTheMatch: potm ? `${potm.fullName} (${potm.teamShort}) Bat:${potm.batting || '—'} Bowl:${potm.bowling || '—'}` : 'N/A',
    dewActiveInChase: Boolean(inn2.dewActive)
  };

  const parsed = await callGroq({
    model: SMART_MODEL,
    json: true,
    temperature: 0.45,
    maxTokens: 520,
    timeoutMs: 5000,
    messages: [
      {
        role: 'system',
        content: 'You are a cricket broadcast analyst. Return valid JSON ONLY with keys: headline, turningPoint, potmSummary, tacticalKey. Use ONLY numbers and player names from the provided match JSON. Keep each value under 24 words.'
      },
      { role: 'user', content: JSON.stringify(summary) }
    ]
  });

  if (!parsed || !parsed.headline) return fallback;
  return {
    poweredBy: 'Groq AI Broadcast Desk',
    headline: String(parsed.headline).slice(0, 140),
    turningPoint: String(parsed.turningPoint || fallback.turningPoint).slice(0, 220),
    potmSummary: String(parsed.potmSummary || fallback.potmSummary).slice(0, 220),
    tacticalKey: String(parsed.tacticalKey || fallback.tacticalKey).slice(0, 220)
  };
}

export async function analyzeAuctionLot({ team, player, currentBid, nextBidAmount, maxAllowedBid, maxSquadSize = 11, maxOverseas = 8 }) {
  if (!team || !player) return null;

  const slotsLeft = Math.max(0, maxSquadSize - team.squad.length);
  const needWK = team.wkCount === 0 && player.isWicketkeeper;
  const needBowl = team.bowlerOptionsCount < 5 && (player.primaryRole === 'Bowler' || player.primaryRole === 'All-Rounder');
  const pitch = team.pitchProfile || { paceAssist: 1, spinAssist: 1, battingEase: 1 };
  const isSpinner = /spin|orthodox|legbreak|offbreak|googly|chinaman/i.test(player.bowlingStyle || '');
  const pitchFit = Math.min(99, Math.max(45, Math.round(
    (player.ratings?.overall || 75) * 0.75 +
    (isSpinner ? pitch.spinAssist * 16 : player.primaryRole === 'Bowler' ? pitch.paceAssist * 16 : pitch.battingEase * 16) +
    (needWK ? 10 : needBowl ? 8 : 2)
  )));

  const fairCap = Math.min(
    Math.max(0, maxAllowedBid),
    Math.round(Math.max(player.basePrice, (player.ratings?.overall || 75) * (needWK || needBowl ? 11 : 8)))
  );
  const verdict = slotsLeft === 0 || (player.isOverseas && team.overseasCount >= maxOverseas) || nextBidAmount > maxAllowedBid
    ? 'PASS'
    : nextBidAmount > fairCap * 1.15
      ? 'PASS'
      : (needWK || needBowl || (player.ratings?.overall || 0) >= 89)
        ? 'MUST SIGN'
        : nextBidAmount <= fairCap * 0.75
          ? 'STRONG BUY'
          : 'VALUE FILLER';

  const fallback = {
    poweredBy: 'Scout Engine',
    verdict,
    recommendedMaxLakhs: fairCap,
    pitchFitScore: pitchFit,
    bullets: [
      `${team.shortName} needs ${slotsLeft} slot(s) (${team.wkCount} WK, ${team.bowlerOptionsCount} bowl options, ${team.overseasCount}/${maxOverseas} OS).`,
      verdict === 'PASS'
        ? `At ${formatLakhs(nextBidAmount)}, risk exceeds ideal cap ${formatLakhs(fairCap)} within your ${formatLakhs(team.purseRemaining)} purse.`
        : `Safe bid ceiling: ${formatLakhs(fairCap)} — leaves budget for remaining slots.`
    ]
  };

  if (!isGroqEnabled()) return fallback;

  const cacheKey = `${team.franchiseId}:${player.id}:${team.squad.length}:${team.purseRemaining}:${nextBidAmount}`;
  if (scoutCache.has(cacheKey)) return scoutCache.get(cacheKey);

  const brief = {
    team: team.shortName,
    venue: team.venue,
    pitchProfile: pitch,
    squadCount: `${team.squad.length}/${maxSquadSize}`,
    overseasCount: `${team.overseasCount}/${maxOverseas}`,
    wkCount: team.wkCount,
    bowlerOptions: team.bowlerOptionsCount,
    purseRemainingLakhs: team.purseRemaining,
    maxAllowedBidLakhs: maxAllowedBid,
    player: {
      name: player.fullName,
      role: player.primaryRole,
      isWK: player.isWicketkeeper,
      isOverseas: player.isOverseas,
      battingHand: player.battingHand,
      bowlingStyle: player.bowlingStyle,
      overall: player.ratings?.overall,
      battingPower: player.ratings?.battingPower,
      bowlingSkill: player.ratings?.bowlingSkill,
      basePriceLakhs: player.basePrice
    },
    currentBidLakhs: currentBid,
    nextRequiredBidLakhs: nextBidAmount
  };

  const parsed = await callGroq({
    model: SMART_MODEL,
    json: true,
    temperature: 0.35,
    maxTokens: 480,
    timeoutMs: 4500,
    messages: [
      {
        role: 'system',
        content: 'You are an IPL Auction Analyst. Return valid JSON ONLY with keys: verdict (one of MUST SIGN, STRONG BUY, VALUE FILLER, PASS), recommendedMaxLakhs (integer >= 0 and <= maxAllowedBidLakhs), pitchFitScore (integer 40-99), bullets (array of 2 concise analytical strings citing numbers from input). Never recommend violating squad cap 11 or overseas cap.'
      },
      { role: 'user', content: JSON.stringify(brief) }
    ]
  });

  if (!parsed || !parsed.verdict || !Array.isArray(parsed.bullets)) return fallback;
  const recMax = Math.min(Math.max(0, maxAllowedBid), Math.max(0, Math.round(Number(parsed.recommendedMaxLakhs) || fairCap)));
  const clean = {
    poweredBy: 'Groq AI Scout',
    verdict: ['MUST SIGN', 'STRONG BUY', 'VALUE FILLER', 'PASS'].includes(parsed.verdict) ? parsed.verdict : verdict,
    recommendedMaxLakhs: recMax,
    pitchFitScore: Math.min(99, Math.max(40, Math.round(Number(parsed.pitchFitScore) || pitchFit))),
    bullets: parsed.bullets.slice(0, 2).map((b) => String(b).slice(0, 140))
  };

  if (scoutCache.size > 150) scoutCache.clear();
  scoutCache.set(cacheKey, clean);
  return clean;
}

export async function analyzeMatchTactics({ matchState, franchiseId, legalDeliveries = [] }) {
  const inn = matchState.innings?.[matchState.currentInningsNum - 1];
  if (!inn) return null;
  const isBatting = inn.battingTeamId === franchiseId;
  const isBowling = inn.bowlingTeamId === franchiseId;
  if (!isBatting && !isBowling) return null;

  const batTeam = inn.battingTeamId === matchState.homeTeam.franchiseId ? matchState.homeTeam : matchState.awayTeam;
  const bowlTeam = inn.bowlingTeamId === matchState.homeTeam.franchiseId ? matchState.homeTeam : matchState.awayTeam;
  const striker = inn.battersStats?.[inn.strikerId];
  const bowler = inn.bowlersStats?.[inn.currentBowlerId];
  const ballsLeft = Math.max(0, matchState.totalOvers * 6 - inn.legalBalls);
  const reqRuns = inn.inningsNum === 2 && inn.target ? Math.max(0, inn.target - inn.runs) : null;
  const rrr = reqRuns !== null && ballsLeft > 0 ? Number(((reqRuns / ballsLeft) * 6).toFixed(2)) : null;

  const validIntents = ['Defensive', 'Push & Rotate', 'Balanced', 'Attack', 'Slog'];
  const validZones = ['Balanced', 'Off Side', 'Straight', 'Leg Side'];
  const validFields = ['Attacking', 'Balanced', 'Defensive'];

  const fallbackIntent = rrr && rrr > 11.5 ? 'Slog' : inn.wickets >= 6 ? 'Push & Rotate' : inn.legalBalls < 36 ? 'Attack' : 'Balanced';
  const fallbackZone = striker?.battingHand === 'Left' ? 'Off Side' : 'Straight';
  const fallbackDel = legalDeliveries.includes('Yorker') && ballsLeft <= 24 ? 'Yorker' : (legalDeliveries[0] || 'Good Length');
  const fallbackField = inn.legalBalls < 36 ? 'Attacking' : ballsLeft <= 24 ? 'Defensive' : 'Balanced';

  const fallback = isBatting
    ? {
        poweredBy: 'Tactical Read',
        role: 'BATTING',
        suggestedIntent: fallbackIntent,
        suggestedZone: fallbackZone,
        reason: rrr ? `RRR ${rrr} with ${ballsLeft} balls left favors ${fallbackIntent}.` : `Matchup vs ${bowler?.fullName || 'bowler'} supports ${fallbackIntent}.`
      }
    : {
        poweredBy: 'Tactical Read',
        role: 'BOWLING',
        suggestedDelivery: fallbackDel,
        suggestedField: fallbackField,
        reason: `${bowler?.fullName || 'Bowler'} (${bowler?.bowlingStyle || ''}) fits ${fallbackDel} with ${fallbackField} field.`
      };

  if (!isGroqEnabled()) return fallback;

  const context = {
    roleRequested: isBatting ? 'BATTING' : 'BOWLING',
    venue: matchState.venue,
    pitch: matchState.pitchProfile,
    dewActive: Boolean(inn.dewActive),
    score: `${inn.runs}/${inn.wickets} (${inn.oversText}/${matchState.totalOvers} ov)`,
    target: inn.target,
    rrr,
    ballsLeft,
    striker: striker ? { name: striker.fullName, hand: striker.battingHand, runs: striker.runs, balls: striker.balls, sr: striker.sr, power: striker.battingPower, consistency: striker.battingConsistency } : null,
    bowler: bowler ? { name: bowler.fullName, style: bowler.bowlingStyle, economy: bowler.economy, wickets: bowler.wickets } : null,
    allowedIntents: isBatting ? validIntents : undefined,
    allowedZones: isBatting ? validZones : undefined,
    allowedDeliveries: isBowling ? legalDeliveries : undefined,
    allowedFields: isBowling ? validFields : undefined
  };

  const parsed = await callGroq({
    model: FAST_MODEL,
    json: true,
    temperature: 0.35,
    maxTokens: 380,
    timeoutMs: 3800,
    messages: [
      {
        role: 'system',
        content: isBatting
          ? 'You are a T20 cricket batting coach. Return JSON ONLY: { "suggestedIntent": one of allowedIntents, "suggestedZone": one of allowedZones, "reason": concise 1-sentence reason <= 20 words }.'
          : 'You are a T20 cricket bowling tactician. Return JSON ONLY: { "suggestedDelivery": one of allowedDeliveries, "suggestedField": one of allowedFields, "reason": concise 1-sentence reason <= 20 words }.'
      },
      { role: 'user', content: JSON.stringify(context) }
    ]
  });

  if (!parsed) return fallback;
  if (isBatting) {
    return {
      poweredBy: 'Groq AI Coach',
      role: 'BATTING',
      suggestedIntent: validIntents.includes(parsed.suggestedIntent) ? parsed.suggestedIntent : fallbackIntent,
      suggestedZone: validZones.includes(parsed.suggestedZone) ? parsed.suggestedZone : fallbackZone,
      reason: String(parsed.reason || fallback.reason).slice(0, 140)
    };
  }
  return {
    poweredBy: 'Groq AI Coach',
    role: 'BOWLING',
    suggestedDelivery: legalDeliveries.includes(parsed.suggestedDelivery) ? parsed.suggestedDelivery : fallbackDel,
    suggestedField: validFields.includes(parsed.suggestedField) ? parsed.suggestedField : fallbackField,
    reason: String(parsed.reason || fallback.reason).slice(0, 140)
  };
}
