import * as THREE from 'three';
import {
  BuildingSpec,
  distanceToRoad,
  getTerrainHeight,
  getWorldLayout,
  WATER_LEVEL,
} from '../../shared/config/mapData';
import { GraphicsQuality } from '../services/progressionStore';
import { getSurfaceNoiseTexture } from './models';

export interface IslandSceneObjects {
  root: THREE.Group;
  radarDishPivot: THREE.Object3D | null;
  waterMesh: THREE.Mesh;
  safeZoneWall: THREE.Mesh;
  safeZoneRing: THREE.Mesh;
  foliageGroups: THREE.Object3D[];
  applyQuality: (quality: GraphicsQuality) => void;
}

/**
 * Generates the complete 900x900 stylized low-poly sunlit island, 5 POIs,
 * roads, coastal waters, instanced pine forests, boulders, and 3D storm wall.
 */
export function buildIslandScene(maxAnisotropy: number, shadowsEnabled: boolean): IslandSceneObjects {
  const root = new THREE.Group();
  const layout = getWorldLayout();
  const noiseBump = getSurfaceNoiseTexture(maxAnisotropy);
  const foliageGroups: THREE.Object3D[] = [];
  let radarDishPivot: THREE.Object3D | null = null;

  // 1. Sculpted Multi-Biome Low-Poly Island Terrain (1400x1400 extending into ocean)
  const terrainSize = 1400;
  const segs = 128;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cSand = new THREE.Color('#d8c394');
  const cGrass = new THREE.Color('#5a8646');
  const cLush = new THREE.Color('#446d3a');
  const cHighland = new THREE.Color('#778069');
  const cRock = new THREE.Color('#75767a');
  const cRoad = new THREE.Color('#5b5e63');
  const cSeabed = new THREE.Color('#1f4e66');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = getTerrainHeight(x, z);
    posAttr.setY(i, h);

    const roadD = distanceToRoad(x, z);
    if (h < -0.2) {
      tmpColor.copy(cSeabed);
    } else if (roadD < 0.8 && h > 0.6) {
      tmpColor.copy(cRoad);
    } else if (h < 1.9) {
      tmpColor.copy(cSand);
    } else if (h > 19.5) {
      tmpColor.copy(cHighland).lerp(cRock, Math.min(1, (h - 19.5) / 10));
    } else {
      // Subtle biome variation: Pinewood NW darker lush green, Ruins SE warmer meadow
      const nwFactor = Math.max(0, Math.min(1, (-x - z) / 500 + 0.5));
      tmpColor.copy(cGrass).lerp(cLush, nwFactor * 0.72);
      if (roadD < 3.5) {
        tmpColor.lerp(cSand, 0.25);
      }
    }

    // Subtle deterministic tonal grain so flat-shaded low-poly facets pop crisply
    const grain = (Math.sin(x * 0.13) * Math.cos(z * 0.13)) * 0.035;
    colors[i * 3] = Math.max(0, Math.min(1, tmpColor.r + grain));
    colors[i * 3 + 1] = Math.max(0, Math.min(1, tmpColor.g + grain));
    colors[i * 3 + 2] = Math.max(0, Math.min(1, tmpColor.b + grain));
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    flatShading: true,
    bumpMap: noiseBump,
    bumpScale: 0.12,
  });

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // 2. Surrounding Ocean & Central Lake Surface
  const waterGeo = new THREE.PlaneGeometry(2400, 2400, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1b7ea8,
    roughness: 0.22,
    metalness: 0.35,
    transparent: true,
    opacity: 0.88,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  root.add(waterMesh);

  // 3. Build Composite Multi-Part Buildings for all 5 POIs
  for (const b of layout.buildings) {
    const built = createBuildingGroup(b, noiseBump, shadowsEnabled);
    root.add(built.group);
    if (built.radarPivot) {
      radarDishPivot = built.radarPivot;
    }
  }

  // Harbor Town wooden pier & Industrial gantry crane landmarks
  root.add(createHarborPier(shadowsEnabled));
  root.add(createIndustrialCrane(shadowsEnabled));

  // 4. Instanced Layered Low-Poly Pine Trees (240 trees, 3 instanced parts: trunk + 2 foliage cones)
  const treeCount = layout.trees.length;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.44, 2.8, 6);
  trunkGeo.translate(0, 1.4, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3e26, roughness: 0.92, flatShading: true });

  const coneLowGeo = new THREE.ConeGeometry(2.3, 4.4, 7);
  coneLowGeo.translate(0, 4.4, 0);
  const coneTopGeo = new THREE.ConeGeometry(1.65, 3.6, 7);
  coneTopGeo.translate(0, 7.1, 0);
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // tinted per instance
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
  });

  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const coneLowInst = new THREE.InstancedMesh(coneLowGeo, leafMat, treeCount);
  const coneTopInst = new THREE.InstancedMesh(coneTopGeo, leafMat, treeCount);
  trunkInst.castShadow = shadowsEnabled;
  coneLowInst.castShadow = shadowsEnabled;
  coneTopInst.castShadow = shadowsEnabled;
  coneLowInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const pineBase = new THREE.Color('#2d5a34');
  const pineWarm = new THREE.Color('#3f7038');
  const instColor = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const t = layout.trees[i];
    dummy.position.set(t.x, t.y - 0.15, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(t.scale, t.scale * (0.92 + t.tint * 0.22), t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    coneLowInst.setMatrixAt(i, dummy.matrix);
    coneTopInst.setMatrixAt(i, dummy.matrix);

    instColor.copy(pineBase).lerp(pineWarm, t.tint);
    coneLowInst.setColorAt(i, instColor);
    coneTopInst.setColorAt(i, instColor.clone().multiplyScalar(1.12));
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  coneLowInst.instanceMatrix.needsUpdate = true;
  coneTopInst.instanceMatrix.needsUpdate = true;
  if (coneLowInst.instanceColor) coneLowInst.instanceColor.needsUpdate = true;
  if (coneTopInst.instanceColor) coneTopInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  coneLowInst.computeBoundingSphere();
  coneTopInst.computeBoundingSphere();

  root.add(trunkInst, coneLowInst, coneTopInst);
  foliageGroups.push(coneTopInst);

  // 5. Instanced Tactical Boulders (95 rocks)
  const rockCount = layout.rocks.length;
  const rockGeo = new THREE.DodecahedronGeometry(1.65, 0);
  rockGeo.scale(1.1, 0.78, 0.95);
  rockGeo.translate(0, 0.95, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true,
    bumpMap: noiseBump,
    bumpScale: 0.15,
  });
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = shadowsEnabled;
  rockInst.receiveShadow = true;

  const rDark = new THREE.Color('#6b7280');
  const rLight = new THREE.Color('#9ca3af');
  for (let i = 0; i < rockCount; i++) {
    const r = layout.rocks[i];
    dummy.position.set(r.x, r.y - 0.25, r.z);
    dummy.rotation.set(0.1 * r.tint, r.rotY, 0.08 * (1 - r.tint));
    dummy.scale.setScalar(r.scale);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);
    rockInst.setColorAt(i, rDark.clone().lerp(rLight, r.tint));
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  root.add(rockInst);

  // 6. 3D Shrinking Safe Zone Translucent Storm Wall + Ground Edge Ring
  const zoneWallGeo = new THREE.CylinderGeometry(1, 1, 140, 48, 1, true);
  const zoneWallMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const safeZoneWall = new THREE.Mesh(zoneWallGeo, zoneWallMat);
  safeZoneWall.position.y = 65;
  safeZoneWall.scale.set(460, 1, 460);
  safeZoneWall.frustumCulled = false;
  root.add(safeZoneWall);

  const zoneRingGeo = new THREE.RingGeometry(0.992, 1.0, 64);
  zoneRingGeo.rotateX(-Math.PI / 2);
  const safeZoneRing = new THREE.Mesh(
    zoneRingGeo,
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  safeZoneRing.position.y = 32;
  safeZoneRing.scale.set(460, 1, 460);
  safeZoneRing.frustumCulled = false;
  root.add(safeZoneRing);

  const applyQuality = (quality: GraphicsQuality) => {
    // On LOW preset, trim tree crown upper cones and reduce count visually for ultra-fast integrated GPUs
    const visibleTrees = quality === 'low' ? Math.floor(treeCount * 0.55) : treeCount;
    trunkInst.count = visibleTrees;
    coneLowInst.count = visibleTrees;
    coneTopInst.count = quality === 'low' ? 0 : visibleTrees;
    rockInst.count = quality === 'low' ? Math.floor(rockCount * 0.65) : rockCount;
  };

  return {
    root,
    radarDishPivot,
    waterMesh,
    safeZoneWall,
    safeZoneRing,
    foliageGroups,
    applyQuality,
  };
}

function createBuildingGroup(
  b: BuildingSpec,
  bumpMap: THREE.CanvasTexture,
  castShadow: boolean
): { group: THREE.Group; radarPivot: THREE.Object3D | null } {
  const group = new THREE.Group();
  const baseY = getTerrainHeight(b.x, b.z);
  group.position.set(b.x, baseY, b.z);

  const wallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(b.color),
    roughness: b.style === 'container' ? 0.52 : 0.82,
    metalness: b.style === 'container' || b.style === 'silo' ? 0.45 : 0.08,
    bumpMap,
    bumpScale: 0.08,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(b.roofColor),
    roughness: 0.62,
    metalness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
    metalness: 0.5,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.9,
    metalness: 0.05,
  });

  let radarPivot: THREE.Object3D | null = null;

  if (b.style === 'silo') {
    const cyl = new THREE.Mesh(
      new THREE.CylinderGeometry(b.width * 0.48, b.width * 0.5, b.height, 14),
      wallMat
    );
    cyl.position.y = b.height / 2;
    cyl.castShadow = castShadow;
    cyl.receiveShadow = true;
    const dome = new THREE.Mesh(
      new THREE.ConeGeometry(b.width * 0.51, 2.6, 14),
      roofMat
    );
    dome.position.y = b.height + 1.3;
    const band1 = new THREE.Mesh(new THREE.TorusGeometry(b.width * 0.49, 0.16, 6, 16), trimMat);
    band1.rotation.x = Math.PI / 2;
    band1.position.y = b.height * 0.35;
    const band2 = band1.clone();
    band2.position.y = b.height * 0.72;
    group.add(cyl, dome, band1, band2);
    return { group, radarPivot };
  }

  if (b.style === 'radar_tower') {
    // Concrete octagonal pedestal + steel lattice mast + giant rotating radar dish!
    const base = new THREE.Mesh(new THREE.BoxGeometry(b.width, 5.5, b.depth), wallMat);
    base.position.y = 2.75;
    base.castShadow = castShadow;
    base.receiveShadow = true;

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 4.2, 9.5, 8), trimMat);
    tower.position.y = 10.2;
    tower.castShadow = castShadow;

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 1.4, 8),
      roofMat
    );
    beacon.position.y = 15.2;

    // Rotating dish pivot
    radarPivot = new THREE.Group();
    radarPivot.position.y = 17.5;

    const dishMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.35,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(6.8, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.38),
      dishMat
    );
    dish.rotation.x = -Math.PI * 0.38;
    dish.position.set(0, 1.6, 1.2);
    dish.castShadow = castShadow;

    const feedHorn = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 4.2, 8), roofMat);
    feedHorn.rotation.x = Math.PI * 0.36;
    feedHorn.position.set(0, 2.4, -1.6);

    const counterWeight = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.0, 3.0), trimMat);
    counterWeight.position.set(0, 0.8, 2.5);

    radarPivot.add(dish, feedHorn, counterWeight);
    group.add(base, tower, beacon, radarPivot);
    return { group, radarPivot };
  }

  if (!b.hasInterior) {
    // Solid shipping container with corrugated ribs & corner frames
    const body = new THREE.Mesh(new THREE.BoxGeometry(b.width, b.height, b.depth), wallMat);
    body.position.y = b.height / 2;
    body.castShadow = castShadow;
    body.receiveShadow = true;
    const roofRim = new THREE.Mesh(
      new THREE.BoxGeometry(b.width + 0.15, 0.22, b.depth + 0.15),
      roofMat
    );
    roofRim.position.y = b.height;
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(b.width + 0.08, 0.35, b.depth + 0.08),
      trimMat
    );
    stripe.position.y = b.height * 0.5;
    group.add(body, roofRim, stripe);
    return { group, radarPivot };
  }

  // Accessible Hollow Building with doorways matching shared/config/mapData.ts AABBs
  const hw = b.width / 2;
  const hd = b.depth / 2;
  const wallT = 0.65;
  const doorW = Math.min(3.4, Math.min(b.width, b.depth) * 0.42);
  const doorH = Math.min(3.1, b.height - 0.9);

  // Foundation slab slightly raised (0.04 above terrain) to avoid Z-fighting
  const floor = new THREE.Mesh(new THREE.BoxGeometry(b.width + 0.2, 1.4, b.depth + 0.2), floorMat);
  floor.position.y = -0.66;
  floor.receiveShadow = true;
  group.add(floor);

  const addXWallMesh = (zPos: number, hasDoor: boolean) => {
    if (!hasDoor) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b.width, b.height, wallT), wallMat);
      m.position.set(0, b.height / 2, zPos);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      group.add(m);
    } else {
      const sideW = (b.width - doorW) / 2;
      if (sideW > 0.3) {
        const left = new THREE.Mesh(new THREE.BoxGeometry(sideW, b.height, wallT), wallMat);
        left.position.set(-hw + sideW / 2, b.height / 2, zPos);
        left.castShadow = castShadow;
        left.receiveShadow = true;
        const right = new THREE.Mesh(new THREE.BoxGeometry(sideW, b.height, wallT), wallMat);
        right.position.set(hw - sideW / 2, b.height / 2, zPos);
        right.castShadow = castShadow;
        right.receiveShadow = true;
        group.add(left, right);
      }
      // Header lintel above doorway (except open ruins)
      if (b.style !== 'ruin_courtyard' && b.height - doorH > 0.3) {
        const lintelH = b.height - doorH;
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.2, lintelH, wallT + 0.08), trimMat);
        lintel.position.set(0, doorH + lintelH / 2, zPos);
        group.add(lintel);
      }
    }
  };

  const addZWallMesh = (xPos: number, hasDoor: boolean) => {
    if (!hasDoor) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(wallT, b.height, b.depth), wallMat);
      m.position.set(xPos, b.height / 2, 0);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      group.add(m);
    } else {
      const sideD = (b.depth - doorW) / 2;
      if (sideD > 0.3) {
        const north = new THREE.Mesh(new THREE.BoxGeometry(wallT, b.height, sideD), wallMat);
        north.position.set(xPos, b.height / 2, -hd + sideD / 2);
        north.castShadow = castShadow;
        north.receiveShadow = true;
        const south = new THREE.Mesh(new THREE.BoxGeometry(wallT, b.height, sideD), wallMat);
        south.position.set(xPos, b.height / 2, hd - sideD / 2);
        south.castShadow = castShadow;
        south.receiveShadow = true;
        group.add(north, south);
      }
      if (b.style !== 'ruin_courtyard' && b.height - doorH > 0.3) {
        const lintelH = b.height - doorH;
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(wallT + 0.08, lintelH, doorW + 0.2), trimMat);
        lintel.position.set(xPos, doorH + lintelH / 2, 0);
        group.add(lintel);
      }
    }
  };

  const doorN = b.doorSide === 'north' || b.doorSide === 'both_ns';
  const doorS = b.doorSide === 'south' || b.doorSide === 'both_ns';
  const doorE = b.doorSide === 'east' || b.doorSide === 'both_ew';
  const doorWFlag = b.doorSide === 'west' || b.doorSide === 'both_ew';

  addXWallMesh(-hd, doorN);
  addXWallMesh(hd, doorS);
  addZWallMesh(-hw, doorWFlag);
  addZWallMesh(hw, doorE);

  // Distinct Architectural Roofs & Secondary Detail per POI Style
  if (b.style === 'cabin') {
    // Pitched chalet roof with overhang & chimney
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(b.width, b.depth) * 0.78, 2.8, 4),
      roofMat
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = b.height + 1.35;
    roof.castShadow = castShadow;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.6, 1.1), trimMat);
    chimney.position.set(hw * 0.45, b.height + 1.8, -hd * 0.35);
    group.add(roof, chimney);
  } else if (b.style === 'warehouse' || b.style === 'factory') {
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(b.width + 0.9, 0.55, b.depth + 0.9),
      roofMat
    );
    roof.position.y = b.height + 0.25;
    roof.castShadow = castShadow;
    const skylight = new THREE.Mesh(
      new THREE.BoxGeometry(b.width * 0.55, 0.9, b.depth * 0.28),
      trimMat
    );
    skylight.position.y = b.height + 0.8;
    group.add(roof, skylight);
  } else if (b.style === 'bunker') {
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(b.width + 1.2, 0.85, b.depth + 1.2),
      roofMat
    );
    roof.position.y = b.height + 0.4;
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.5, 6), trimMat);
    antenna.position.set(hw * 0.6, b.height + 2.8, hd * 0.5);
    group.add(roof, antenna);
  } else if (b.style === 'ruin_courtyard') {
    // Open courtyard with ancient corner stone columns
    const colGeo = new THREE.CylinderGeometry(0.65, 0.75, b.height + 2.2, 7);
    const corners = [
      [-hw, -hd],
      [hw, -hd],
      [-hw, hd],
      [hw, hd],
    ];
    for (const [cx, cz] of corners) {
      const col = new THREE.Mesh(colGeo, roofMat);
      col.position.set(cx, (b.height + 2.2) / 2, cz);
      col.castShadow = castShadow;
      group.add(col);
    }
  }

  return { group, radarPivot };
}

function createHarborPier(castShadow: boolean): THREE.Group {
  const pier = new THREE.Group();
  pier.position.set(-285, 1.4, 215);
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x6d4c33, roughness: 0.88 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.9 });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(44, 0.6, 10), deckMat);
  deck.castShadow = castShadow;
  deck.receiveShadow = true;
  pier.add(deck);

  for (let x = -18; x <= 18; x += 9) {
    for (const z of [-4.2, 4.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 5.5, 6), postMat);
      post.position.set(x, -2.2, z);
      pier.add(post);
    }
  }
  return pier;
}

function createIndustrialCrane(castShadow: boolean): THREE.Group {
  const crane = new THREE.Group();
  const baseY = getTerrainHeight(180, -30);
  crane.position.set(180, baseY, -30);

  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45, metalness: 0.48 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 });

  const mast = new THREE.Mesh(new THREE.BoxGeometry(2.4, 24, 2.4), yellowMat);
  mast.position.y = 12;
  mast.castShadow = castShadow;

  const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 1.8, 1.8), yellowMat);
  boom.position.set(-5, 24.5, 0);
  boom.castShadow = castShadow;

  const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 3.0), steelMat);
  cab.position.set(1.6, 22.5, 1.5);

  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 11, 5), steelMat);
  cable.position.set(-14, 18.5, 0);

  crane.add(mast, boom, cab, cable);
  return crane;
}
