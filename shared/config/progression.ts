export interface CharacterSkin {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  helmetColor: string;
  cost: number;
  unlockLevel: number;
  description: string;
}

export interface WeaponSkin {
  id: string;
  name: string;
  bodyColor: string;
  accentColor: string;
  metalness: number;
  roughness: number;
  cost: number;
  unlockLevel: number;
}

export interface DropTrail {
  id: string;
  name: string;
  color: string;
  cost: number;
  unlockLevel: number;
}

export interface DailyReward {
  day: number;
  coins: number;
  xp: number;
  label: string;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  target: number;
  metric: 'totalKills' | 'totalWins' | 'totalMatches' | 'bestSurvivalSec' | 'totalDamage';
  rewardCoins: number;
  rewardXp: number;
}

export const CHARACTER_SKINS: CharacterSkin[] = [
  {
    id: 'ranger_olive',
    name: 'Island Ranger',
    primaryColor: '#4c6b53',
    secondaryColor: '#2d3748',
    accentColor: '#f59e0b',
    helmetColor: '#374151',
    cost: 0,
    unlockLevel: 1,
    description: 'Standard Dropzone tactical field fatigues.',
  },
  {
    id: 'harbor_cobalt',
    name: 'Harbor Striker',
    primaryColor: '#2563eb',
    secondaryColor: '#1e293b',
    accentColor: '#38bdf8',
    helmetColor: '#0f172a',
    cost: 250,
    unlockLevel: 1,
    description: 'Maritime blue jacket with high-vis coastal trim.',
  },
  {
    id: 'ridge_sand',
    name: 'Dune Recon',
    primaryColor: '#b48a5a',
    secondaryColor: '#453528',
    accentColor: '#fbbf24',
    helmetColor: '#785a3c',
    cost: 450,
    unlockLevel: 2,
    description: 'Arid ridge scout gear built for long sightlines.',
  },
  {
    id: 'crimson_vanguard',
    name: 'Crimson Vanguard',
    primaryColor: '#b91c1c',
    secondaryColor: '#1f2937',
    accentColor: '#f87171',
    helmetColor: '#111827',
    cost: 700,
    unlockLevel: 3,
    description: 'High-contrast assault rig for bold hot-droppers.',
  },
  {
    id: 'alpine_ghost',
    name: 'Alpine Ghost',
    primaryColor: '#e2e8f0',
    secondaryColor: '#334155',
    accentColor: '#0ea5e9',
    helmetColor: '#cbd5e1',
    cost: 1000,
    unlockLevel: 5,
    description: 'Clean arctic composite plates with slate accents.',
  },
  {
    id: 'obsidian_ace',
    name: 'Obsidian Ace',
    primaryColor: '#18181b',
    secondaryColor: '#27272a',
    accentColor: '#eab308',
    helmetColor: '#09090b',
    cost: 1500,
    unlockLevel: 7,
    description: 'Carbon-matte survivor suit with gold chevron trim.',
  },
];

export const WEAPON_SKINS: WeaponSkin[] = [
  {
    id: 'factory_matte',
    name: 'Factory Matte',
    bodyColor: '#2b313a',
    accentColor: '#64748b',
    metalness: 0.45,
    roughness: 0.55,
    cost: 0,
    unlockLevel: 1,
  },
  {
    id: 'hazard_amber',
    name: 'Industrial Hazard',
    bodyColor: '#292524',
    accentColor: '#f59e0b',
    metalness: 0.5,
    roughness: 0.42,
    cost: 300,
    unlockLevel: 1,
  },
  {
    id: 'pinewood_camo',
    name: 'Pinewood Moss',
    bodyColor: '#365314',
    accentColor: '#84cc16',
    metalness: 0.25,
    roughness: 0.68,
    cost: 400,
    unlockLevel: 2,
  },
  {
    id: 'cobalt_alloy',
    name: 'Cobalt Alloy',
    bodyColor: '#1e3a8a',
    accentColor: '#38bdf8',
    metalness: 0.72,
    roughness: 0.28,
    cost: 650,
    unlockLevel: 4,
  },
  {
    id: 'gilded_carbon',
    name: 'Gilded Carbon',
    bodyColor: '#18181b',
    accentColor: '#facc15',
    metalness: 0.85,
    roughness: 0.2,
    cost: 1100,
    unlockLevel: 6,
  },
];

export const DROP_TRAILS: DropTrail[] = [
  { id: 'smoke_white', name: 'Signal White', color: '#e2e8f0', cost: 0, unlockLevel: 1 },
  { id: 'flare_amber', name: 'Flare Amber', color: '#f59e0b', cost: 200, unlockLevel: 1 },
  { id: 'sky_cyan', name: 'Sky Vector', color: '#38bdf8', cost: 350, unlockLevel: 2 },
  { id: 'emerald_pulse', name: 'Jade Stream', color: '#34d399', cost: 500, unlockLevel: 3 },
  { id: 'crimson_comet', name: 'Crimson Flare', color: '#ef4444', cost: 750, unlockLevel: 5 },
];

export const DAILY_REWARDS: DailyReward[] = [
  { day: 1, coins: 150, xp: 100, label: 'Supply Drop' },
  { day: 2, coins: 220, xp: 150, label: 'Field Ration' },
  { day: 3, coins: 300, xp: 200, label: 'Scout Crate' },
  { day: 4, coins: 400, xp: 250, label: 'Tactical Cache' },
  { day: 5, coins: 500, xp: 320, label: 'Armory Stash' },
  { day: 6, coins: 650, xp: 400, label: 'Vanguard Chest' },
  { day: 7, coins: 1000, xp: 600, label: 'Survivor Jackpot' },
];

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_drop',
    title: 'Boots on the Ground',
    description: 'Complete your first match on the island.',
    target: 1,
    metric: 'totalMatches',
    rewardCoins: 150,
    rewardXp: 120,
  },
  {
    id: 'first_blood',
    title: 'First Elimination',
    description: 'Eliminate 5 opponents across matches.',
    target: 5,
    metric: 'totalKills',
    rewardCoins: 250,
    rewardXp: 200,
  },
  {
    id: 'sharpshooter',
    title: 'Island Hunter',
    description: 'Reach 25 total eliminations.',
    target: 25,
    metric: 'totalKills',
    rewardCoins: 550,
    rewardXp: 450,
  },
  {
    id: 'first_victory',
    title: 'Last Survivor',
    description: 'Win 1 Battle Royale match.',
    target: 1,
    metric: 'totalWins',
    rewardCoins: 600,
    rewardXp: 500,
  },
  {
    id: 'champion',
    title: 'Island Champion',
    description: 'Win 5 Battle Royale matches.',
    target: 5,
    metric: 'totalWins',
    rewardCoins: 1200,
    rewardXp: 900,
  },
  {
    id: 'survivor_clock',
    title: 'Outlast the Storm',
    description: 'Survive at least 4 minutes in a single match.',
    target: 240,
    metric: 'bestSurvivalSec',
    rewardCoins: 300,
    rewardXp: 250,
  },
  {
    id: 'heavy_hitter',
    title: 'Heavy Firepower',
    description: 'Deal 2,500 total damage across matches.',
    target: 2500,
    metric: 'totalDamage',
    rewardCoins: 450,
    rewardXp: 350,
  },
  {
    id: 'veteran',
    title: 'Dropzone Veteran',
    description: 'Play 10 matches.',
    target: 10,
    metric: 'totalMatches',
    rewardCoins: 500,
    rewardXp: 400,
  },
];

export function xpRequiredForLevel(level: number): number {
  return Math.round(250 + (level - 1) * 180 + Math.pow(level - 1, 1.35) * 45);
}

export function calculateLevelFromXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progress: number;
} {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalXp));
  while (true) {
    const needed = xpRequiredForLevel(level);
    if (remaining < needed) {
      return {
        level,
        currentLevelXp: remaining,
        nextLevelXp: needed,
        progress: needed > 0 ? remaining / needed : 0,
      };
    }
    remaining -= needed;
    level++;
    if (level > 100) {
      return { level: 100, currentLevelXp: needed, nextLevelXp: needed, progress: 1 };
    }
  }
}

export function computeMatchRewards(params: {
  placement: number;
  totalPlayers: number;
  kills: number;
  damageDealt: number;
  survivalTimeSec: number;
  isTraining: boolean;
}): { xp: number; coins: number } {
  const { placement, totalPlayers, kills, damageDealt, survivalTimeSec, isTraining } = params;
  const placementBonus = placement === 1 ? 300 : placement <= 3 ? 180 : placement <= 5 ? 110 : Math.max(20, (totalPlayers - placement) * 8);
  const killXp = kills * 65;
  const survivalXp = Math.min(180, Math.floor(survivalTimeSec * 0.6));
  const damageXp = Math.min(150, Math.floor(damageDealt * 0.12));
  const multiplier = isTraining ? 0.45 : 1.0;

  const xp = Math.round((placementBonus + killXp + survivalXp + damageXp) * multiplier);
  const coins = Math.round(((placement === 1 ? 220 : placement <= 3 ? 120 : 40) + kills * 35 + Math.floor(survivalTimeSec * 0.25)) * multiplier);
  return { xp: Math.max(25, xp), coins: Math.max(15, coins) };
}
