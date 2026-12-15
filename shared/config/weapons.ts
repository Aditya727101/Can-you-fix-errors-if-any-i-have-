export type WeaponId =
  | 'assault_rifle'
  | 'smg'
  | 'shotgun'
  | 'sniper'
  | 'dmr'
  | 'pistol';

export type AmmoType = 'rifle' | 'smg' | 'shells' | 'sniper' | 'pistol';
export type LootRarity = 'common' | 'uncommon' | 'rare' | 'epic';

export interface WeaponConfig {
  id: WeaponId;
  name: string;
  shortName: string;
  category: string;
  roleHint: string;
  rarity: LootRarity;
  ammoType: AmmoType;
  damage: number;
  headshotMultiplier: number;
  fireRate: number; // rounds per second
  automatic: boolean;
  recoilPitch: number; // radians per shot
  recoilYaw: number; // random horizontal spread in radians
  reloadDuration: number; // seconds
  magazineSize: number;
  startingReserve: number;
  effectiveRange: number; // meters before falloff
  maxRange: number; // hard max hitscan distance
  hipSpread: number; // radians cone half-angle
  adsSpread: number; // radians cone half-angle while aiming
  pellets: number; // 1 for normal, 7 for shotgun
  adsFov: number; // camera FOV when aiming down sights
  moveSpeedMultiplier: number;
  color: string;
  spawnWeight: number;
}

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  assault_rifle: {
    id: 'assault_rifle',
    name: 'Vanguard AR-47',
    shortName: 'AR-47',
    category: 'Assault Rifle',
    roleHint: 'Versatile Mid-Range',
    rarity: 'rare',
    ammoType: 'rifle',
    damage: 24,
    headshotMultiplier: 1.85,
    fireRate: 8.5,
    automatic: true,
    recoilPitch: 0.015,
    recoilYaw: 0.008,
    reloadDuration: 2.1,
    magazineSize: 30,
    startingReserve: 60,
    effectiveRange: 95,
    maxRange: 260,
    hipSpread: 0.028,
    adsSpread: 0.008,
    pellets: 1,
    adsFov: 44,
    moveSpeedMultiplier: 0.96,
    color: '#38bdf8',
    spawnWeight: 26,
  },
  smg: {
    id: 'smg',
    name: 'Viper-9 SMG',
    shortName: 'VIPER-9',
    category: 'SMG',
    roleHint: 'Rapid Close-Quarters',
    rarity: 'uncommon',
    ammoType: 'smg',
    damage: 16,
    headshotMultiplier: 1.65,
    fireRate: 13.5,
    automatic: true,
    recoilPitch: 0.011,
    recoilYaw: 0.012,
    reloadDuration: 1.7,
    magazineSize: 32,
    startingReserve: 96,
    effectiveRange: 42,
    maxRange: 145,
    hipSpread: 0.032,
    adsSpread: 0.015,
    pellets: 1,
    adsFov: 48,
    moveSpeedMultiplier: 1.02,
    color: '#34d399',
    spawnWeight: 25,
  },
  shotgun: {
    id: 'shotgun',
    name: 'Breacher-12',
    shortName: 'BRCH-12',
    category: 'Shotgun',
    roleHint: 'Heavy Close Burst',
    rarity: 'uncommon',
    ammoType: 'shells',
    damage: 14, // x7 pellets = 98 max close body
    headshotMultiplier: 1.5,
    fireRate: 1.35,
    automatic: false,
    recoilPitch: 0.055,
    recoilYaw: 0.022,
    reloadDuration: 2.4,
    magazineSize: 6,
    startingReserve: 18,
    effectiveRange: 20,
    maxRange: 58,
    hipSpread: 0.075,
    adsSpread: 0.052,
    pellets: 7,
    adsFov: 50,
    moveSpeedMultiplier: 0.98,
    color: '#fb923c',
    spawnWeight: 18,
  },
  sniper: {
    id: 'sniper',
    name: 'Kestrel .308',
    shortName: 'KESTREL',
    category: 'Sniper Rifle',
    roleHint: 'High-Impact Long Range',
    rarity: 'epic',
    ammoType: 'sniper',
    damage: 68,
    headshotMultiplier: 2.1,
    fireRate: 0.8,
    automatic: false,
    recoilPitch: 0.068,
    recoilYaw: 0.012,
    reloadDuration: 2.8,
    magazineSize: 5,
    startingReserve: 15,
    effectiveRange: 210,
    maxRange: 420,
    hipSpread: 0.045,
    adsSpread: 0.0015,
    pellets: 1,
    adsFov: 22,
    moveSpeedMultiplier: 0.91,
    color: '#c084fc',
    spawnWeight: 9,
  },
  dmr: {
    id: 'dmr',
    name: 'Falcon-14 DMR',
    shortName: 'FALCON-14',
    category: 'DMR',
    roleHint: 'Precision Semi-Auto',
    rarity: 'rare',
    ammoType: 'rifle',
    damage: 38,
    headshotMultiplier: 1.95,
    fireRate: 3.8,
    automatic: false,
    recoilPitch: 0.028,
    recoilYaw: 0.007,
    reloadDuration: 2.2,
    magazineSize: 14,
    startingReserve: 42,
    effectiveRange: 145,
    maxRange: 320,
    hipSpread: 0.032,
    adsSpread: 0.004,
    pellets: 1,
    adsFov: 34,
    moveSpeedMultiplier: 0.94,
    color: '#60a5fa',
    spawnWeight: 14,
  },
  pistol: {
    id: 'pistol',
    name: 'Kobra-9',
    shortName: 'KOBRA-9',
    category: 'Pistol',
    roleHint: 'Reliable Sidearm',
    rarity: 'common',
    ammoType: 'pistol',
    damage: 19,
    headshotMultiplier: 1.75,
    fireRate: 5.5,
    automatic: false,
    recoilPitch: 0.016,
    recoilYaw: 0.009,
    reloadDuration: 1.4,
    magazineSize: 15,
    startingReserve: 45,
    effectiveRange: 48,
    maxRange: 140,
    hipSpread: 0.024,
    adsSpread: 0.01,
    pellets: 1,
    adsFov: 50,
    moveSpeedMultiplier: 1.05,
    color: '#cbd5e1',
    spawnWeight: 16,
  },
};

export const WEAPON_LIST: WeaponConfig[] = Object.values(WEAPONS);

export const RARITY_COLORS: Record<LootRarity, string> = {
  common: '#94a3b8',
  uncommon: '#22c55e',
  rare: '#38bdf8',
  epic: '#c084fc',
};

export const AMMO_PACK_AMOUNTS: Record<AmmoType, number> = {
  rifle: 30,
  smg: 40,
  shells: 10,
  sniper: 8,
  pistol: 24,
};

export const MAX_RESERVE_AMMO: Record<AmmoType, number> = {
  rifle: 180,
  smg: 220,
  shells: 48,
  sniper: 35,
  pistol: 120,
};
