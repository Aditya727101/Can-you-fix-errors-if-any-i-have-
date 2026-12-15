import { AABBCollider, getTerrainHeight, MAP_HALF } from '../config/mapData';

export const PLAYER_RADIUS = 0.52;
export const PLAYER_HEIGHT_STAND = 1.85;
export const PLAYER_HEIGHT_CROUCH = 1.25;
export const GRAVITY = 24.0;
export const JUMP_VELOCITY = 8.9;
export const WALK_SPEED = 6.8;
export const SPRINT_SPEED = 10.2;
export const CROUCH_SPEED = 3.9;
export const AIM_SPEED_MULT = 0.62;
export const PARACHUTE_FALL_SPEED = 11.5;
export const PARACHUTE_GLIDE_SPEED = 16.5;

export interface MovementState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  parachuting: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
}

export interface MovementInput {
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  yaw: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
  aim: boolean;
  weaponSpeedMult?: number;
}

/**
 * Shared deterministic player movement and AABB sliding collision solver.
 * Used identically by client prediction and authoritative server validation.
 */
export function stepPlayerMovement(
  state: MovementState,
  input: MovementInput,
  dt: number,
  colliders: AABBCollider[]
): MovementState {
  const clampedDt = Math.min(Math.max(dt, 0.001), 0.1);

  // Normalize horizontal movement vector
  let fwd = Math.max(-1, Math.min(1, input.moveForward));
  let right = Math.max(-1, Math.min(1, input.moveRight));
  const len = Math.hypot(fwd, right);
  if (len > 1) {
    fwd /= len;
    right /= len;
  }

  // Camera-relative world XZ movement direction
  // Convention: yaw = 0 faces -Z; sin(yaw) points -X, cos(yaw) points -Z
  const sinY = Math.sin(input.yaw);
  const cosY = Math.cos(input.yaw);
  const wishX = -sinY * fwd + cosY * right;
  const wishZ = -cosY * fwd - sinY * right;

  let next = { ...state };
  next.crouching = input.crouch && !next.parachuting;
  next.sprinting = input.sprint && !next.crouching && !input.aim && fwd > 0.25 && !next.parachuting;

  // Parachute descent handling
  if (next.parachuting) {
    const accel = 4.5;
    const blend = 1 - Math.exp(-accel * clampedDt);
    next.vx += (wishX * PARACHUTE_GLIDE_SPEED - next.vx) * blend;
    next.vz += (wishZ * PARACHUTE_GLIDE_SPEED - next.vz) * blend;
    next.vy = -PARACHUTE_FALL_SPEED;

    next.x += next.vx * clampedDt;
    next.z += next.vz * clampedDt;
    next.y += next.vy * clampedDt;

    const bound = MAP_HALF - 32;
    next.x = Math.max(-bound, Math.min(bound, next.x));
    next.z = Math.max(-bound, Math.min(bound, next.z));

    const groundY = Math.max(-0.5, getTerrainHeight(next.x, next.z));
    if (next.y <= groundY + 0.15) {
      next.y = groundY;
      next.vy = 0;
      next.grounded = true;
      next.parachuting = false;
    }
    return next;
  }

  // Ground/air movement speed
  const baseSpeed = next.crouching
    ? CROUCH_SPEED
    : next.sprinting
    ? SPRINT_SPEED
    : WALK_SPEED;
  const aimMult = input.aim ? AIM_SPEED_MULT : 1.0;
  const wMult = input.weaponSpeedMult ?? 1.0;
  const maxSpeed = baseSpeed * aimMult * wMult;

  const targetVx = wishX * maxSpeed;
  const targetVz = wishZ * maxSpeed;

  // Responsive acceleration on ground, slightly lighter control in air
  const accelRate = next.grounded ? (len > 0.05 ? 16 : 14) : 5.5;
  const blend = 1 - Math.exp(-accelRate * clampedDt);
  next.vx += (targetVx - next.vx) * blend;
  next.vz += (targetVz - next.vz) * blend;

  // Coyote time & jump buffer
  next.coyoteTimer = next.grounded ? 0.11 : Math.max(0, next.coyoteTimer - clampedDt);
  if (input.jump) {
    next.jumpBufferTimer = 0.12;
  } else {
    next.jumpBufferTimer = Math.max(0, next.jumpBufferTimer - clampedDt);
  }

  if (next.jumpBufferTimer > 0 && next.coyoteTimer > 0) {
    next.vy = JUMP_VELOCITY;
    next.grounded = false;
    next.coyoteTimer = 0;
    next.jumpBufferTimer = 0;
    next.crouching = false;
  }

  // Gravity
  next.vy -= GRAVITY * clampedDt;
  if (next.vy < -36) next.vy = -36;

  // Integrate horizontal & resolve AABB collisions
  next.x += next.vx * clampedDt;
  next.z += next.vz * clampedDt;

  const playerHeight = next.crouching ? PLAYER_HEIGHT_CROUCH : PLAYER_HEIGHT_STAND;
  resolveHorizontalCollisions(next, playerHeight, colliders);

  // Integrate vertical
  next.y += next.vy * clampedDt;

  // Clamp inside playable coastal perimeter
  const playLimit = MAP_HALF - 28;
  if (next.x < -playLimit) {
    next.x = -playLimit;
    next.vx = Math.max(0, next.vx);
  } else if (next.x > playLimit) {
    next.x = playLimit;
    next.vx = Math.min(0, next.vx);
  }
  if (next.z < -playLimit) {
    next.z = -playLimit;
    next.vz = Math.max(0, next.vz);
  } else if (next.z > playLimit) {
    next.z = playLimit;
    next.vz = Math.min(0, next.vz);
  }

  // Ground detection (terrain + top surfaces of colliders/containers)
  const terrainY = Math.max(-0.85, getTerrainHeight(next.x, next.z));
  let floorY = terrainY;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (
      next.x + PLAYER_RADIUS > c.minX &&
      next.x - PLAYER_RADIUS < c.maxX &&
      next.z + PLAYER_RADIUS > c.minZ &&
      next.z - PLAYER_RADIUS < c.maxZ
    ) {
      // Standing on top of a container or rock
      if (state.y >= c.maxY - 0.35 && c.maxY > floorY) {
        floorY = c.maxY;
      }
    }
  }

  if (next.y <= floorY) {
    next.y = floorY;
    next.vy = 0;
    next.grounded = true;
  } else {
    // Small downward snap on gentle downhill slopes when walking
    if (state.grounded && next.vy <= 0 && next.y - floorY < 0.35) {
      next.y = floorY;
      next.vy = 0;
      next.grounded = true;
    } else {
      next.grounded = false;
    }
  }

  return next;
}

function resolveHorizontalCollisions(
  state: MovementState,
  playerHeight: number,
  colliders: AABBCollider[]
): void {
  const r = PLAYER_RADIUS;
  // Two resolution passes prevent corner tunneling or wedging
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      // Vertical overlap check (skip if standing cleanly on top or completely below)
      if (state.y + playerHeight <= c.minY + 0.05 || state.y >= c.maxY - 0.35) {
        continue;
      }

      // Closest point on AABB XZ footprint to player center
      const closestX = Math.max(c.minX, Math.min(state.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(state.z, c.maxZ));

      const dx = state.x - closestX;
      const dz = state.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < r * r) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const overlap = r - dist;
          const nx = dx / dist;
          const nz = dz / dist;
          state.x += nx * overlap;
          state.z += nz * overlap;
          const vn = state.vx * nx + state.vz * nz;
          if (vn < 0) {
            state.vx -= vn * nx;
            state.vz -= vn * nz;
          }
        } else {
          // Player center somehow inside AABB: eject along shallowest axis
          const penLeft = Math.abs(state.x - c.minX);
          const penRight = Math.abs(c.maxX - state.x);
          const penFront = Math.abs(state.z - c.minZ);
          const penBack = Math.abs(c.maxZ - state.z);
          const minPen = Math.min(penLeft, penRight, penFront, penBack);
          if (minPen === penLeft) state.x = c.minX - r;
          else if (minPen === penRight) state.x = c.maxX + r;
          else if (minPen === penFront) state.z = c.minZ - r;
          else state.z = c.maxZ + r;
        }
      }
    }
  }
}
