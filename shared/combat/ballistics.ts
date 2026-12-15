import { AABBCollider, getTerrainHeight } from '../config/mapData';
import { WeaponConfig } from '../config/weapons';

export interface Ray3 {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface TargetCapsule {
  id: string;
  x: number;
  y: number;
  z: number;
  crouching: boolean;
  alive: boolean;
}

export interface RaycastHitResult {
  hit: boolean;
  distance: number;
  endX: number;
  endY: number;
  endZ: number;
  hitPlayerId: string | null;
  headshot: boolean;
  hitWorld: boolean;
}

export function intersectRayAABB(ray: Ray3, box: AABBCollider, maxDist: number): number | null {
  let tmin = 0.0;
  let tmax = maxDist;

  // X slab
  if (Math.abs(ray.dx) < 1e-7) {
    if (ray.ox < box.minX || ray.ox > box.maxX) return null;
  } else {
    const invD = 1 / ray.dx;
    let t1 = (box.minX - ray.ox) * invD;
    let t2 = (box.maxX - ray.ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(ray.dy) < 1e-7) {
    if (ray.oy < box.minY || ray.oy > box.maxY) return null;
  } else {
    const invD = 1 / ray.dy;
    let t1 = (box.minY - ray.oy) * invD;
    let t2 = (box.maxY - ray.oy) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(ray.dz) < 1e-7) {
    if (ray.oz < box.minZ || ray.oz > box.maxZ) return null;
  } else {
    const invD = 1 / ray.dz;
    let t1 = (box.minZ - ray.oz) * invD;
    let t2 = (box.maxZ - ray.oz) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

function intersectRaySphere(
  ray: Ray3,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number
): number | null {
  const lx = ray.ox - cx;
  const ly = ray.oy - cy;
  const lz = ray.oz - cz;
  const b = lx * ray.dx + ly * ray.dy + lz * ray.dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0.1 && t <= maxDist) return t;
  return null;
}

/**
 * Authoritative hitscan cast checking world AABBs, terrain hills, and player
 * head/torso hitboxes. Returns nearest valid hit.
 */
export function castWeaponRay(
  ray: Ray3,
  maxDist: number,
  shooterId: string,
  targets: TargetCapsule[],
  colliders: AABBCollider[]
): RaycastHitResult {
  let closestDist = maxDist;
  let hitWorld = false;

  // 1. Check static world AABBs
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.blocksBullets) continue;
    const t = intersectRayAABB(ray, c, closestDist);
    if (t !== null && t < closestDist) {
      closestDist = t;
      hitWorld = true;
    }
  }

  // 2. Coarse-to-fine terrain intersection march
  const step = 3.5;
  let prevT = 0;
  for (let t = step; t <= closestDist; t += step) {
    const px = ray.ox + ray.dx * t;
    const py = ray.oy + ray.dy * t;
    const pz = ray.oz + ray.dz * t;
    if (py <= getTerrainHeight(px, pz)) {
      // Binary refine
      let lo = prevT;
      let hi = t;
      for (let k = 0; k < 5; k++) {
        const mid = (lo + hi) * 0.5;
        const mx = ray.ox + ray.dx * mid;
        const my = ray.oy + ray.dy * mid;
        const mz = ray.oz + ray.dz * mid;
        if (my <= getTerrainHeight(mx, mz)) hi = mid;
        else lo = mid;
      }
      if (hi < closestDist) {
        closestDist = hi;
        hitWorld = true;
      }
      break;
    }
    prevT = t;
  }

  // 3. Check player targets (head sphere + torso AABB)
  let hitPlayerId: string | null = null;
  let headshot = false;

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target.alive || target.id === shooterId) continue;

    // Head hitbox sphere
    const headY = target.y + (target.crouching ? 1.12 : 1.62);
    const headT = intersectRaySphere(ray, target.x, headY, target.z, 0.34, closestDist);
    if (headT !== null && headT < closestDist) {
      closestDist = headT;
      hitPlayerId = target.id;
      headshot = true;
      hitWorld = false;
    }

    // Body hitbox AABB (generous enough for crisp third-person arcade gunplay)
    const bodyBox: AABBCollider = {
      id: target.id,
      minX: target.x - 0.48,
      minY: target.y + 0.05,
      minZ: target.z - 0.48,
      maxX: target.x + 0.48,
      maxY: target.y + (target.crouching ? 1.05 : 1.48),
      maxZ: target.z + 0.48,
      tag: 'wall',
      blocksBullets: true,
    };
    const bodyT = intersectRayAABB(ray, bodyBox, closestDist);
    if (bodyT !== null && bodyT < closestDist) {
      closestDist = bodyT;
      hitPlayerId = target.id;
      headshot = false;
      hitWorld = false;
    }
  }

  return {
    hit: hitPlayerId !== null || hitWorld,
    distance: closestDist,
    endX: ray.ox + ray.dx * closestDist,
    endY: ray.oy + ray.dy * closestDist,
    endZ: ray.oz + ray.dz * closestDist,
    hitPlayerId,
    headshot,
    hitWorld,
  };
}

export function hasLineOfSight(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  colliders: AABBCollider[]
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.01) return true;
  const ray: Ray3 = {
    ox: ax,
    oy: ay,
    oz: az,
    dx: dx / dist,
    dy: dy / dist,
    dz: dz / dist,
  };
  for (let i = 0; i < colliders.length; i++) {
    if (!colliders[i].blocksBullets) continue;
    const t = intersectRayAABB(ray, colliders[i], dist - 0.5);
    if (t !== null) return false;
  }
  return true;
}

/**
 * Computes final HP damage + armor/helmet absorption with range falloff.
 */
export function computeDamageWithProtection(params: {
  weapon: WeaponConfig;
  distance: number;
  headshot: boolean;
  armor: number;
  helmet: number;
}): {
  hpDamage: number;
  armorLoss: number;
  helmetLoss: number;
} {
  const { weapon, distance, headshot, armor, helmet } = params;

  // Gentle falloff past effectiveRange down to 55% at maxRange
  let falloff = 1.0;
  if (distance > weapon.effectiveRange) {
    const t = Math.min(
      1,
      (distance - weapon.effectiveRange) / Math.max(1, weapon.maxRange - weapon.effectiveRange)
    );
    falloff = 1.0 - t * 0.45;
  }

  let raw = weapon.damage * falloff;
  if (headshot) {
    raw *= weapon.headshotMultiplier;
  }

  let armorLoss = 0;
  let helmetLoss = 0;

  if (headshot && helmet > 0) {
    const absorb = Math.min(helmet, raw * 0.38);
    helmetLoss = Math.round(absorb);
    raw -= absorb;
  } else if (!headshot && armor > 0) {
    const absorb = Math.min(armor, raw * 0.35);
    armorLoss = Math.round(absorb);
    raw -= absorb;
  }

  return {
    hpDamage: Math.max(1, Math.round(raw)),
    armorLoss,
    helmetLoss,
  };
}
