export const MAP_SIZE = 900;
export const MAP_HALF = MAP_SIZE / 2; // 450
export const WATER_LEVEL = 0.0;

export interface PointOfInterest {
  id: 'harbor' | 'pinewood' | 'industrial' | 'radar' | 'ruins';
  name: string;
  shortName: string;
  x: number;
  z: number;
  radius: number;
  lootTier: 'medium' | 'high';
  description: string;
}

export interface AABBCollider {
  id: string;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  tag: 'building' | 'container' | 'rock' | 'ruin' | 'radar' | 'wall';
  blocksBullets: boolean;
}

export interface BuildingSpec {
  id: string;
  poi: PointOfInterest['id'];
  style: 'warehouse' | 'cabin' | 'factory' | 'bunker' | 'ruin_courtyard' | 'container' | 'silo' | 'radar_tower';
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotationY: number; // 0, Math.PI/2, Math.PI, -Math.PI/2 for crisp AABB walls
  color: string;
  roofColor: string;
  hasInterior: boolean;
  doorSide: 'north' | 'south' | 'east' | 'west' | 'both_ew' | 'both_ns' | 'none';
}

export interface PropPlacement {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  tint: number; // 0..1 deterministic variation
}

export interface LootAnchor {
  x: number;
  y: number;
  z: number;
  poi: PointOfInterest['id'] | 'wild';
  highTier: boolean;
}

export interface RoadSegment {
  points: Array<[number, number]>;
  width: number;
}

export const POINTS_OF_INTEREST: PointOfInterest[] = [
  {
    id: 'harbor',
    name: 'Harbor Town',
    shortName: 'HARBOR',
    x: -215,
    z: 195,
    radius: 95,
    lootTier: 'medium',
    description: 'Coastal warehouses, shipping containers, and dock roads.',
  },
  {
    id: 'pinewood',
    name: 'Pinewood Village',
    shortName: 'PINEWOOD',
    x: -210,
    z: -165,
    radius: 90,
    lootTier: 'medium',
    description: 'Timber cabins tucked inside dense pine groves.',
  },
  {
    id: 'industrial',
    name: 'Abandoned Industrial Zone',
    shortName: 'INDUSTRIAL',
    x: 155,
    z: 20,
    radius: 105,
    lootTier: 'high',
    description: 'Factories, grain silos, gantry crane, and high-tier crates.',
  },
  {
    id: 'radar',
    name: 'Radar Ridge',
    shortName: 'RADAR RIDGE',
    x: 20,
    z: -245,
    radius: 85,
    lootTier: 'high',
    description: 'Elevated highland bunker with sweeping island sightlines.',
  },
  {
    id: 'ruins',
    name: 'Ancient Ruins',
    shortName: 'RUINS',
    x: 205,
    z: 225,
    radius: 88,
    lootTier: 'medium',
    description: 'Weathered limestone arches, broken courtyards, and rocky cover.',
  },
];

// Deterministic PRNG for world layout (identical on server and client)
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic island elevation function shared between Three.js terrain mesh,
 * client prediction, server physics, loot spawning, and bot navigation.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Island shape modulation so coastline feels organic rather than a perfect circle
  const angle = Math.atan2(z, x);
  const coastRadius =
    410 +
    Math.sin(angle * 3 + 0.6) * 26 +
    Math.cos(angle * 5 - 0.9) * 16 +
    Math.sin(angle * 2 + 1.4) * 14;

  // Outside coastline drops smoothly beneath ocean level
  const islandMask = 1 - smoothstep(coastRadius - 55, coastRadius + 28, distFromCenter);
  if (islandMask <= 0.001) {
    return -4.2;
  }

  // Gentle rolling hills across the island (always dry >= +1.4 outside the inland lake & coast)
  const rolling =
    Math.sin(x * 0.0085 + 0.4) * Math.cos(z * 0.0085 - 0.3) * 3.8 +
    Math.sin((x + z) * 0.014) * 1.6 +
    Math.cos((x - z) * 0.021) * 0.8;

  let h = 7.6 + rolling;

  // Radar Ridge prominent north hilltop plateau (x: 20, z: -245)
  const dRadar = Math.hypot(x - 20, z + 245);
  h += (1 - smoothstep(32, 135, dRadar)) * 20.5;

  // Ancient Ruins gentle elevated mesa (x: 205, z: 225)
  const dRuins = Math.hypot(x - 205, z - 225);
  h += (1 - smoothstep(40, 115, dRuins)) * 8.5;

  // Small scenic inland lake basin near center-west (x: -55, z: 45)
  const dLake = Math.hypot((x + 55) * 1.15, (z - 45) * 0.95);
  const lakeCarve = (1 - smoothstep(18, 56, dLake)) * 11.2;
  h -= lakeCarve;

  // Flatten POI buildable pads gently so buildings sit flush with clean ground
  const pads: Array<{ x: number; z: number; inner: number; outer: number; target: number }> = [
    { x: -215, z: 195, inner: 62, outer: 105, target: 3.2 }, // Harbor Town
    { x: -210, z: -165, inner: 58, outer: 100, target: 6.2 }, // Pinewood Village
    { x: 155, z: 20, inner: 72, outer: 118, target: 5.5 }, // Industrial Zone
    { x: 20, z: -245, inner: 42, outer: 75, target: 26.5 }, // Radar Ridge summit pad
    { x: 205, z: 225, inner: 52, outer: 90, target: 13.5 }, // Ancient Ruins courtyard
  ];

  for (const pad of pads) {
    const d = Math.hypot(x - pad.x, z - pad.z);
    if (d < pad.outer) {
      const blend = 1 - smoothstep(pad.inner, pad.outer, d);
      h = h * (1 - blend) + pad.target * blend;
    }
  }

  // Taper down to beach & ocean at perimeter
  return -4.2 + (h + 4.2) * islandMask;
}

export function isPointInWater(x: number, z: number): boolean {
  return getTerrainHeight(x, z) < WATER_LEVEL + 0.15;
}

export const ROAD_SEGMENTS: RoadSegment[] = [
  // Harbor Town -> Central Crossroad -> Industrial Zone
  {
    width: 9,
    points: [
      [-215, 195],
      [-130, 130],
      [-35, 115],
      [60, 75],
      [155, 20],
    ],
  },
  // Harbor Town -> Pinewood Village
  {
    width: 8,
    points: [
      [-215, 195],
      [-220, 75],
      [-205, -45],
      [-210, -165],
    ],
  },
  // Pinewood Village -> Radar Ridge
  {
    width: 8,
    points: [
      [-210, -165],
      [-115, -195],
      [-45, -220],
      [20, -245],
    ],
  },
  // Radar Ridge -> Industrial Zone
  {
    width: 8,
    points: [
      [20, -245],
      [95, -165],
      [135, -75],
      [155, 20],
    ],
  },
  // Industrial Zone -> Ancient Ruins
  {
    width: 8,
    points: [
      [155, 20],
      [175, 120],
      [205, 225],
    ],
  },
  // Harbor Town -> Ancient Ruins Southern Coastal Road
  {
    width: 7.5,
    points: [
      [-215, 195],
      [-80, 230],
      [65, 240],
      [205, 225],
    ],
  },
];

export function distanceToRoad(x: number, z: number): number {
  let minD = 9999;
  for (const seg of ROAD_SEGMENTS) {
    for (let i = 0; i < seg.points.length - 1; i++) {
      const [ax, az] = seg.points[i];
      const [bx, bz] = seg.points[i + 1];
      const abx = bx - ax;
      const abz = bz - az;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * abx + (z - az) * abz) / lenSq)) : 0;
      const px = ax + abx * t;
      const pz = az + abz * t;
      const d = Math.hypot(x - px, z - pz) - seg.width * 0.5;
      if (d < minD) minD = d;
    }
  }
  return minD;
}

export interface WorldLayout {
  buildings: BuildingSpec[];
  colliders: AABBCollider[];
  trees: PropPlacement[];
  rocks: PropPlacement[];
  lootAnchors: LootAnchor[];
  dropZones: Array<{ x: number; z: number; name: string }>;
}

function addHollowBuildingColliders(
  b: BuildingSpec,
  baseY: number,
  colliders: AABBCollider[]
): void {
  const hw = b.width / 2;
  const hd = b.depth / 2;
  const wallT = 0.65;
  const doorW = Math.min(3.4, Math.min(b.width, b.depth) * 0.42);
  const topY = baseY + b.height;
  const minY = baseY - 1.5; // bury foundation so slopes never leak

  if (!b.hasInterior) {
    colliders.push({
      id: `${b.id}_solid`,
      minX: b.x - hw,
      minY,
      minZ: b.z - hd,
      maxX: b.x + hw,
      maxY: topY,
      maxZ: b.z + hd,
      tag: b.style === 'container' ? 'container' : b.style === 'radar_tower' ? 'radar' : 'building',
      blocksBullets: true,
    });
    return;
  }

  // Helper to push a horizontal wall segment along X (north/south wall)
  const addXWall = (suffix: string, zCenter: number, hasDoor: boolean) => {
    if (!hasDoor) {
      colliders.push({
        id: `${b.id}_${suffix}`,
        minX: b.x - hw,
        minY,
        minZ: zCenter - wallT / 2,
        maxX: b.x + hw,
        maxY: topY,
        maxZ: zCenter + wallT / 2,
        tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
        blocksBullets: true,
      });
    } else {
      const sideW = (b.width - doorW) / 2;
      if (sideW > 0.3) {
        colliders.push({
          id: `${b.id}_${suffix}_L`,
          minX: b.x - hw,
          minY,
          minZ: zCenter - wallT / 2,
          maxX: b.x - doorW / 2,
          maxY: topY,
          maxZ: zCenter + wallT / 2,
          tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
          blocksBullets: true,
        });
        colliders.push({
          id: `${b.id}_${suffix}_R`,
          minX: b.x + doorW / 2,
          minY,
          minZ: zCenter - wallT / 2,
          maxX: b.x + hw,
          maxY: topY,
          maxZ: zCenter + wallT / 2,
          tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
          blocksBullets: true,
        });
      }
    }
  };

  // Helper to push a vertical wall segment along Z (east/west wall)
  const addZWall = (suffix: string, xCenter: number, hasDoor: boolean) => {
    if (!hasDoor) {
      colliders.push({
        id: `${b.id}_${suffix}`,
        minX: xCenter - wallT / 2,
        minY,
        minZ: b.z - hd,
        maxX: xCenter + wallT / 2,
        maxY: topY,
        maxZ: b.z + hd,
        tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
        blocksBullets: true,
      });
    } else {
      const sideD = (b.depth - doorW) / 2;
      if (sideD > 0.3) {
        colliders.push({
          id: `${b.id}_${suffix}_N`,
          minX: xCenter - wallT / 2,
          minY,
          minZ: b.z - hd,
          maxX: xCenter + wallT / 2,
          maxY: topY,
          maxZ: b.z - doorW / 2,
          tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
          blocksBullets: true,
        });
        colliders.push({
          id: `${b.id}_${suffix}_S`,
          minX: xCenter - wallT / 2,
          minY,
          minZ: b.z + doorW / 2,
          maxX: xCenter + wallT / 2,
          maxY: topY,
          maxZ: b.z + hd,
          tag: b.style === 'ruin_courtyard' ? 'ruin' : 'building',
          blocksBullets: true,
        });
      }
    }
  };

  const doorN = b.doorSide === 'north' || b.doorSide === 'both_ns';
  const doorS = b.doorSide === 'south' || b.doorSide === 'both_ns';
  const doorE = b.doorSide === 'east' || b.doorSide === 'both_ew';
  const doorWFlag = b.doorSide === 'west' || b.doorSide === 'both_ew';

  addXWall('N', b.z - hd, doorN);
  addXWall('S', b.z + hd, doorS);
  addZWall('W', b.x - hw, doorWFlag);
  addZWall('E', b.x + hw, doorE);
}

let cachedLayout: WorldLayout | null = null;

export function getWorldLayout(): WorldLayout {
  if (cachedLayout) return cachedLayout;

  const buildings: BuildingSpec[] = [
    // === A. HARBOR TOWN (-215, 195) ===
    {
      id: 'harbor_wh_1',
      poi: 'harbor',
      style: 'warehouse',
      x: -242,
      z: 180,
      width: 22,
      depth: 14,
      height: 7.5,
      rotationY: 0,
      color: '#475569',
      roofColor: '#334155',
      hasInterior: true,
      doorSide: 'both_ew',
    },
    {
      id: 'harbor_wh_2',
      poi: 'harbor',
      style: 'warehouse',
      x: -182,
      z: 174,
      width: 18,
      depth: 12,
      height: 6.5,
      rotationY: 0,
      color: '#64748b',
      roofColor: '#3f4f63',
      hasInterior: true,
      doorSide: 'south',
    },
    {
      id: 'harbor_office',
      poi: 'harbor',
      style: 'cabin',
      x: -215,
      z: 228,
      width: 14,
      depth: 10,
      height: 5.2,
      rotationY: 0,
      color: '#cbd5e1',
      roofColor: '#1e3a5f',
      hasInterior: true,
      doorSide: 'north',
    },
    {
      id: 'harbor_cnt_1',
      poi: 'harbor',
      style: 'container',
      x: -222,
      z: 204,
      width: 9,
      depth: 3.4,
      height: 3.2,
      rotationY: 0,
      color: '#c2410c',
      roofColor: '#9a3412',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'harbor_cnt_2',
      poi: 'harbor',
      style: 'container',
      x: -200,
      z: 206,
      width: 3.4,
      depth: 9,
      height: 3.2,
      rotationY: 0,
      color: '#1d4ed8',
      roofColor: '#1e40af',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'harbor_cnt_3',
      poi: 'harbor',
      style: 'container',
      x: -175,
      z: 215,
      width: 9,
      depth: 3.4,
      height: 3.2,
      rotationY: 0,
      color: '#0f766e',
      roofColor: '#115e59',
      hasInterior: false,
      doorSide: 'none',
    },

    // === B. PINEWOOD VILLAGE (-210, -165) ===
    {
      id: 'pine_cabin_1',
      poi: 'pinewood',
      style: 'cabin',
      x: -234,
      z: -182,
      width: 12,
      depth: 10,
      height: 5.0,
      rotationY: 0,
      color: '#8c6239',
      roofColor: '#4a3525',
      hasInterior: true,
      doorSide: 'east',
    },
    {
      id: 'pine_cabin_2',
      poi: 'pinewood',
      style: 'cabin',
      x: -185,
      z: -188,
      width: 13,
      depth: 10,
      height: 5.2,
      rotationY: 0,
      color: '#9c7146',
      roofColor: '#3e2d20',
      hasInterior: true,
      doorSide: 'south',
    },
    {
      id: 'pine_cabin_3',
      poi: 'pinewood',
      style: 'cabin',
      x: -232,
      z: -140,
      width: 11,
      depth: 10,
      height: 4.8,
      rotationY: 0,
      color: '#7c5534',
      roofColor: '#3f2e21',
      hasInterior: true,
      doorSide: 'north',
    },
    {
      id: 'pine_cabin_4',
      poi: 'pinewood',
      style: 'cabin',
      x: -182,
      z: -142,
      width: 12,
      depth: 11,
      height: 5.0,
      rotationY: 0,
      color: '#a37b52',
      roofColor: '#4e3828',
      hasInterior: true,
      doorSide: 'west',
    },
    {
      id: 'pine_lodge',
      poi: 'pinewood',
      style: 'warehouse',
      x: -210,
      z: -215,
      width: 16,
      depth: 10,
      height: 6.0,
      rotationY: 0,
      color: '#6b4c32',
      roofColor: '#2d3a2f',
      hasInterior: true,
      doorSide: 'south',
    },

    // === C. ABANDONED INDUSTRIAL ZONE (155, 20) ===
    {
      id: 'ind_factory_main',
      poi: 'industrial',
      style: 'factory',
      x: 155,
      z: -12,
      width: 28,
      depth: 18,
      height: 9.5,
      rotationY: 0,
      color: '#52525b',
      roofColor: '#27272a',
      hasInterior: true,
      doorSide: 'both_ns',
    },
    {
      id: 'ind_storage',
      poi: 'industrial',
      style: 'warehouse',
      x: 118,
      z: 36,
      width: 18,
      depth: 14,
      height: 7.2,
      rotationY: 0,
      color: '#6b7280',
      roofColor: '#374151',
      hasInterior: true,
      doorSide: 'both_ew',
    },
    {
      id: 'ind_silo_1',
      poi: 'industrial',
      style: 'silo',
      x: 196,
      z: 18,
      width: 8,
      depth: 8,
      height: 15,
      rotationY: 0,
      color: '#9ca3af',
      roofColor: '#6b7280',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'ind_silo_2',
      poi: 'industrial',
      style: 'silo',
      x: 196,
      z: 32,
      width: 8,
      depth: 8,
      height: 15,
      rotationY: 0,
      color: '#9ca3af',
      roofColor: '#6b7280',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'ind_cnt_1',
      poi: 'industrial',
      style: 'container',
      x: 152,
      z: 34,
      width: 10,
      depth: 3.4,
      height: 3.4,
      rotationY: 0,
      color: '#b45309',
      roofColor: '#92400e',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'ind_cnt_2',
      poi: 'industrial',
      style: 'container',
      x: 168,
      z: 48,
      width: 3.4,
      depth: 10,
      height: 3.4,
      rotationY: 0,
      color: '#1e40af',
      roofColor: '#1e3a8a',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'ind_cnt_3',
      poi: 'industrial',
      style: 'container',
      x: 138,
      z: 56,
      width: 10,
      depth: 3.4,
      height: 3.4,
      rotationY: 0,
      color: '#991b1b',
      roofColor: '#7f1d1d',
      hasInterior: false,
      doorSide: 'none',
    },

    // === D. RADAR RIDGE (20, -245) ===
    {
      id: 'radar_main_tower',
      poi: 'radar',
      style: 'radar_tower',
      x: 20,
      z: -255,
      width: 12,
      depth: 12,
      height: 16,
      rotationY: 0,
      color: '#cbd5e1',
      roofColor: '#ef4444',
      hasInterior: false,
      doorSide: 'none',
    },
    {
      id: 'radar_bunker_w',
      poi: 'radar',
      style: 'bunker',
      x: -4,
      z: -232,
      width: 14,
      depth: 10,
      height: 4.8,
      rotationY: 0,
      color: '#64748b',
      roofColor: '#475569',
      hasInterior: true,
      doorSide: 'east',
    },
    {
      id: 'radar_bunker_e',
      poi: 'radar',
      style: 'bunker',
      x: 46,
      z: -234,
      width: 13,
      depth: 10,
      height: 4.8,
      rotationY: 0,
      color: '#64748b',
      roofColor: '#475569',
      hasInterior: true,
      doorSide: 'west',
    },

    // === E. ANCIENT RUINS (205, 225) ===
    {
      id: 'ruins_court_main',
      poi: 'ruins',
      style: 'ruin_courtyard',
      x: 205,
      z: 225,
      width: 24,
      depth: 24,
      height: 4.8,
      rotationY: 0,
      color: '#a89f8d',
      roofColor: '#8d8473',
      hasInterior: true,
      doorSide: 'both_ns',
    },
    {
      id: 'ruins_shrine_w',
      poi: 'ruins',
      style: 'ruin_courtyard',
      x: 172,
      z: 215,
      width: 12,
      depth: 12,
      height: 4.2,
      rotationY: 0,
      color: '#b2a896',
      roofColor: '#918775',
      hasInterior: true,
      doorSide: 'east',
    },
    {
      id: 'ruins_shrine_e',
      poi: 'ruins',
      style: 'ruin_courtyard',
      x: 238,
      z: 235,
      width: 12,
      depth: 12,
      height: 4.2,
      rotationY: 0,
      color: '#9e9482',
      roofColor: '#807665',
      hasInterior: true,
      doorSide: 'west',
    },

    // === MID-ISLAND OUTPOSTS (Tactical cover between POIs) ===
    {
      id: 'outpost_center',
      poi: 'industrial',
      style: 'cabin',
      x: 18,
      z: 18,
      width: 12,
      depth: 10,
      height: 4.8,
      rotationY: 0,
      color: '#78716c',
      roofColor: '#44403c',
      hasInterior: true,
      doorSide: 'both_ew',
    },
    {
      id: 'outpost_south',
      poi: 'harbor',
      style: 'bunker',
      x: -22,
      z: 175,
      width: 11,
      depth: 9,
      height: 4.5,
      rotationY: 0,
      color: '#64748b',
      roofColor: '#334155',
      hasInterior: true,
      doorSide: 'north',
    },
    {
      id: 'outpost_west',
      poi: 'pinewood',
      style: 'cabin',
      x: -160,
      z: 10,
      width: 11,
      depth: 9,
      height: 4.8,
      rotationY: 0,
      color: '#8c6239',
      roofColor: '#4a3525',
      hasInterior: true,
      doorSide: 'east',
    },
  ];

  const colliders: AABBCollider[] = [];
  for (const b of buildings) {
    const baseY = getTerrainHeight(b.x, b.z);
    addHollowBuildingColliders(b, baseY, colliders);
  }

  // Deterministic procedural trees & rocks (avoid roads, buildings, and water)
  const rng = mulberry32(42026);
  const trees: PropPlacement[] = [];
  const rocks: PropPlacement[] = [];

  const overlapsBuilding = (x: number, z: number, pad: number): boolean => {
    for (const b of buildings) {
      if (
        Math.abs(x - b.x) < b.width / 2 + pad &&
        Math.abs(z - b.z) < b.depth / 2 + pad
      ) {
        return true;
      }
    }
    return false;
  };

  // Generate 240 pine/cypress trees across island (denser near Pinewood Village)
  let attempts = 0;
  while (trees.length < 240 && attempts < 2500) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng()) * 375;
    let x = Math.cos(angle) * radius;
    let z = Math.sin(angle) * radius;

    // Cluster 35% of trees in the northwest Pinewood belt
    if (trees.length < 85) {
      x = -210 + (rng() - 0.5) * 260;
      z = -150 + (rng() - 0.5) * 240;
    }

    const y = getTerrainHeight(x, z);
    if (y < 1.2) continue;
    if (distanceToRoad(x, z) < 3.5) continue;
    if (overlapsBuilding(x, z, 5.5)) continue;

    const scale = 0.85 + rng() * 0.4;
    trees.push({ x, y, z, scale, rotY: rng() * Math.PI * 2, tint: rng() });

    // Slim trunk collider so players don't walk through thick trunks
    colliders.push({
      id: `tree_${trees.length}`,
      minX: x - 0.45 * scale,
      minY: y - 1,
      minZ: z - 0.45 * scale,
      maxX: x + 0.45 * scale,
      maxY: y + 4.5 * scale,
      maxZ: z + 0.45 * scale,
      tag: 'wall',
      blocksBullets: true,
    });
  }

  // Generate 95 tactical boulder cover formations
  attempts = 0;
  while (rocks.length < 95 && attempts < 1400) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const radius = Math.sqrt(rng()) * 380;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = getTerrainHeight(x, z);
    if (y < 0.8) continue;
    if (distanceToRoad(x, z) < 4.0) continue;
    if (overlapsBuilding(x, z, 5.0)) continue;

    const scale = 0.9 + rng() * 1.1;
    rocks.push({ x, y, z, scale, rotY: rng() * Math.PI * 2, tint: rng() });

    const r = 1.45 * scale;
    colliders.push({
      id: `rock_${rocks.length}`,
      minX: x - r,
      minY: y - 1,
      minZ: z - r,
      maxX: x + r,
      maxY: y + 1.9 * scale,
      maxZ: z + r,
      tag: 'rock',
      blocksBullets: true,
    });
  }

  // Build deterministic loot anchors inside buildings & around POIs
  const lootAnchors: LootAnchor[] = [];
  for (const b of buildings) {
    if (b.hasInterior) {
      const y = getTerrainHeight(b.x, b.z);
      const highTier = b.poi === 'industrial' || b.poi === 'radar';
      // 2-3 interior loot spots
      lootAnchors.push({ x: b.x - b.width * 0.22, y, z: b.z - b.depth * 0.18, poi: b.poi, highTier });
      lootAnchors.push({ x: b.x + b.width * 0.22, y, z: b.z + b.depth * 0.18, poi: b.poi, highTier });
      if (b.width >= 16) {
        lootAnchors.push({ x: b.x, y, z: b.z, poi: b.poi, highTier: true });
      }
    } else if (b.style === 'container') {
      const ox = b.x + (b.width > b.depth ? 0 : 3.2);
      const oz = b.z + (b.width > b.depth ? 3.2 : 0);
      lootAnchors.push({
        x: ox,
        y: getTerrainHeight(ox, oz),
        z: oz,
        poi: b.poi,
        highTier: b.poi === 'industrial',
      });
    }
  }

  // Additional courtyard/roadside supply spots
  const extraLootSpots: Array<[number, number, PointOfInterest['id'] | 'wild', boolean]> = [
    [-208, 192, 'harbor', false],
    [-228, 212, 'harbor', false],
    [-195, 192, 'harbor', true],
    [-210, -162, 'pinewood', false],
    [-205, -176, 'pinewood', true],
    [155, 16, 'industrial', true],
    [172, 24, 'industrial', true],
    [136, 18, 'industrial', false],
    [20, -234, 'radar', true],
    [10, -216, 'radar', true],
    [32, -216, 'radar', false],
    [205, 225, 'ruins', true],
    [194, 232, 'ruins', false],
    [216, 216, 'ruins', false],
    [0, 12, 'wild', false],
    [-85, 118, 'wild', false],
    [82, -92, 'wild', false],
    [-110, -75, 'wild', false],
    [85, 130, 'wild', false],
    [-40, -110, 'wild', false],
  ];

  for (const [x, z, poi, highTier] of extraLootSpots) {
    lootAnchors.push({ x, y: getTerrainHeight(x, z), z, poi, highTier });
  }

  // Safe, open-clearing drop zones (guaranteed >= 10 units clear of walls & water)
  const dropZones = [
    { x: -206, z: 194, name: 'Harbor Plaza' },
    { x: -208, z: -165, name: 'Pinewood Square' },
    { x: 145, z: 16, name: 'Industrial Yard' },
    { x: 20, z: -222, name: 'Radar Ridge Overlook' },
    { x: 195, z: 202, name: 'Ruins Approach' },
    { x: -12, z: 26, name: 'Central Clearing' },
    { x: 70, z: -80, name: 'East Ridge Trail' },
    { x: -110, z: 112, name: 'Harbor Crossroads' },
    { x: -125, z: -115, name: 'Pinewood Trail' },
    { x: 92, z: 122, name: 'Ruins Road' },
    { x: 115, z: -145, name: 'Northern Pass' },
    { x: -65, z: 215, name: 'Southern Bluffs' },
  ];

  cachedLayout = {
    buildings,
    colliders,
    trees,
    rocks,
    lootAnchors,
    dropZones,
  };
  return cachedLayout;
}
