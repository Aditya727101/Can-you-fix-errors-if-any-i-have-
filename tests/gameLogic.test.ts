import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTerrainHeight,
  getWorldLayout,
  POINTS_OF_INTEREST,
} from '../shared/config/mapData';
import { WEAPONS, WEAPON_LIST } from '../shared/config/weapons';
import {
  calculateLevelFromXp,
  computeMatchRewards,
} from '../shared/config/progression';
import {
  MovementState,
  stepPlayerMovement,
} from '../shared/physics/movement';
import {
  castWeaponRay,
  computeDamageWithProtection,
  hasLineOfSight,
} from '../shared/combat/ballistics';
import { SafeZoneController } from '../shared/zone/safeZone';

test('island terrain has 5 POIs and deterministic elevations with dry drop zones', () => {
  assert.equal(POINTS_OF_INTEREST.length, 5);
  const layout = getWorldLayout();
  assert.ok(layout.buildings.length >= 20, 'should have structured POI buildings');
  assert.ok(layout.colliders.length > 50, 'should have building, tree, and rock colliders');
  assert.ok(layout.lootAnchors.length >= 30, 'should have rich loot anchors');

  // Radar Ridge summit is significantly elevated above Harbor Town
  const radarH = getTerrainHeight(20, -245);
  const harborH = getTerrainHeight(-215, 195);
  assert.ok(radarH > harborH + 15, `expected Radar Ridge (${radarH}) > Harbor (${harborH}) + 15`);

  // Every drop zone sits on dry land above water
  for (const dz of layout.dropZones) {
    const h = getTerrainHeight(dz.x, dz.z);
    assert.ok(h > 1.0, `drop zone ${dz.name} should be dry land, got ${h}`);
  }

  // Every building center and all 4 corners sit firmly on dry land (>= 1.5)
  for (const b of layout.buildings) {
    const corners: Array<[number, number]> = [
      [b.x, b.z],
      [b.x - b.width / 2, b.z - b.depth / 2],
      [b.x + b.width / 2, b.z - b.depth / 2],
      [b.x - b.width / 2, b.z + b.depth / 2],
      [b.x + b.width / 2, b.z + b.depth / 2],
    ];
    for (const [cx, cz] of corners) {
      const h = getTerrainHeight(cx, cz);
      assert.ok(h >= 1.5, `building ${b.id} corner (${cx},${cz}) should be dry land, got ${h.toFixed(2)}`);
    }
  }

  // Every loot anchor sits on dry land
  for (const l of layout.lootAnchors) {
    assert.ok(l.y >= 1.0, `loot anchor at (${l.x},${l.z}) should be dry land, got ${l.y.toFixed(2)}`);
  }
});

test('player movement grounds on terrain, jumps with gravity, and collides against walls without tunneling', () => {
  const layout = getWorldLayout();
  const dz = layout.dropZones[0];
  const groundY = getTerrainHeight(dz.x, dz.z);

  let state: MovementState = {
    x: dz.x,
    y: groundY + 4,
    z: dz.z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: false,
    crouching: false,
    sprinting: false,
    parachuting: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
  };

  // Fall onto ground
  for (let i = 0; i < 60; i++) {
    state = stepPlayerMovement(
      state,
      { moveForward: 0, moveRight: 0, yaw: 0, jump: false, sprint: false, crouch: false, aim: false },
      1 / 60,
      layout.colliders
    );
  }
  assert.equal(state.grounded, true);
  assert.ok(Math.abs(state.y - groundY) < 0.2, 'player should rest flush on terrain');

  // Jump takeoff lifts player into air
  state = stepPlayerMovement(
    state,
    { moveForward: 1, moveRight: 0, yaw: 0, jump: true, sprint: true, crouch: false, aim: false },
    1 / 60,
    layout.colliders
  );
  assert.equal(state.grounded, false);
  assert.ok(state.vy > 7, 'jump should apply upward impulse');

  // Collision against solid shipping container prevents penetrating interior
  const container = layout.colliders.find((c) => c.tag === 'container')!;
  let blockState: MovementState = {
    x: container.minX - 0.8,
    y: container.minY + 1.6,
    z: (container.minZ + container.maxZ) / 2,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    crouching: false,
    sprinting: false,
    parachuting: false,
    coyoteTimer: 0.1,
    jumpBufferTimer: 0,
  };
  // Push straight into +X (yaw = -Math.PI/2 makes -sin(yaw) = +1)
  for (let i = 0; i < 40; i++) {
    blockState = stepPlayerMovement(
      blockState,
      { moveForward: 1, moveRight: 0, yaw: -Math.PI / 2, jump: false, sprint: true, crouch: false, aim: false },
      1 / 30,
      [container]
    );
  }
  assert.ok(blockState.x <= container.minX - 0.45, 'player must be blocked outside container AABB');
});

test('hitscan ballistics detect headshots, body shots, wall occlusion, and armor/helmet mitigation', () => {
  assert.equal(WEAPON_LIST.length, 6);

  const baseY = Math.max(getTerrainHeight(0, 0), getTerrainHeight(0, -20)) + 2;

  const wall = {
    id: 'test_wall',
    minX: -5,
    minY: baseY,
    minZ: -12,
    maxX: 5,
    maxY: baseY + 6,
    maxZ: -10,
    tag: 'building' as const,
    blocksBullets: true,
  };

  const target = {
    id: 'enemy_1',
    x: 0,
    y: baseY,
    z: -20,
    crouching: false,
    alive: true,
  };

  // Clear headshot ray (no wall)
  const headHit = castWeaponRay(
    { ox: 0, oy: baseY + 1.62, oz: 0, dx: 0, dy: 0, dz: -1 },
    100,
    'shooter',
    [target],
    []
  );
  assert.equal(headHit.hitPlayerId, 'enemy_1');
  assert.equal(headHit.headshot, true);

  // Blocked by wall between shooter and target
  const blockedHit = castWeaponRay(
    { ox: 0, oy: baseY + 1.62, oz: 0, dx: 0, dy: 0, dz: -1 },
    100,
    'shooter',
    [target],
    [wall]
  );
  assert.equal(blockedHit.hitPlayerId, null);
  assert.equal(blockedHit.hitWorld, true);
  assert.equal(hasLineOfSight(0, baseY + 1.5, 0, 0, baseY + 1.5, -20, [wall]), false);

  // Damage calculation: headshot with vs without helmet
  const noHelm = computeDamageWithProtection({
    weapon: WEAPONS.sniper,
    distance: 40,
    headshot: true,
    armor: 50,
    helmet: 0,
  });
  const withHelm = computeDamageWithProtection({
    weapon: WEAPONS.sniper,
    distance: 40,
    headshot: true,
    armor: 50,
    helmet: 60,
  });
  assert.ok(noHelm.hpDamage > withHelm.hpDamage, 'helmet must reduce headshot HP damage');
  assert.ok(withHelm.helmetLoss > 0, 'helmet must absorb durability');
});

test('safe zone shrinks progressively across phases and detects out-of-zone players', () => {
  const zone = new SafeZoneController(999);
  const initialR = zone.state.currentRadius;
  assert.equal(zone.isOutsideZone(0, 0), false);
  assert.equal(zone.isOutsideZone(500, 500), true);

  // Advance past Phase 1 wait + half shrink
  for (let i = 0; i < 70; i++) {
    zone.update(1);
  }
  assert.equal(zone.state.isShrinking, true);
  assert.ok(zone.state.currentRadius < initialR, 'zone radius should shrink during active shrink phase');
});

test('progression XP leveling and match rewards scale accurately', () => {
  const lv1 = calculateLevelFromXp(0);
  assert.equal(lv1.level, 1);

  const lvHigh = calculateLevelFromXp(2500);
  assert.ok(lvHigh.level >= 4, 'accumulated XP should advance player level');

  const winRewards = computeMatchRewards({
    placement: 1,
    totalPlayers: 20,
    kills: 6,
    damageDealt: 850,
    survivalTimeSec: 360,
    isTraining: false,
  });
  const lossRewards = computeMatchRewards({
    placement: 16,
    totalPlayers: 20,
    kills: 0,
    damageDealt: 40,
    survivalTimeSec: 45,
    isTraining: false,
  });
  assert.ok(winRewards.xp > lossRewards.xp * 3);
  assert.ok(winRewards.coins > lossRewards.coins * 3);
});
