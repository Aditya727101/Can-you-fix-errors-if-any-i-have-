import { AABBCollider, getTerrainHeight, POINTS_OF_INTEREST } from '../shared/config/mapData';
import { WEAPONS } from '../shared/config/weapons';
import { hasLineOfSight } from '../shared/combat/ballistics';
import { LootItem, SafeZoneState } from '../shared/types/protocol';

export type BotArchetype = 'scout' | 'assault' | 'marksman';
export type BotDifficulty = 'recruit' | 'veteran' | 'ace';

export interface BotBrain {
  archetype: BotArchetype;
  difficulty: BotDifficulty;
  waypointX: number;
  waypointZ: number;
  waypointTimer: number;
  strafeDir: number;
  strafeTimer: number;
  targetId: string | null;
  targetMemoryTimer: number;
  lastKnownTargetX: number;
  lastKnownTargetZ: number;
  reactionDelay: number;
  aimError: number;
  burstTimer: number;
  burstCooldown: number;
  stuckCheckTimer: number;
  lastX: number;
  lastZ: number;
}

export interface BotActorView {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  crouching: boolean;
  parachuting: boolean;
  reloading: boolean;
  healing: boolean;
  bandages: number;
  medkits: number;
  weaponId: keyof typeof WEAPONS;
  ammoInMag: number;
  hasPrimaryWeapon: boolean;
  lastAttackedBy: string | null;
  lastAttackedAt: number;
}

export interface BotDecision {
  moveForward: number;
  moveRight: number;
  yaw: number;
  pitch: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  aim: boolean;
  wantShoot: boolean;
  shootDirX: number;
  shootDirY: number;
  shootDirZ: number;
  wantReload: boolean;
  wantPickupId: string | null;
  wantHeal: 'bandage' | 'medkit' | null;
}

export const BOT_CALLSIGNS = [
  'Kestrel',
  'Viper',
  'Talon',
  'Apex',
  'Maverick',
  'Ranger',
  'Cinder',
  'Striker',
  'Nomad',
  'Falcon',
  'Boreal',
  'Rift',
  'Vector',
  'Atlas',
  'Kodiak',
  'Drifter',
  'Pulse',
  'Horizon',
  'Sable',
  'granite',
].map((n) => `[BOT] ${n.charAt(0).toUpperCase() + n.slice(1)}`);

export function createBotBrain(index: number): BotBrain {
  const archetypes: BotArchetype[] = ['scout', 'assault', 'marksman'];
  const difficulties: BotDifficulty[] = ['recruit', 'recruit', 'veteran', 'veteran', 'ace'];
  const archetype = archetypes[index % archetypes.length];
  const difficulty = difficulties[index % difficulties.length];

  const poi = POINTS_OF_INTEREST[index % POINTS_OF_INTEREST.length];
  const aimError = difficulty === 'ace' ? 0.045 : difficulty === 'veteran' ? 0.075 : 0.115;

  return {
    archetype,
    difficulty,
    waypointX: poi.x + (Math.random() - 0.5) * 45,
    waypointZ: poi.z + (Math.random() - 0.5) * 45,
    waypointTimer: 4 + Math.random() * 6,
    strafeDir: Math.random() > 0.5 ? 1 : -1,
    strafeTimer: 1.5 + Math.random() * 2,
    targetId: null,
    targetMemoryTimer: 0,
    lastKnownTargetX: 0,
    lastKnownTargetZ: 0,
    reactionDelay: 0,
    aimError,
    burstTimer: 0,
    burstCooldown: 0,
    stuckCheckTimer: 1.5,
    lastX: 0,
    lastZ: 0,
  };
}

export function updateBotAI(
  bot: BotActorView,
  brain: BotBrain,
  allActors: BotActorView[],
  loot: LootItem[],
  zone: SafeZoneState,
  colliders: AABBCollider[],
  nowMs: number,
  dt: number
): BotDecision {
  const decision: BotDecision = {
    moveForward: 0,
    moveRight: 0,
    yaw: bot.yaw,
    pitch: 0,
    sprint: false,
    crouch: false,
    jump: false,
    aim: false,
    wantShoot: false,
    shootDirX: 0,
    shootDirY: 0,
    shootDirZ: -1,
    wantReload: false,
    wantPickupId: null,
    wantHeal: null,
  };

  if (!bot.alive) return decision;

  // Parachute glide toward chosen waypoint
  if (bot.parachuting) {
    const dx = brain.waypointX - bot.x;
    const dz = brain.waypointZ - bot.z;
    decision.yaw = Math.atan2(-dx, -dz);
    decision.moveForward = 0.85;
    return decision;
  }

  // Reload if empty
  if (bot.ammoInMag === 0 && !bot.reloading) {
    decision.wantReload = true;
  }

  // Stuck detector: jump or pick fresh detour if blocked against an obstacle
  brain.stuckCheckTimer -= dt;
  if (brain.stuckCheckTimer <= 0) {
    const moved = Math.hypot(bot.x - brain.lastX, bot.z - brain.lastZ);
    if (moved < 0.7 && !bot.healing) {
      decision.jump = true;
      brain.strafeDir = -brain.strafeDir;
      brain.waypointX = zone.targetX + (Math.random() - 0.5) * Math.max(25, zone.targetRadius * 0.7);
      brain.waypointZ = zone.targetZ + (Math.random() - 0.5) * Math.max(25, zone.targetRadius * 0.7);
    }
    brain.lastX = bot.x;
    brain.lastZ = bot.z;
    brain.stuckCheckTimer = 1.6;
  }

  // 1. Safe-zone survival priority (bots rotate inside storm edge)
  const distToZone = Math.hypot(bot.x - zone.currentX, bot.z - zone.currentZ);
  const distToTarget = Math.hypot(bot.x - zone.targetX, bot.z - zone.targetZ);
  const urgentZoneEscape = distToZone > zone.currentRadius * 0.88 || (zone.isShrinking && distToTarget > zone.targetRadius * 0.95);

  // 2. Opportunistic loot pickup if right next to useful item
  let nearestLoot: LootItem | null = null;
  let nearestLootDist = 36;
  for (let i = 0; i < loot.length; i++) {
    const item = loot[i];
    const wantsItem =
      (!bot.hasPrimaryWeapon && item.kind === 'weapon' && item.weaponId !== 'pistol') ||
      item.kind === 'armor' ||
      item.kind === 'helmet' ||
      (bot.hp < 75 && (item.kind === 'medkit' || item.kind === 'bandage'));
    if (!wantsItem) continue;
    const d = Math.hypot(item.x - bot.x, item.z - bot.z);
    if (d < nearestLootDist) {
      nearestLootDist = d;
      nearestLoot = item;
    }
  }

  if (nearestLoot && nearestLootDist <= 3.8) {
    decision.wantPickupId = nearestLoot.id;
  }

  // 3. Sensory enemy detection (finite vision cone + reaction if recently shot; never omniscient)
  const visionRange =
    brain.archetype === 'marksman' ? 112 : brain.archetype === 'assault' ? 88 : 74;

  let bestTarget: BotActorView | null = null;
  let bestScore = Infinity;
  const recentlyShotBy = nowMs - bot.lastAttackedAt < 4500 ? bot.lastAttackedBy : null;

  for (let i = 0; i < allActors.length; i++) {
    const other = allActors[i];
    if (!other.alive || other.id === bot.id || other.parachuting) continue;
    const dx = other.x - bot.x;
    const dz = other.z - bot.z;
    const dist = Math.hypot(dx, dz);
    if (dist > visionRange && other.id !== recentlyShotBy) continue;

    // Vision cone check (150 degrees) unless very close (<18m) or attacker
    if (dist > 18 && other.id !== recentlyShotBy && other.id !== brain.targetId) {
      const targetYaw = Math.atan2(-dx, -dz);
      let diff = targetYaw - bot.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > 1.35) continue;
    }

    // Line-of-sight verification through building & rock colliders
    const los = hasLineOfSight(
      bot.x,
      bot.y + 1.5,
      bot.z,
      other.x,
      other.y + 1.25,
      other.z,
      colliders
    );
    if (!los) continue;

    const score = dist * (other.id === recentlyShotBy ? 0.6 : 1.0);
    if (score < bestScore) {
      bestScore = score;
      bestTarget = other;
    }
  }

  if (bestTarget) {
    if (brain.targetId !== bestTarget.id) {
      brain.targetId = bestTarget.id;
      brain.reactionDelay = brain.difficulty === 'ace' ? 0.25 : brain.difficulty === 'veteran' ? 0.42 : 0.62;
    }
    brain.lastKnownTargetX = bestTarget.x;
    brain.lastKnownTargetZ = bestTarget.z;
    brain.targetMemoryTimer = 3.0;
  } else {
    brain.targetMemoryTimer = Math.max(0, brain.targetMemoryTimer - dt);
    if (brain.targetMemoryTimer <= 0) {
      brain.targetId = null;
    }
  }

  // 4. Heal when low HP and not currently in immediate line-of-fire
  if (!bestTarget && !urgentZoneEscape && !bot.healing && bot.hp < 58) {
    if (bot.medkits > 0) {
      decision.wantHeal = 'medkit';
      decision.crouch = true;
      return decision;
    } else if (bot.bandages > 0) {
      decision.wantHeal = 'bandage';
      decision.crouch = true;
      return decision;
    }
  }

  // 5. Combat behavior (distinct per archetype!)
  if (bestTarget && !urgentZoneEscape) {
    const dx = bestTarget.x - bot.x;
    const dy = bestTarget.y + (bestTarget.crouching ? 0.95 : 1.25) - (bot.y + 1.5);
    const dz = bestTarget.z - bot.z;
    const dist = Math.hypot(dx, dz);

    const desiredYaw = Math.atan2(-dx, -dz);
    const desiredPitch = Math.atan2(dy, Math.max(0.5, dist));
    decision.yaw = desiredYaw;
    decision.pitch = desiredPitch;
    decision.aim = dist > 18;

    brain.strafeTimer -= dt;
    if (brain.strafeTimer <= 0) {
      brain.strafeDir = -brain.strafeDir;
      brain.strafeTimer = 1.1 + Math.random() * 1.6;
    }

    const idealRange =
      brain.archetype === 'scout' ? 16 : brain.archetype === 'assault' ? 32 : 56;

    if (dist > idealRange + 8) {
      decision.moveForward = 0.9;
      decision.moveRight = brain.strafeDir * 0.45;
      decision.sprint = dist > idealRange + 22;
    } else if (dist < idealRange - 8) {
      decision.moveForward = -0.65;
      decision.moveRight = brain.strafeDir * 0.85;
    } else {
      decision.moveForward = 0.1;
      decision.moveRight = brain.strafeDir * 0.9;
      if (brain.archetype === 'marksman') {
        decision.crouch = true;
        decision.moveRight = brain.strafeDir * 0.35;
      }
    }

    // Fire burst logic with reaction windup
    brain.reactionDelay = Math.max(0, brain.reactionDelay - dt);
    if (brain.reactionDelay <= 0 && bot.ammoInMag > 0 && !bot.reloading) {
      brain.burstCooldown -= dt;
      if (brain.burstCooldown <= 0) {
        brain.burstTimer = 0.35 + Math.random() * 0.45;
        brain.burstCooldown = brain.difficulty === 'ace' ? 0.65 : brain.difficulty === 'veteran' ? 0.95 : 1.35;
      }
      if (brain.burstTimer > 0) {
        brain.burstTimer -= dt;
        decision.wantShoot = true;
        // Apply realistic aim spread so bots are fair & fun to fight
        const spread = brain.aimError * (dist > 45 ? 1.15 : 0.9);
        const errYaw = desiredYaw + (Math.random() - 0.5) * 2 * spread;
        const errPitch = desiredPitch + (Math.random() - 0.5) * 2 * spread;
        const cosP = Math.cos(errPitch);
        decision.shootDirX = -Math.sin(errYaw) * cosP;
        decision.shootDirY = Math.sin(errPitch);
        decision.shootDirZ = -Math.cos(errYaw) * cosP;
      }
    }
    return decision;
  }

  // 6. Navigation: escape storm -> seek loot -> patrol POIs inside safe zone
  let goalX = brain.waypointX;
  let goalZ = brain.waypointZ;

  if (urgentZoneEscape) {
    goalX = zone.targetX;
    goalZ = zone.targetZ;
    decision.sprint = true;
  } else if (nearestLoot && nearestLootDist < 32 && !bot.hasPrimaryWeapon) {
    goalX = nearestLoot.x;
    goalZ = nearestLoot.z;
    decision.sprint = true;
  } else {
    brain.waypointTimer -= dt;
    const distToWp = Math.hypot(goalX - bot.x, goalZ - bot.z);
    if (distToWp < 12 || brain.waypointTimer <= 0) {
      // Pick a safe dry waypoint inside the target circle
      for (let tries = 0; tries < 8; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * Math.max(18, zone.targetRadius * 0.8);
        const cx = zone.targetX + Math.cos(a) * r;
        const cz = zone.targetZ + Math.sin(a) * r;
        if (getTerrainHeight(cx, cz) > 1.2) {
          brain.waypointX = cx;
          brain.waypointZ = cz;
          break;
        }
      }
      brain.waypointTimer = 7 + Math.random() * 7;
    }
    goalX = brain.waypointX;
    goalZ = brain.waypointZ;
    decision.sprint = distToZone > zone.targetRadius * 0.7;
  }

  const dx = goalX - bot.x;
  const dz = goalZ - bot.z;
  decision.yaw = Math.atan2(-dx, -dz);
  decision.moveForward = 1;
  return decision;
}
