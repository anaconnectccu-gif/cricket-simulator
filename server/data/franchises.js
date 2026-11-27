/**
 * All 10 official IPL Franchises with Indian State identity, brand colors,
 * home venues, and realistic pitch/ground physics profiles that affect
 * match simulation probabilities, plus Custom State Team presets.
 */

export const IPL_FRANCHISES = [
  {
    id: 'CSK',
    name: 'Chennai Super Kings',
    shortName: 'CSK',
    state: 'Tamil Nadu',
    venue: 'M. A. Chidambaram Stadium, Chennai',
    pitchSummary: 'Spin-friendly, grippy surface',
    primaryColor: '#F9CD05',
    secondaryColor: '#1D4ED8',
    accentGlow: 'rgba(249, 205, 5, 0.25)',
    pitchProfile: {
      battingEase: 0.94,
      paceAssist: 0.92,
      spinAssist: 1.24,
      bounce: 0.88,
      boundarySize: 1.02,
      outfieldSpeed: 0.96,
      parScore20: 168
    }
  },
  {
    id: 'MI',
    name: 'Mumbai Indians',
    shortName: 'MI',
    state: 'Maharashtra',
    venue: 'Wankhede Stadium, Mumbai',
    pitchSummary: 'Batting-friendly, true pace bounce',
    primaryColor: '#006CB7',
    secondaryColor: '#D1AB3E',
    accentGlow: 'rgba(0, 108, 183, 0.3)',
    pitchProfile: {
      battingEase: 1.12,
      paceAssist: 1.08,
      spinAssist: 0.88,
      bounce: 1.16,
      boundarySize: 0.92,
      outfieldSpeed: 1.12,
      parScore20: 192
    }
  },
  {
    id: 'RCB',
    name: 'Royal Challengers Bengaluru',
    shortName: 'RCB',
    state: 'Karnataka',
    venue: 'M. Chinnaswamy Stadium, Bengaluru',
    pitchSummary: 'High-scoring batting paradise',
    primaryColor: '#EC1C24',
    secondaryColor: '#D4AF37',
    accentGlow: 'rgba(236, 28, 36, 0.28)',
    pitchProfile: {
      battingEase: 1.22,
      paceAssist: 0.96,
      spinAssist: 0.84,
      bounce: 1.06,
      boundarySize: 0.84,
      outfieldSpeed: 1.16,
      parScore20: 204
    }
  },
  {
    id: 'KKR',
    name: 'Kolkata Knight Riders',
    shortName: 'KKR',
    state: 'West Bengal',
    venue: 'Eden Gardens, Kolkata',
    pitchSummary: 'Balanced, lightning-fast outfield',
    primaryColor: '#8B5CF6',
    secondaryColor: '#F59E0B',
    accentGlow: 'rgba(139, 92, 246, 0.28)',
    pitchProfile: {
      battingEase: 1.07,
      paceAssist: 1.03,
      spinAssist: 1.02,
      bounce: 1.04,
      boundarySize: 0.96,
      outfieldSpeed: 1.15,
      parScore20: 184
    }
  },
  {
    id: 'SRH',
    name: 'Sunrisers Hyderabad',
    shortName: 'SRH',
    state: 'Telangana',
    venue: 'Rajiv Gandhi International Stadium, Hyderabad',
    pitchSummary: 'Flat batting deck, high run-rate',
    primaryColor: '#F97316',
    secondaryColor: '#1E293B',
    accentGlow: 'rgba(249, 115, 22, 0.28)',
    pitchProfile: {
      battingEase: 1.18,
      paceAssist: 0.95,
      spinAssist: 0.92,
      bounce: 1.02,
      boundarySize: 0.94,
      outfieldSpeed: 1.12,
      parScore20: 196
    }
  },
  {
    id: 'DC',
    name: 'Delhi Capitals',
    shortName: 'DC',
    state: 'Delhi',
    venue: 'Arun Jaitley Stadium, Delhi',
    pitchSummary: 'Batting-friendly, short square boundaries',
    primaryColor: '#2563EB',
    secondaryColor: '#EF4444',
    accentGlow: 'rgba(37, 99, 235, 0.28)',
    pitchProfile: {
      battingEase: 1.13,
      paceAssist: 0.94,
      spinAssist: 1.05,
      bounce: 0.96,
      boundarySize: 0.87,
      outfieldSpeed: 1.08,
      parScore20: 190
    }
  },
  {
    id: 'RR',
    name: 'Rajasthan Royals',
    shortName: 'RR',
    state: 'Rajasthan',
    venue: 'Sawai Mansingh Stadium, Jaipur',
    pitchSummary: 'Balanced surface, large boundaries',
    primaryColor: '#EC4899',
    secondaryColor: '#1D4ED8',
    accentGlow: 'rgba(236, 72, 153, 0.28)',
    pitchProfile: {
      battingEase: 1.01,
      paceAssist: 1.0,
      spinAssist: 1.06,
      bounce: 1.0,
      boundarySize: 1.12,
      outfieldSpeed: 1.02,
      parScore20: 175
    }
  },
  {
    id: 'GT',
    name: 'Gujarat Titans',
    shortName: 'GT',
    state: 'Gujarat',
    venue: 'Narendra Modi Stadium, Ahmedabad',
    pitchSummary: 'True bounce, balanced pace & batting',
    primaryColor: '#38BDF8',
    secondaryColor: '#D4AF37',
    accentGlow: 'rgba(56, 189, 248, 0.25)',
    pitchProfile: {
      battingEase: 1.06,
      paceAssist: 1.07,
      spinAssist: 0.98,
      bounce: 1.12,
      boundarySize: 1.06,
      outfieldSpeed: 1.08,
      parScore20: 182
    }
  },
  {
    id: 'LSG',
    name: 'Lucknow Super Giants',
    shortName: 'LSG',
    state: 'Uttar Pradesh',
    venue: 'Ekana Cricket Stadium, Lucknow',
    pitchSummary: 'Slow, two-paced, bowler-friendly',
    primaryColor: '#06B6D4',
    secondaryColor: '#F97316',
    accentGlow: 'rgba(6, 182, 212, 0.25)',
    pitchProfile: {
      battingEase: 0.88,
      paceAssist: 1.06,
      spinAssist: 1.18,
      bounce: 0.86,
      boundarySize: 1.08,
      outfieldSpeed: 0.94,
      parScore20: 162
    }
  },
  {
    id: 'PBKS',
    name: 'Punjab Kings',
    shortName: 'PBKS',
    state: 'Punjab',
    venue: 'Maharaja Yadavindra Singh Stadium, Mullanpur / Dharamshala',
    pitchSummary: 'Pace, carry & early seam movement',
    primaryColor: '#EF4444',
    secondaryColor: '#CBD5E1',
    accentGlow: 'rgba(239, 68, 68, 0.28)',
    pitchProfile: {
      battingEase: 1.0,
      paceAssist: 1.2,
      spinAssist: 0.86,
      bounce: 1.18,
      boundarySize: 1.02,
      outfieldSpeed: 1.06,
      parScore20: 176
    }
  }
];

export const CUSTOM_STATE_PRESETS = [
  {
    state: 'Kerala',
    defaultName: 'Kerala Tuskers',
    shortName: 'KER',
    venue: 'Greenfield International Stadium, Thiruvananthapuram',
    pitchSummary: 'Balanced coastal track with late swing',
    primaryColor: '#10B981',
    secondaryColor: '#FACC15',
    pitchProfile: { battingEase: 1.0, paceAssist: 1.08, spinAssist: 1.04, bounce: 1.0, boundarySize: 1.04, outfieldSpeed: 1.0, parScore20: 174 }
  },
  {
    state: 'Bihar',
    defaultName: 'Bihar Royals',
    shortName: 'BIH',
    venue: 'Moin-ul-Haq Stadium, Patna',
    pitchSummary: 'Low bounce, spin & cutter friendly',
    primaryColor: '#F59E0B',
    secondaryColor: '#7C3AED',
    pitchProfile: { battingEase: 0.93, paceAssist: 0.95, spinAssist: 1.16, bounce: 0.88, boundarySize: 1.0, outfieldSpeed: 0.97, parScore20: 166 }
  },
  {
    state: 'Odisha',
    defaultName: 'Odisha Strikers',
    shortName: 'ODI',
    venue: 'Barabati Stadium, Cuttack',
    pitchSummary: 'Good batting track with true carry',
    primaryColor: '#14B8A6',
    secondaryColor: '#F97316',
    pitchProfile: { battingEase: 1.05, paceAssist: 1.02, spinAssist: 1.0, bounce: 1.03, boundarySize: 0.98, outfieldSpeed: 1.04, parScore20: 180 }
  },
  {
    state: 'Assam',
    defaultName: 'Assam Rhinos',
    shortName: 'ASM',
    venue: 'Barsapara Cricket Stadium, Guwahati',
    pitchSummary: 'High-scoring, fast outfield, dew factor',
    primaryColor: '#22C55E',
    secondaryColor: '#0F172A',
    pitchProfile: { battingEase: 1.15, paceAssist: 0.98, spinAssist: 0.94, bounce: 1.04, boundarySize: 0.93, outfieldSpeed: 1.12, parScore20: 193 }
  },
  {
    state: 'Madhya Pradesh',
    defaultName: 'MP Panthers',
    shortName: 'MP',
    venue: 'Holkar Cricket Stadium, Indore',
    pitchSummary: 'Batting paradise, short boundaries',
    primaryColor: '#E11D48',
    secondaryColor: '#FBBF24',
    pitchProfile: { battingEase: 1.2, paceAssist: 0.94, spinAssist: 0.9, bounce: 1.05, boundarySize: 0.85, outfieldSpeed: 1.14, parScore20: 201 }
  },
  {
    state: 'Jharkhand',
    defaultName: 'Jharkhand Giants',
    shortName: 'JHK',
    venue: 'JSCA International Stadium, Ranchi',
    pitchSummary: 'Balanced, assists spinners in middle overs',
    primaryColor: '#6366F1',
    secondaryColor: '#FDE047',
    pitchProfile: { battingEase: 1.0, paceAssist: 1.02, spinAssist: 1.1, bounce: 0.98, boundarySize: 1.03, outfieldSpeed: 1.02, parScore20: 174 }
  },
  {
    state: 'Himachal Pradesh',
    defaultName: 'Himachal Eagles',
    shortName: 'HP',
    venue: 'HPCA Stadium, Dharamshala',
    pitchSummary: 'Mountain air, sharp seam & bounce',
    primaryColor: '#0EA5E9',
    secondaryColor: '#F8FAFC',
    pitchProfile: { battingEase: 1.04, paceAssist: 1.22, spinAssist: 0.85, bounce: 1.2, boundarySize: 0.95, outfieldSpeed: 1.09, parScore20: 181 }
  },
  {
    state: 'Goa',
    defaultName: 'Goa Mariners',
    shortName: 'GOA',
    venue: 'GCA Academy Ground, Porvorim',
    pitchSummary: 'Breezy swing & sporting track',
    primaryColor: '#0284C7',
    secondaryColor: '#FB923C',
    pitchProfile: { battingEase: 1.02, paceAssist: 1.1, spinAssist: 1.0, bounce: 1.0, boundarySize: 0.98, outfieldSpeed: 1.02, parScore20: 176 }
  },
  {
    state: 'Vidarbha',
    defaultName: 'Vidarbha Warriors',
    shortName: 'VID',
    venue: 'VCA Stadium, Jamtha, Nagpur',
    pitchSummary: 'Large boundaries, spin-friendly grip',
    primaryColor: '#A855F7',
    secondaryColor: '#FACC15',
    pitchProfile: { battingEase: 0.96, paceAssist: 0.98, spinAssist: 1.15, bounce: 0.95, boundarySize: 1.12, outfieldSpeed: 1.0, parScore20: 169 }
  },
  {
    state: 'Saurashtra',
    defaultName: 'Saurashtra Lions',
    shortName: 'SAU',
    venue: 'Niranjan Shah Stadium, Rajkot',
    pitchSummary: 'Flat batting deck, high scoring',
    primaryColor: '#EA580C',
    secondaryColor: '#FEF08A',
    pitchProfile: { battingEase: 1.14, paceAssist: 0.96, spinAssist: 0.96, bounce: 1.04, boundarySize: 0.95, outfieldSpeed: 1.08, parScore20: 190 }
  }
];
