/**
 * Complete Player Profile Schema Builder (Sections F, G, H)
 * - Deterministic skill profile generation when explicit ratings are not supplied,
 *   calibrated by player tier, role, and bowling style.
 * - Keeps actual statistics (Section G) strictly separate from simulated ratings,
 *   using null for unavailable historical attributes rather than fabricating figures.
 * - Never pre-assigns any player to an IPL franchise.
 */

export const COUNTRY_CODES = {
  India: 'IND',
  Australia: 'AUS',
  England: 'ENG',
  'South Africa': 'RSA',
  'New Zealand': 'NZ',
  Pakistan: 'PAK',
  'West Indies': 'WI',
  'Sri Lanka': 'SL',
  Bangladesh: 'BAN',
  Afghanistan: 'AFG',
  Ireland: 'IRE',
  Zimbabwe: 'ZIM',
  Netherlands: 'NED',
  Scotland: 'SCO',
  Nepal: 'NEP',
  'United States': 'USA',
  'United Arab Emirates': 'UAE',
  Canada: 'CAN',
  Namibia: 'NAM',
  Oman: 'OMA',
  'Papua New Guinea': 'PNG',
  'Hong Kong': 'HKG',
  Jersey: 'JER',
  Uganda: 'UGA',
  Kenya: 'KEN',
  Italy: 'ITA',
  Germany: 'GER',
  Japan: 'JPN'
};

export const ASSOCIATE_COUNTRIES = new Set([
  'Netherlands', 'Scotland', 'Nepal', 'United States', 'United Arab Emirates',
  'Canada', 'Namibia', 'Oman', 'Papua New Guinea', 'Hong Kong', 'Jersey',
  'Uganda', 'Kenya', 'Italy', 'Germany', 'Japan'
]);

const KNOWN_NATIONALITIES_2026 = {
  'Aiden Markram': 'South Africa',
  'Akeal Hosein': 'West Indies',
  'Azmatullah Omarzai': 'Afghanistan',
  'Ben Duckett': 'England',
  'Ben Dwarshuis': 'Australia',
  'Blessing Muzarabani': 'Zimbabwe',
  'Brydon Carse': 'England',
  'Cameron Green': 'Australia',
  'Connor Esterhuizen': 'South Africa',
  'Cooper Connolly': 'Australia',
  'Corbin Bosch': 'South Africa',
  'Dasun Shanaka': 'Sri Lanka',
  'David Miller': 'South Africa',
  'David Payne': 'England',
  'Dewald Brevis': 'South Africa',
  'Dian Forrester': 'South Africa',
  'Dilshan Madushanka': 'Sri Lanka',
  'Donovan Ferreira': 'South Africa',
  'Eshan Malinga': 'Sri Lanka',
  'Finn Allen': 'New Zealand',
  'George Linde': 'South Africa',
  'Glenn Phillips': 'New Zealand',
  'Heinrich Klaasen': 'South Africa',
  'Jacob Bethell': 'England',
  'Jacob Duffy': 'New Zealand',
  'Jamie Overton': 'England',
  'Jason Holder': 'West Indies',
  'Jofra Archer': 'England',
  'Jordan Cox': 'England',
  'Jos Buttler': 'England',
  'Josh Hazlewood': 'Australia',
  'Josh Inglis': 'Australia',
  'Kagiso Rabada': 'South Africa',
  'Kamindu Mendis': 'Sri Lanka',
  'Keshav Maharaj': 'South Africa',
  'Kwena Maphaka': 'South Africa',
  'Kyle Jamieson': 'New Zealand',
  'Lhuan dre Pretorius': 'South Africa',
  'Liam Livingstone': 'England',
  'Lockie Ferguson': 'New Zealand',
  'Luke Wood': 'England',
  'Lungisani Ngidi': 'South Africa',
  'Marco Jansen': 'South Africa',
  'Marcus Stoinis': 'Australia',
  'Matt Henry': 'New Zealand',
  'Matthew Short': 'Australia',
  'Mitchell Marsh': 'Australia',
  'Mitchell Owen': 'Australia',
  'Mitchell Santner': 'New Zealand',
  'Mitchell Starc': 'Australia',
  'Nandre Burger': 'South Africa',
  'Nicholas Pooran': 'West Indies',
  'Noor Ahmad': 'Afghanistan',
  'Nuwan Thushara': 'Sri Lanka',
  'Pat Cummins': 'Australia',
  'Pathum Nissanka': 'Sri Lanka',
  'Phil Salt': 'England',
  'Quinton De Kock': 'South Africa',
  'Rashid Khan': 'Afghanistan',
  'Rehan Ahmed': 'England',
  'Richard Gleeson': 'England',
  'Romario Shepherd': 'West Indies',
  'Rovman Powell': 'West Indies',
  'Ryan Rickelton': 'South Africa',
  'Sherfane Rutherford': 'West Indies',
  'Sunil Narine': 'West Indies',
  'Tim David': 'Australia',
  'Tim Seifert': 'New Zealand',
  'Tom Banton': 'England',
  'Travis Head': 'Australia',
  'Tristan Stubbs': 'South Africa',
  'Will Jacks': 'England',
  'Xavier Bartlett': 'Australia',
  'Zakary Foulkes': 'New Zealand'
};

const KNOWN_TIER_OVERRIDES = {
  'Virat Kohli': 96, 'Jasprit Bumrah': 97, 'Rohit Sharma': 93, 'Surya Kumar Yadav': 95,
  'Hardik Pandya': 93, 'Rashid Khan': 95, 'Pat Cummins': 94, 'Mitchell Starc': 93,
  'Josh Hazlewood': 93, 'Jos Buttler': 94, 'Heinrich Klaasen': 94, 'Nicholas Pooran': 94,
  'Travis Head': 94, 'Shubman Gill': 92, 'Yashasvi Jaiswal': 92, 'Rishabh Pant': 92,
  'KL Rahul': 91, 'Sanju Samson': 91, 'Sunil Narine': 93, 'Ravindra Jadeja': 91,
  'Axar Patel': 90, 'Kuldeep Yadav': 92, 'Arshdeep Singh': 91, 'Mohammed Siraj': 90,
  'Mohammad Shami': 91, 'Trent Boult': 92, 'Kagiso Rabada': 92, 'Jofra Archer': 91,
  'Phil Salt': 90, 'Cameron Green': 90, 'Liam Livingstone': 89, 'Marco Jansen': 90,
  'Abhishek Sharma': 90, 'N. Tilak Varma': 90, 'Shreyas Iyer': 91, 'Ruturaj Gaikwad': 90,
  'Varun Chakaravarthy': 91, 'Yuzvendra Chahal': 90, 'MS Dhoni': 88, 'Ben Stokes': 91,
  'Rachin Ravindra': 89, 'Wanindu Hasaranga': 90, 'Matheesha Pathirana': 90,
  'Quinton De Kock': 90, 'David Miller': 89, 'Bhuvneshwar Kumar': 88, 'Marcus Stoinis': 89,
  'Mitchell Marsh': 89, 'Rinku Singh': 89, 'Shivam Dube': 88, 'Noor Ahmad': 89,
  'Sai Sudharsan': 89, 'Dhruv Jurel': 87, 'Ishan Kishan': 89, 'Nitish Kumar Reddy': 87,
  'Prasidh Krishna': 88, 'T. Natarajan': 87, 'Ravi Bishnoi': 88, 'Will Jacks': 88,
  'Glenn Phillips': 88, 'Tristan Stubbs': 89, 'Aiden Markram': 89, 'Harshal Patel': 87
};

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function clamp(v, min = 25, max = 99) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function normalizeRole(rawRole) {
  const r = String(rawRole || '').toLowerCase();
  if (r.includes('wicket') || r.includes('wk')) return 'Wicketkeeper-Batter';
  if (r.includes('all')) return 'All-Rounder';
  if (r.includes('bowl')) return 'Bowler';
  if (r.includes('bat')) return 'Batter';
  if (r.includes('verification') || r.includes('unknown')) return 'Needs verification';
  return 'Batter';
}

export function parseReportedBasePriceLakhs(text, tier) {
  const s = String(text || '').trim().toLowerCase();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const cr = Number(s);
    if (cr > 0) return Math.round(cr * 100);
  }
  if (s.includes('2 crore')) return 200;
  if (s.includes('1.5 crore')) return 150;
  if (s.includes('1.25 crore')) return 125;
  if (s.includes('1 crore')) return 100;
  if (s.includes('75 lakh')) return 75;
  if (s.includes('50 lakh')) return 50;
  if (s.includes('30 lakh')) return 30;
  if (tier >= 92) return 200;
  if (tier >= 87) return 150;
  if (tier >= 82) return 100;
  if (tier >= 76) return 75;
  if (tier >= 70) return 50;
  return 30;
}

export function inferCountry(name, explicitCountry) {
  if (explicitCountry && explicitCountry.trim()) return explicitCountry.trim();
  if (KNOWN_NATIONALITIES_2026[name]) return KNOWN_NATIONALITIES_2026[name];
  return 'India';
}

function inferBowlingStyle(name, role, seed) {
  if (role === 'Wicketkeeper-Batter') return 'None';
  const styles = ['Right-Arm Fast', 'Right-Arm Medium-Fast', 'Left-Arm Fast-Medium', 'Right-Arm Off-Spin', 'Right-Arm Leg-Spin', 'Left-Arm Orthodox', 'Left-Arm Wrist-Spin'];
  const n = name.toLowerCase();
  if (n.includes('bumrah') || n.includes('archer') || n.includes('nortje') || n.includes('starc') || n.includes('boult') || n.includes('siraj') || n.includes('shami') || n.includes('arshdeep') || n.includes('cummins') || n.includes('rabada') || n.includes('hazlewood') || n.includes('pathirana') || n.includes('akram') || n.includes('steyn') || n.includes('malinga') || n.includes('mcgrath') || n.includes('akhtar')) {
    return n.includes('starc') || n.includes('boult') || n.includes('arshdeep') || n.includes('akram') || n.includes('zaheer') ? 'Left-Arm Fast' : 'Right-Arm Fast';
  }
  if (n.includes('rashid') || n.includes('chahal') || n.includes('bishnoi') || n.includes('warne') || n.includes('hasaranga') || n.includes('zampa') || n.includes('kumble')) {
    return 'Right-Arm Leg-Spin';
  }
  if (n.includes('jadeja') || n.includes('axar') || n.includes('santner') || n.includes('krunal') || n.includes('maharaj') || n.includes('brar') || n.includes('shakib')) {
    return 'Left-Arm Orthodox';
  }
  if (n.includes('narine') || n.includes('varun') || n.includes('sundar') || n.includes('murali') || n.includes('ashwin') || n.includes('nabi') || n.includes('mujeeb') || n.includes('theekshana') || n.includes('harbhajan')) {
    return 'Right-Arm Off-Spin';
  }
  if (n.includes('kuldeep') || n.includes('noor')) return 'Left-Arm Wrist-Spin';
  if (role === 'Batter') return seed % 3 === 0 ? 'Right-Arm Off-Spin' : 'Right-Arm Medium';
  return styles[seed % styles.length];
}

export function buildCompletePlayer(input) {
  const fullName = input.fullName.trim();
  const seed = hashStr(fullName + '|' + (input.nationality || ''));
  const normalizedRole = normalizeRole(input.primaryRole);
  const effectiveRole = normalizedRole === 'Needs verification' ? 'All-Rounder' : normalizedRole;
  const nationality = inferCountry(fullName, input.nationality);
  const countryCode = COUNTRY_CODES[nationality] || nationality.slice(0, 3).toUpperCase();
  const isIndian = nationality === 'India';
  const isAssociate = ASSOCIATE_COUNTRIES.has(nationality);

  const tier = input.tier || KNOWN_TIER_OVERRIDES[fullName] || (isAssociate ? 66 + (seed % 14) : 70 + (seed % 16));
  const isLegend = Boolean(input.isLegend);
  const status = input.status || (isLegend ? 'Retired' : 'Active');
  const isWK = normalizedRole === 'Wicketkeeper-Batter' || Boolean(input.isWicketkeeper);
  const bowlingStyle = input.bowlingStyle || inferBowlingStyle(fullName, effectiveRole, seed);
  const bowlLower = bowlingStyle.toLowerCase();
  const isSpinner =
    bowlLower.includes('spin') ||
    bowlLower.includes('orthodox') ||
    bowlLower.includes('legbreak') ||
    bowlLower.includes('offbreak') ||
    bowlLower.includes('googly') ||
    bowlLower.includes('chinaman');
  const isPacer = !isSpinner && bowlingStyle !== 'None';

  const batBias = effectiveRole === 'Batter' || isWK ? 10 : effectiveRole === 'All-Rounder' ? 4 : -28;
  const bowlBias = effectiveRole === 'Bowler' ? 12 : effectiveRole === 'All-Rounder' ? 3 : -36;
  const v = (offset, base, bias) => clamp(base + bias + ((seed >> offset) % 9) - 4);

  const battingSkills = {
    power: v(1, tier, batBias),
    timing: v(2, tier, batBias),
    consistency: v(3, tier - 2, batBias),
    technique: v(4, tier - 1, batBias),
    strikeRotation: v(5, tier, batBias),
    boundaryHitting: v(6, tier, batBias),
    sixHitting: v(7, tier - 1, batBias),
    paceHandling: v(8, tier, batBias),
    spinHandling: v(9, tier, batBias),
    defensiveAbility: v(10, tier - 4, batBias),
    aggression: v(11, tier + 2, batBias),
    finishing: v(12, tier - 2, batBias),
    powerplay: v(13, tier, batBias),
    middleOver: v(14, tier, batBias),
    deathOver: v(15, tier - 1, batBias)
  };

  const bowlingSkills = {
    pace: isPacer ? v(16, tier, bowlBias) : isSpinner ? 42 : 30,
    swing: isPacer ? v(17, tier - 2, bowlBias) : 28,
    seam: isPacer ? v(18, tier - 1, bowlBias) : 28,
    spin: isSpinner ? v(19, tier + 2, bowlBias) : 30,
    accuracy: v(20, tier, bowlBias),
    control: v(21, tier, bowlBias),
    yorker: isPacer ? v(22, tier - 3, bowlBias) : v(22, tier - 8, bowlBias),
    bouncer: isPacer ? v(23, tier - 2, bowlBias) : 25,
    slowerBalls: v(24, tier - 2, bowlBias),
    variation: v(25, tier, bowlBias),
    economy: v(26, tier - 1, bowlBias),
    wicketTaking: v(27, tier + 1, bowlBias),
    powerplay: v(28, tier - 1, bowlBias),
    middleOver: v(29, tier, bowlBias),
    deathOver: v(30, tier - 2, bowlBias)
  };

  const fieldingSkills = {
    catching: v(3, tier - 4, 0),
    reflexes: v(5, tier - 3, isWK ? 8 : 0),
    groundFielding: v(7, tier - 4, 0),
    throwingAccuracy: v(9, tier - 5, 0),
    throwingPower: v(11, tier - 4, 0),
    athleticism: v(13, tier - 3, 0)
  };

  const otherSkills = {
    stamina: v(2, tier - 2, 0),
    pressureHandling: v(4, tier - 2, 0),
    matchAwareness: v(6, tier - 1, 0),
    clutchPerformance: v(8, tier - 2, 0),
    leadership: v(10, tier - 6, 0),
    consistencyUnderPressure: v(12, tier - 2, 0),
    wkTechnique: isWK ? v(14, tier, 2) : 25,
    wkReflexes: isWK ? v(15, tier + 1, 2) : 25
  };

  // Compact gameplay ratings for fast match engine & UI badges
  const battingPower = Math.round((battingSkills.power + battingSkills.sixHitting + battingSkills.boundaryHitting) / 3);
  const battingConsistency = Math.round((battingSkills.consistency + battingSkills.technique + battingSkills.strikeRotation) / 3);
  const bowlingSkill = effectiveRole === 'Batter' || isWK
    ? 32
    : Math.round((bowlingSkills.wicketTaking + (isSpinner ? bowlingSkills.spin : bowlingSkills.pace) + bowlingSkills.variation) / 3);
  const bowlingEconomy = effectiveRole === 'Batter' || isWK
    ? 35
    : Math.round((bowlingSkills.economy + bowlingSkills.control + bowlingSkills.accuracy) / 3);
  const wicketTaking = effectiveRole === 'Batter' || isWK ? 28 : bowlingSkills.wicketTaking;
  const clutchFielding = Math.round((fieldingSkills.catching + otherSkills.clutchPerformance + otherSkills.pressureHandling) / 3);

  const basePrice = input.basePriceLakhs || parseReportedBasePriceLakhs(input.reportedBasePrice, tier);

  let auctionSet = 'Uncapped Indian Talent';
  if (isLegend) {
    auctionSet = 'Cricket Legends';
  } else if (tier >= 90) {
    auctionSet = 'Marquee';
  } else if (isWK) {
    auctionSet = 'Wicketkeepers';
  } else if (effectiveRole === 'All-Rounder') {
    auctionSet = 'All-Rounders';
  } else if (effectiveRole === 'Bowler') {
    auctionSet = basePrice >= 75 || tier >= 80 ? 'Capped Bowlers' : 'Uncapped Indian Talent';
  } else if (effectiveRole === 'Batter') {
    auctionSet = basePrice >= 75 || tier >= 80 ? 'Capped Batters' : 'Uncapped Indian Talent';
  }
  if (!isIndian && auctionSet === 'Uncapped Indian Talent') {
    auctionSet = isAssociate ? 'Associate & Emerging' : 'Capped Batters';
  }

  const preferredPos = effectiveRole === 'Bowler' ? 9 : isWK ? 4 : effectiveRole === 'All-Rounder' ? 6 : (seed % 3) + 1;

  return {
    // F. Identity
    id: input.id || `ply_${countryCode.toLowerCase()}_${seed.toString(36)}`,
    fullName,
    alternateNames: input.alternateNames || [],
    dob: input.dob ?? null,
    age: input.age ?? null,
    nationality,
    countryCode,
    isIndian,
    isOverseas: !isIndian,
    isAssociate,
    domesticAssociation: input.domesticAssociation ?? (isIndian ? 'Indian Domestic / State Association' : null),
    status,

    // F. Cricket Profile
    primaryRole: normalizedRole,
    secondaryRole: input.secondaryRole ?? (effectiveRole === 'All-Rounder' ? (isSpinner ? 'Spin Bowler' : 'Pace Bowler') : null),
    preferredBattingPos: preferredPos,
    battingHand: input.battingHand
      ? (String(input.battingHand).toLowerCase().includes('left') ? 'Left' : 'Right')
      : (seed % 4 === 0 ? 'Left' : 'Right'),
    bowlingHand: bowlingStyle === 'None' ? null : (bowlingStyle.includes('Left') ? 'Left' : 'Right'),
    bowlingStyle,
    isWicketkeeper: isWK,
    allRounderSpec: effectiveRole === 'All-Rounder' ? (isSpinner ? 'Batting / Spin' : 'Pace All-Rounder') : null,
    specialistAbilities: input.specialistAbilities || (
      tier >= 90 ? ['Match Winner', isPacer ? 'Death Specialist' : isSpinner ? 'Middle-Over Enforcer' : '360° Shotmaker'] : []
    ),

    // F. Detailed Skill Ratings (1-100)
    battingSkills,
    bowlingSkills,
    fieldingSkills,
    otherSkills,

    // Summary Match Engine Ratings
    ratings: {
      overall: tier,
      battingPower,
      battingConsistency,
      bowlingSkill,
      bowlingEconomy,
      wicketTaking,
      clutchFielding
    },

    // G. Performance Data (kept strictly separate; null when not imported from verified record)
    stats: input.stats || {
      test: null,
      odi: null,
      t20i: null,
      firstClass: null,
      listA: null,
      domesticT20: null,
      ipl: null
    },

    // H. Auction Configuration (NEVER pre-assigned to any IPL franchise)
    franchiseId: null,
    currentOwner: null,
    squadMembership: null,
    auctionEligibility: input.auctionEligibility || 'Eligible',
    basePrice, // in ₹ Lakhs (e.g., 200 = ₹2 Cr)
    reportedBasePrice: input.reportedBasePrice || null,
    auctionCategory: auctionSet,
    auctionSet,

    // I & J. Provenance & Collections
    collections: input.collections || ['All Players'],
    sourceUrl: input.sourceUrl || null,
    coverage: input.coverage || null,
    roleCheck: input.roleCheck || null,
    needsVerification: normalizedRole === 'Needs verification',
    isLegend,
    isCustom: Boolean(input.isCustom),
    importDate: input.importDate || '2026-11-28'
  };
}
