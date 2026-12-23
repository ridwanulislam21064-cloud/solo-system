/**
 * 10-Tier Rank Evolution Definitions
 * Defines exact level ranges, jobs, titles, color palettes, stat bonus tiers,
 * SVG ornament types, and lightweight 2D canvas particle profiles.
 */
export const RANKS = [
  {
    tier: 0,
    key: 'e',
    code: 'E',
    label: 'E-RANK',
    fullName: 'E-Rank',
    minLevel: 1,
    maxLevel: 9,
    job: 'None',
    defaultTitle: 'Weakest Hunter',
    statBonusBase: 0,
    ornamentType: 'rivets',
    particleProfile: 'dust',
    palette: {
      primary: '#c86428',
      secondary: '#8b4513',
      accent: '#e09145',
      bgTop: '#120d0a',
      bgBottom: '#070504',
      particle: 'rgba(205, 130, 70, 0.45)'
    }
  },
  {
    tier: 1,
    key: 'd',
    code: 'D',
    label: 'D-RANK',
    fullName: 'D-Rank',
    minLevel: 10,
    maxLevel: 19,
    job: 'Fighter',
    defaultTitle: 'Dungeon Survivor',
    statBonusBase: 2,
    ornamentType: 'steel',
    particleProfile: 'sparks',
    palette: {
      primary: '#6d94bd',
      secondary: '#3c5675',
      accent: '#9fc5eb',
      bgTop: '#0b1018',
      bgBottom: '#05080d',
      particle: 'rgba(130, 175, 220, 0.5)'
    }
  },
  {
    tier: 2,
    key: 'c',
    code: 'C',
    label: 'C-RANK',
    fullName: 'C-Rank',
    minLevel: 20,
    maxLevel: 34,
    job: 'Assassin',
    defaultTitle: 'Wolf Slayer',
    statBonusBase: 4,
    ornamentType: 'tech',
    particleProfile: 'data_motes',
    palette: {
      primary: '#22d3ee',
      secondary: '#0e7490',
      accent: '#67e8f9',
      bgTop: '#06151c',
      bgBottom: '#030a0f',
      particle: 'rgba(34, 211, 238, 0.55)'
    }
  },
  {
    tier: 3,
    key: 'b',
    code: 'B',
    label: 'B-RANK',
    fullName: 'B-Rank',
    minLevel: 35,
    maxLevel: 49,
    job: 'Shadow Mage',
    defaultTitle: 'Raid Veteran',
    statBonusBase: 7,
    ornamentType: 'cobalt',
    particleProfile: 'mana_sparks',
    palette: {
      primary: '#3b82f6',
      secondary: '#1d4ed8',
      accent: '#93c5fd',
      bgTop: '#061024',
      bgBottom: '#030814',
      particle: 'rgba(96, 165, 250, 0.6)'
    }
  },
  {
    tier: 4,
    key: 'a',
    code: 'A',
    label: 'A-RANK',
    fullName: 'A-Rank',
    minLevel: 50,
    maxLevel: 69,
    job: 'Necromancer',
    defaultTitle: 'Demon Hunter',
    statBonusBase: 11,
    ornamentType: 'indigo',
    particleProfile: 'energy_wisps',
    palette: {
      primary: '#6366f1',
      secondary: '#38bdf8',
      accent: '#a5b4fc',
      bgTop: '#090c26',
      bgBottom: '#040614',
      particle: 'rgba(129, 140, 248, 0.65)'
    }
  },
  {
    tier: 5,
    key: 's',
    code: 'S',
    label: 'S-RANK',
    fullName: 'S-Rank',
    minLevel: 70,
    maxLevel: 99,
    job: 'Shadow Awakening',
    defaultTitle: 'One Who Overcame Adversity',
    statBonusBase: 16,
    ornamentType: 's_razor',
    particleProfile: 'crackling_arcs',
    palette: {
      primary: '#00e5ff',
      secondary: '#a855f7',
      accent: '#ec4899',
      bgTop: '#050c1f',
      bgBottom: '#140522',
      particle: 'rgba(0, 229, 255, 0.72)'
    }
  },
  {
    tier: 6,
    key: '7star',
    code: '7★',
    label: '7-STAR',
    fullName: '7-Star',
    minLevel: 100,
    maxLevel: 129,
    job: 'National Level Hunter',
    defaultTitle: 'Seven-Star Sovereign',
    statBonusBase: 23,
    ornamentType: 'seven_star',
    particleProfile: 'starlight',
    palette: {
      primary: '#facc15',
      secondary: '#e2e8f0',
      accent: '#fef08a',
      bgTop: '#171206',
      bgBottom: '#090704',
      particle: 'rgba(250, 204, 21, 0.72)'
    }
  },
  {
    tier: 7,
    key: 'monarch',
    code: 'M',
    label: 'MONARCH',
    fullName: 'Monarch',
    minLevel: 130,
    maxLevel: 169,
    job: 'Shadow Monarch',
    defaultTitle: 'King of the Dead',
    statBonusBase: 32,
    ornamentType: 'monarch_sigil',
    particleProfile: 'shadow_smoke',
    palette: {
      primary: '#a855f7',
      secondary: '#581c87',
      accent: '#d8b4fe',
      bgTop: '#0d0518',
      bgBottom: '#040108',
      particle: 'rgba(168, 85, 247, 0.75)'
    }
  },
  {
    tier: 8,
    key: 'ruler',
    code: 'R',
    label: 'RULER',
    fullName: 'Ruler',
    minLevel: 170,
    maxLevel: 209,
    job: 'Fragment of Brilliant Light',
    defaultTitle: 'Emissary of God',
    statBonusBase: 44,
    ornamentType: 'ruler_halo',
    particleProfile: 'halo_flares',
    palette: {
      primary: '#f8fafc',
      secondary: '#fde68a',
      accent: '#fef3c7',
      bgTop: '#14151c',
      bgBottom: '#07080d',
      particle: 'rgba(253, 230, 138, 0.75)'
    }
  },
  {
    tier: 9,
    key: 'oaa',
    code: 'Ω',
    label: 'ONE ABOVE ALL',
    fullName: 'One Above All',
    minLevel: 210,
    maxLevel: Infinity,
    job: 'Absolute Being',
    defaultTitle: 'Transcendent Sovereign',
    statBonusBase: 60,
    ornamentType: 'cosmic_crest',
    particleProfile: 'cosmic_sacred',
    palette: {
      primary: '#f5d0fe',
      secondary: '#fbbf24',
      accent: '#38bdf8',
      bgTop: '#0c061c',
      bgBottom: '#03030c',
      particle: 'rgba(245, 208, 254, 0.8)'
    }
  }
];

export function getRankForLevel(level) {
  const safeLv = Math.max(1, Math.floor(Number(level) || 1));
  for (let i = RANKS.length - 1; i >= 0; i--) {
    if (safeLv >= RANKS[i].minLevel) {
      return RANKS[i];
    }
  }
  return RANKS[0];
}

export function getRankByKey(key) {
  return RANKS.find((r) => r.key === key) || RANKS[0];
}

export function getRankIndex(key) {
  const idx = RANKS.findIndex((r) => r.key === key);
  return idx >= 0 ? idx : 0;
}

export function getPreviousRank(key) {
  const idx = getRankIndex(key);
  if (idx <= 0) return RANKS[0];
  return RANKS[idx - 1];
}
