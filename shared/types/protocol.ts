import type { AmmoType, LootRarity, WeaponId } from '../config/weapons';

export type MatchMode = 'online' | 'training' | 'friend';
export type MatchPhase = 'lobby' | 'deploying' | 'playing' | 'finished';

export interface WeaponSlotState {
  weaponId: WeaponId;
  ammoInMag: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  isBot: boolean;
  skinId: string;
  weaponSkinId: string;
  trailId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  helmet: number;
  maxHelmet: number;
  alive: boolean;
  crouching: boolean;
  sprinting: boolean;
  aiming: boolean;
  airborne: boolean;
  parachuting: boolean;
  reloading: boolean;
  reloadProgress: number; // 0..1
  healing: boolean;
  healProgress: number; // 0..1
  healType: 'bandage' | 'medkit' | null;
  activeSlot: 0 | 1;
  slots: [WeaponSlotState | null, WeaponSlotState | null];
  reserveAmmo: Record<AmmoType, number>;
  bandages: number;
  medkits: number;
  kills: number;
  damageDealt: number;
  lastSeq: number;
}

export type LootKind = 'weapon' | 'ammo' | 'medkit' | 'bandage' | 'armor' | 'helmet';

export interface LootItem {
  id: string;
  kind: LootKind;
  x: number;
  y: number;
  z: number;
  rarity: LootRarity;
  weaponId?: WeaponId;
  ammoType?: AmmoType;
  amount: number;
  label: string;
}

export interface SafeZoneState {
  phase: number; // 0..4
  phaseLabel: string;
  isShrinking: boolean;
  timeRemaining: number; // seconds until next shrink or end of shrink
  currentX: number;
  currentZ: number;
  currentRadius: number;
  targetX: number;
  targetZ: number;
  targetRadius: number;
  damagePerSecond: number;
}

export interface KillFeedEntry {
  id: string;
  killerName: string;
  killerIsBot: boolean;
  victimName: string;
  victimIsBot: boolean;
  weaponName: string;
  headshot: boolean;
  timestamp: number;
}

export interface ShotVisualEvent {
  shooterId: string;
  weaponId: WeaponId;
  originX: number;
  originY: number;
  originZ: number;
  endX: number;
  endY: number;
  endZ: number;
  hitPlayerId: string | null;
  headshot: boolean;
}

export interface MatchResultSummary {
  placement: number;
  totalPlayers: number;
  kills: number;
  damageDealt: number;
  survivalTimeSec: number;
  winnerName: string;
  winnerIsBot: boolean;
  isVictory: boolean;
  xpEarned: number;
  coinsEarned: number;
  mode: MatchMode;
}

export interface RoomInfo {
  roomId: string;
  code: string;
  mode: MatchMode;
  phase: MatchPhase;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  joinable: boolean;
}

// Client -> Server Messages
export type ClientMessage =
  | {
      type: 'join';
      mode: MatchMode;
      roomCode?: string;
      name: string;
      skinId: string;
      weaponSkinId: string;
      trailId: string;
      reconnectToken?: string;
    }
  | {
      type: 'input';
      seq: number;
      dt: number;
      moveForward: number; // -1..1
      moveRight: number; // -1..1
      yaw: number;
      pitch: number;
      jump: boolean;
      sprint: boolean;
      crouch: boolean;
      aim: boolean;
    }
  | {
      type: 'shoot';
      seq: number;
      originX: number;
      originY: number;
      originZ: number;
      dirX: number;
      dirY: number;
      dirZ: number;
      aiming: boolean;
    }
  | { type: 'reload' }
  | { type: 'switch_slot'; slot: 0 | 1 }
  | { type: 'pickup'; lootId: string }
  | { type: 'use_heal'; item: 'bandage' | 'medkit' }
  | { type: 'drop_now' }
  | { type: 'ping'; clientTime: number }
  | { type: 'leave' };

// Server -> Client Messages
export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      reconnectToken: string;
      roomId: string;
      roomCode: string;
      mode: MatchMode;
      phase: MatchPhase;
      countdown: number;
      maxPlayers: number;
      loot: LootItem[];
      zone: SafeZoneState;
    }
  | {
      type: 'snapshot';
      serverTime: number;
      phase: MatchPhase;
      countdown: number;
      matchElapsed: number;
      aliveCount: number;
      humanCount: number;
      totalPlayers: number;
      zone: SafeZoneState;
      players: PlayerSnapshot[];
    }
  | {
      type: 'shot_fx';
      events: ShotVisualEvent[];
    }
  | {
      type: 'hit_confirm';
      targetId: string;
      damage: number;
      headshot: boolean;
      killed: boolean;
    }
  | {
      type: 'damage_taken';
      amount: number;
      sourceX: number;
      sourceZ: number;
      fromZone: boolean;
    }
  | {
      type: 'loot_removed';
      lootId: string;
      byPlayerId: string;
    }
  | {
      type: 'loot_added';
      items: LootItem[];
    }
  | {
      type: 'kill_feed';
      entry: KillFeedEntry;
    }
  | {
      type: 'match_result';
      result: MatchResultSummary;
    }
  | {
      type: 'pong';
      clientTime: number;
      serverTime: number;
    }
  | {
      type: 'error';
      message: string;
    };
