import * as THREE from 'three';
import {
  CHARACTER_SKINS,
  DROP_TRAILS,
  WEAPON_SKINS,
} from '../../shared/config/progression';
import { RARITY_COLORS, WeaponId } from '../../shared/config/weapons';
import { LootItem } from '../../shared/types/protocol';

// Shared procedural textures (created once, zero external URLs)
let contactShadowTex: THREE.CanvasTexture | null = null;
let surfaceNoiseTex: THREE.CanvasTexture | null = null;

export function getContactShadowTexture(): THREE.CanvasTexture {
  if (contactShadowTex) return contactShadowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(10, 16, 24, 0.55)');
  grad.addColorStop(0.55, 'rgba(10, 16, 24, 0.24)');
  grad.addColorStop(1, 'rgba(10, 16, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  contactShadowTex = new THREE.CanvasTexture(canvas);
  contactShadowTex.colorSpace = THREE.SRGBColorSpace;
  return contactShadowTex;
}

export function getSurfaceNoiseTexture(maxAnisotropy = 4): THREE.CanvasTexture {
  if (surfaceNoiseTex) return surfaceNoiseTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const v = 112 + ((seed >>> 24) % 36);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  surfaceNoiseTex = new THREE.CanvasTexture(canvas);
  surfaceNoiseTex.wrapS = THREE.RepeatWrapping;
  surfaceNoiseTex.wrapT = THREE.RepeatWrapping;
  surfaceNoiseTex.repeat.set(4, 4);
  surfaceNoiseTex.anisotropy = maxAnisotropy;
  return surfaceNoiseTex;
}

/**
 * Builds a composite 4-6 part procedural 3D weapon model for any of the 6 weapon types.
 */
export function buildWeaponMesh(weaponId: WeaponId, weaponSkinId = 'factory_matte'): THREE.Group {
  const skin = WEAPON_SKINS.find((s) => s.id === weaponSkinId) ?? WEAPON_SKINS[0];
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.bodyColor),
    roughness: skin.roughness,
    metalness: skin.metalness,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.accentColor),
    roughness: Math.max(0.18, skin.roughness - 0.22),
    metalness: Math.min(0.95, skin.metalness + 0.25),
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    color: 0x181c22,
    roughness: 0.35,
    metalness: 0.78,
  });

  if (weaponId === 'pistol') {
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.32), accentMat);
    slide.position.set(0, 0.04, -0.05);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.055, 0.28), bodyMat);
    frame.position.set(0, -0.015, -0.04);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.16, 0.095), darkMetal);
    grip.position.set(0, -0.1, 0.06);
    grip.rotation.x = 0.22;
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, -0.23);
    group.add(slide, frame, grip, barrel);
  } else if (weaponId === 'smg') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.44), bodyMat);
    receiver.position.set(0, 0.02, -0.04);
    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.08, 0.2), accentMat);
    shroud.position.set(0, 0.02, -0.32);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.45);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.24, 0.065), darkMetal);
    mag.position.set(0, -0.13, -0.14);
    mag.rotation.x = -0.14;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.15, 0.08), darkMetal);
    grip.position.set(0, -0.09, 0.08);
    grip.rotation.x = 0.18;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.09, 0.22), accentMat);
    stock.position.set(0, 0.0, 0.24);
    group.add(receiver, shroud, barrel, mag, grip, stock);
  } else if (weaponId === 'shotgun') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.36), bodyMat);
    receiver.position.set(0, 0.02, 0.02);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.62, 10), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.05, -0.42);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.52, 8), accentMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, -0.01, -0.37);
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.085, 0.22), accentMat);
    pump.position.set(0, -0.015, -0.34);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.12, 0.32), bodyMat);
    stock.position.set(0, -0.01, 0.31);
    stock.rotation.x = 0.08;
    group.add(receiver, barrel, tube, pump, stock);
  } else if (weaponId === 'sniper') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.12, 0.56), bodyMat);
    receiver.position.set(0, 0.01, -0.02);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.03, 0.78, 10), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.04, -0.62);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.12), accentMat);
    muzzle.position.set(0, 0.04, -1.0);
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.34, 12), darkMetal);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.145, -0.1);
    const scopeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.04, 12), accentMat);
    scopeLens.rotation.x = Math.PI / 2;
    scopeLens.position.set(0, 0.145, -0.26);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.36), accentMat);
    stock.position.set(0, -0.01, 0.38);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.1), darkMetal);
    mag.position.set(0, -0.1, -0.08);
    group.add(receiver, barrel, muzzle, scopeTube, scopeLens, stock, mag);
  } else if (weaponId === 'dmr') {
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.115, 0.5), bodyMat);
    receiver.position.set(0, 0.02, -0.02);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.09, 0.36), accentMat);
    handguard.position.set(0, 0.025, -0.36);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.36, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.65);
    const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 10), darkMetal);
    optic.rotation.x = Math.PI / 2;
    optic.position.set(0, 0.12, -0.04);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.17, 0.09), darkMetal);
    mag.position.set(0, -0.11, -0.12);
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.32), bodyMat);
    stock.position.set(0, 0.0, 0.34);
    group.add(receiver, handguard, barrel, optic, mag, stock);
  } else {
    // Assault Rifle (Vanguard AR-47)
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.12, 0.48), bodyMat);
    receiver.position.set(0, 0.02, -0.02);
    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.095, 0.32), accentMat);
    handguard.position.set(0, 0.02, -0.34);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.022, 0.24, 8), darkMetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.03, -0.56);
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.085), darkMetal);
    mag.position.set(0, -0.12, -0.15);
    mag.rotation.x = -0.22;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.15, 0.075), darkMetal);
    grip.position.set(0, -0.1, 0.08);
    grip.rotation.x = 0.2;
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.12, 0.28), bodyMat);
    stock.position.set(0, 0.0, 0.32);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.1), accentMat);
    sight.position.set(0, 0.1, -0.06);
    group.add(receiver, handguard, barrel, mag, grip, stock, sight);
  }

  return group;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  headGroup: THREE.Group;
  armorMesh: THREE.Mesh;
  helmetMesh: THREE.Mesh;
  parachuteGroup: THREE.Group;
  weaponMount: THREE.Group;
  muzzlePoint: THREE.Object3D;
  shadowDisc: THREE.Mesh;
  currentWeaponId: WeaponId;
  hitFlashTimer: number;
  koTimer: number;
  stridePhase: number;
  flashMaterials: THREE.MeshStandardMaterial[];
  setWeapon: (weaponId: WeaponId, weaponSkinId: string) => void;
  setHitFlash: () => void;
}

/**
 * Builds a grounded 11-part procedural low-poly tactical survivor rig.
 */
export function buildCharacterRig(params: {
  skinId: string;
  weaponSkinId: string;
  trailId: string;
  castShadow: boolean;
}): CharacterRig {
  const skin = CHARACTER_SKINS.find((s) => s.id === params.skinId) ?? CHARACTER_SKINS[0];
  const trail = DROP_TRAILS.find((t) => t.id === params.trailId) ?? DROP_TRAILS[0];

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const jacketMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.primaryColor),
    roughness: 0.78,
    metalness: 0.08,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.secondaryColor),
    roughness: 0.85,
    metalness: 0.05,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.accentColor),
    roughness: 0.35,
    metalness: 0.45,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    roughness: 0.72,
    metalness: 0.15,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xdba986,
    roughness: 0.68,
    metalness: 0.02,
  });
  const armorMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.42,
    metalness: 0.52,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(skin.helmetColor),
    roughness: 0.38,
    metalness: 0.55,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.88,
  });

  const flashMaterials = [jacketMat, pantsMat, accentMat, armorMat, helmetMat];

  // Legs (pivoted at hips y=0.78)
  const makeLeg = (xOffset: number) => {
    const leg = new THREE.Group();
    leg.position.set(xOffset, 0.78, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.62, 0.24), pantsMat);
    thigh.position.y = -0.31;
    thigh.castShadow = params.castShadow;
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.32), bootMat);
    boot.position.set(0, -0.68, -0.03);
    boot.castShadow = params.castShadow;
    leg.add(thigh, boot);
    return leg;
  };
  const leftLeg = makeLeg(-0.15);
  const rightLeg = makeLeg(0.15);
  bodyGroup.add(leftLeg, rightLeg);

  // Torso jacket + tactical belt + backpack
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.64, 0.32), jacketMat);
  torso.position.y = 1.1;
  torso.castShadow = params.castShadow;
  bodyGroup.add(torso);

  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.59, 0.1, 0.35), accentMat);
  belt.position.y = 0.82;
  bodyGroup.add(belt);

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 0.2), pantsMat);
  backpack.position.set(0, 1.12, 0.24);
  backpack.castShadow = params.castShadow;
  const packStrap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.22), accentMat);
  packStrap.position.set(0, 1.24, 0.24);
  bodyGroup.add(backpack, packStrap);

  // Armor Vest (toggled visible when armor > 0)
  const armorMesh = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.48, 0.38), armorMat);
  armorMesh.position.y = 1.14;
  armorMesh.visible = false;
  bodyGroup.add(armorMesh);

  // Head + Visor + Ballistic Helmet
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.46, 0);
  const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.32), skinMat);
  headMesh.position.y = 0.16;
  headMesh.castShadow = params.castShadow;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.1, 0.18), visorMat);
  visor.position.set(0, 0.19, -0.11);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.11, 0.35), accentMat);
  cap.position.set(0, 0.31, 0);
  const helmetMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    helmetMat
  );
  helmetMesh.position.set(0, 0.22, 0);
  helmetMesh.visible = false;
  headGroup.add(headMesh, visor, cap, helmetMesh);
  bodyGroup.add(headGroup);

  // Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.37, 1.34, 0);
  const lUpper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.52, 0.18), jacketMat);
  lUpper.position.y = -0.22;
  lUpper.castShadow = params.castShadow;
  leftArm.add(lUpper);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.37, 1.34, 0);
  const rUpper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.52, 0.18), jacketMat);
  rUpper.position.y = -0.22;
  rUpper.castShadow = params.castShadow;
  rightArm.add(rUpper);

  // Weapon mount attached to right arm/shoulder aiming forward (-Z)
  const weaponMount = new THREE.Group();
  weaponMount.position.set(-0.08, -0.28, -0.36);
  rightArm.add(weaponMount);

  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 0.04, -0.75);
  weaponMount.add(muzzlePoint);

  // Aim stance pose for arms
  rightArm.rotation.x = 1.25;
  leftArm.rotation.x = 1.05;
  leftArm.rotation.z = -0.3;
  bodyGroup.add(leftArm, rightArm);

  // Parachute canopy (shown during airdrop deployment)
  const parachuteGroup = new THREE.Group();
  parachuteGroup.position.set(0, 2.35, 0);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(trail.color),
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
    canopyMat
  );
  canopy.scale.set(1.15, 0.65, 0.85);
  canopy.position.y = 1.35;
  const cordMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const cordOffsets = [
    [-1.4, 0.1],
    [1.4, 0.1],
    [-1.0, -0.6],
    [1.0, -0.6],
  ];
  for (const [cx, cz] of cordOffsets) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.85, 4), cordMat);
    cord.position.set(cx * 0.48, 0.65, cz * 0.48);
    cord.rotation.z = cx > 0 ? 0.35 : -0.35;
    parachuteGroup.add(cord);
  }
  parachuteGroup.add(canopy);
  parachuteGroup.visible = false;
  root.add(parachuteGroup);

  // Soft radial contact shadow disc grounded at y=0.02
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 16),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  let currentWeaponMesh: THREE.Group | null = null;
  let currentWeaponId: WeaponId = 'pistol';

  const setWeapon = (weaponId: WeaponId, weaponSkinId: string) => {
    if (currentWeaponMesh) {
      weaponMount.remove(currentWeaponMesh);
    }
    currentWeaponMesh = buildWeaponMesh(weaponId, weaponSkinId);
    weaponMount.add(currentWeaponMesh);
    currentWeaponId = weaponId;
    rig.currentWeaponId = weaponId;
  };

  const rig: CharacterRig = {
    root,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    headGroup,
    armorMesh,
    helmetMesh,
    parachuteGroup,
    weaponMount,
    muzzlePoint,
    shadowDisc,
    currentWeaponId,
    hitFlashTimer: 0,
    koTimer: 0,
    stridePhase: 0,
    flashMaterials,
    setWeapon,
    setHitFlash: () => {
      rig.hitFlashTimer = 0.085;
      for (const m of flashMaterials) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 0.75;
      }
    },
  };

  setWeapon('pistol', params.weaponSkinId);
  return rig;
}

/**
 * Builds a readable, glowing-ring grounded 3D pickup mesh for weapons, armor, meds, or ammo.
 */
export function buildLootMesh(item: LootItem): THREE.Group {
  const group = new THREE.Group();
  const rarityColor = new THREE.Color(RARITY_COLORS[item.rarity] || '#94a3b8');

  // Rarity ground halo ring (flat on ground)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.62, 20),
    new THREE.MeshBasicMaterial({
      color: rarityColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  group.add(ring);

  // Subtle vertical light beacon column for quick readability in combat
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.25, 1.35, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: rarityColor,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  beam.position.y = 0.72;
  group.add(beam);

  // Floating model container
  const spinner = new THREE.Group();
  spinner.name = 'spinner';
  spinner.position.y = 0.58;

  if (item.kind === 'weapon' && item.weaponId) {
    const wMesh = buildWeaponMesh(item.weaponId, 'factory_matte');
    wMesh.scale.setScalar(1.35);
    wMesh.rotation.z = 0.18;
    spinner.add(wMesh);
  } else if (item.kind === 'medkit') {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.36, 0.42),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.1 })
    );
    const cross1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.44),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 })
    );
    const cross2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.24, 0.44),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 })
    );
    spinner.add(box, cross1, cross2);
  } else if (item.kind === 'bandage') {
    const roll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 0.32, 12),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.82 })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.09, 12),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 })
    );
    roll.rotation.z = Math.PI / 2;
    band.rotation.z = Math.PI / 2;
    spinner.add(roll, band);
  } else if (item.kind === 'armor') {
    const vest = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.52, 0.26),
      new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.45, metalness: 0.45 })
    );
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.34, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.65 })
    );
    spinner.add(vest, plate);
  } else if (item.kind === 'helmet') {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.6 })
    );
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.04, 6, 14),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.5 })
    );
    rim.rotation.x = Math.PI / 2;
    spinner.add(dome, rim);
  } else {
    // Ammo crate
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.28, 0.34),
      new THREE.MeshStandardMaterial({ color: 0x3f4f3c, roughness: 0.65, metalness: 0.35 })
    );
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.07, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.4 })
    );
    spinner.add(crate, stripe);
  }

  group.add(spinner);
  return group;
}
