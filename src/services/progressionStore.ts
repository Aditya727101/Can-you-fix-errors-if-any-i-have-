import {
  ACHIEVEMENTS,
  calculateLevelFromXp,
  CHARACTER_SKINS,
  DAILY_REWARDS,
  DROP_TRAILS,
  WEAPON_SKINS,
} from '../../shared/config/progression';
import { MatchResultSummary } from '../../shared/types/protocol';
import { crazyGames } from './crazyGames';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GameSettings {
  graphics: GraphicsQuality;
  masterVolume: number; // 0..1
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  muted: boolean;
  mouseSensitivity: number; // 0.3..2.5
  showTouchControls: 'auto' | 'on' | 'off';
}

export interface PlayerProfile {
  username: string;
  avatarUrl: string | null;
  xp: number;
  coins: number;
  totalKills: number;
  totalWins: number;
  totalMatches: number;
  totalDamage: number;
  bestSurvivalSec: number;
  ownedCharacterSkins: string[];
  ownedWeaponSkins: string[];
  ownedDropTrails: string[];
  equippedCharacterSkin: string;
  equippedWeaponSkin: string;
  equippedDropTrail: string;
  dailyStreak: number; // 0..7
  lastDailyClaimDate: string | null; // YYYY-MM-DD
  claimedAchievements: string[];
  settings: GameSettings;
}

const STORAGE_KEY = 'dropzone_profile_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  graphics: 'medium',
  masterVolume: 0.75,
  musicVolume: 0.4,
  sfxVolume: 0.85,
  muted: false,
  mouseSensitivity: 1.0,
  showTouchControls: 'auto',
};

export function createDefaultProfile(): PlayerProfile {
  return {
    username: `Ranger${Math.floor(100 + Math.random() * 899)}`,
    avatarUrl: null,
    xp: 0,
    coins: 300,
    totalKills: 0,
    totalWins: 0,
    totalMatches: 0,
    totalDamage: 0,
    bestSurvivalSec: 0,
    ownedCharacterSkins: [CHARACTER_SKINS[0].id],
    ownedWeaponSkins: [WEAPON_SKINS[0].id],
    ownedDropTrails: [DROP_TRAILS[0].id],
    equippedCharacterSkin: CHARACTER_SKINS[0].id,
    equippedWeaponSkin: WEAPON_SKINS[0].id,
    equippedDropTrail: DROP_TRAILS[0].id,
    dailyStreak: 0,
    lastDailyClaimDate: null,
    claimedAchievements: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

export function loadProfile(): PlayerProfile {
  const fallback = createDefaultProfile();
  try {
    const raw = crazyGames.dataGet(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    return {
      ...fallback,
      ...parsed,
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
      },
      ownedCharacterSkins: Array.isArray(parsed.ownedCharacterSkins)
        ? parsed.ownedCharacterSkins
        : fallback.ownedCharacterSkins,
      ownedWeaponSkins: Array.isArray(parsed.ownedWeaponSkins)
        ? parsed.ownedWeaponSkins
        : fallback.ownedWeaponSkins,
      ownedDropTrails: Array.isArray(parsed.ownedDropTrails)
        ? parsed.ownedDropTrails
        : fallback.ownedDropTrails,
      claimedAchievements: Array.isArray(parsed.claimedAchievements)
        ? parsed.claimedAchievements
        : [],
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    crazyGames.dataSet(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage error
  }
}

export function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function canClaimDailyReward(profile: PlayerProfile): boolean {
  return profile.lastDailyClaimDate !== getTodayKey();
}

export function claimDailyReward(profile: PlayerProfile): {
  profile: PlayerProfile;
  reward: { day: number; coins: number; xp: number; label: string } | null;
} {
  if (!canClaimDailyReward(profile)) {
    return { profile, reward: null };
  }
  const nextIndex = profile.dailyStreak % DAILY_REWARDS.length;
  const reward = DAILY_REWARDS[nextIndex];
  const updated: PlayerProfile = {
    ...profile,
    coins: profile.coins + reward.coins,
    xp: profile.xp + reward.xp,
    dailyStreak: nextIndex + 1,
    lastDailyClaimDate: getTodayKey(),
  };
  saveProfile(updated);
  return { profile: updated, reward };
}

export function applyMatchResultToProfile(
  profile: PlayerProfile,
  result: MatchResultSummary
): {
  profile: PlayerProfile;
  leveledUp: boolean;
  newLevel: number;
} {
  const before = calculateLevelFromXp(profile.xp);
  const updated: PlayerProfile = {
    ...profile,
    xp: profile.xp + result.xpEarned,
    coins: profile.coins + result.coinsEarned,
    totalKills: profile.totalKills + result.kills,
    totalWins: profile.totalWins + (result.isVictory ? 1 : 0),
    totalMatches: profile.totalMatches + 1,
    totalDamage: profile.totalDamage + result.damageDealt,
    bestSurvivalSec: Math.max(profile.bestSurvivalSec, result.survivalTimeSec),
  };
  const after = calculateLevelFromXp(updated.xp);
  saveProfile(updated);
  return {
    profile: updated,
    leveledUp: after.level > before.level,
    newLevel: after.level,
  };
}

export function getAchievementProgress(profile: PlayerProfile, achievementId: string): {
  current: number;
  target: number;
  completed: boolean;
  claimed: boolean;
} {
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) {
    return { current: 0, target: 1, completed: false, claimed: false };
  }
  const current = profile[def.metric];
  const claimed = profile.claimedAchievements.includes(def.id);
  return {
    current: Math.min(current, def.target),
    target: def.target,
    completed: current >= def.target,
    claimed,
  };
}

export function claimAchievement(profile: PlayerProfile, achievementId: string): PlayerProfile {
  const def = ACHIEVEMENTS.find((a) => a.id === achievementId);
  if (!def) return profile;
  const prog = getAchievementProgress(profile, achievementId);
  if (!prog.completed || prog.claimed) return profile;

  const updated: PlayerProfile = {
    ...profile,
    coins: profile.coins + def.rewardCoins,
    xp: profile.xp + def.rewardXp,
    claimedAchievements: [...profile.claimedAchievements, def.id],
  };
  saveProfile(updated);
  return updated;
}
