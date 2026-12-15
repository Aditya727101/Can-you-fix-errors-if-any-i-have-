import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  getTerrainHeight,
  getWorldLayout,
  POINTS_OF_INTEREST,
  WorldLayout,
} from '../../shared/config/mapData';
import { WEAPONS, WeaponId } from '../../shared/config/weapons';
import { castWeaponRay, intersectRayAABB } from '../../shared/combat/ballistics';
import { MovementState, stepPlayerMovement } from '../../shared/physics/movement';
import {
  KillFeedEntry,
  LootItem,
  MatchMode,
  MatchPhase,
  MatchResultSummary,
  PlayerSnapshot,
  SafeZoneState,
  ServerMessage,
  ShotVisualEvent,
} from '../../shared/types/protocol';
import { soundEngine } from '../audio/SoundEngine';
import { NetworkClient } from '../networking/NetworkClient';
import { GameSettings } from '../services/progressionStore';
import { buildIslandScene, IslandSceneObjects } from './IslandBuilder';
import { buildCharacterRig, buildLootMesh, CharacterRig } from './models';

export interface HudSnapshot {
  phase: MatchPhase;
  mode: MatchMode;
  roomCode: string;
  countdown: number;
  matchElapsed: number;
  aliveCount: number;
  humanCount: number;
  totalPlayers: number;
  rttMs: number;
  fps: number;
  localPlayer: PlayerSnapshot | null;
  nearestLoot: LootItem | null;
  inSafeZone: boolean;
  zone: SafeZoneState | null;
  killFeed: KillFeedEntry[];
  hitMarker: { type: 'body' | 'head' | 'kill'; seq: number } | null;
  damageFlash: number; // 0..1
  damageDirectionAngle: number | null;
  pointerLocked: boolean;
  isScoped: boolean;
  activePoiName: string;
  crosshairSpread: number;
  otherPlayers: Array<{ id: string; x: number; z: number; alive: boolean; isBot: boolean }>;
  recentGunfire: Array<{ x: number; z: number; time: number }>;
  lootItems: LootItem[];
  connectionError: string | null;
}

interface RemoteEntity {
  id: string;
  rig: CharacterRig;
  skinId: string;
  weaponSkinId: string;
  currX: number;
  currY: number;
  currZ: number;
  currYaw: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  alive: boolean;
  crouching: boolean;
  sprinting: boolean;
  parachuting: boolean;
  armor: number;
  helmet: number;
  hp: number;
  speed: number;
  weaponId: WeaponId;
}

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface PooledTracer {
  line: THREE.Line;
  positions: Float32Array;
  life: number;
  maxLife: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onMatchResult: (result: MatchResultSummary) => void;
  onPhaseChange: (phase: MatchPhase) => void;
  onToggleMap: () => void;
  onTogglePause: () => void;
}

const MAX_PARTICLES = 180;
const MAX_TRACERS = 28;

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class GameEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private island: IslandSceneObjects;
  private layout: WorldLayout;

  private network: NetworkClient;
  private settings: GameSettings;

  // Match & entity state
  private inMatch = false;
  private isPaused = false;
  private localPlayerId: string | null = null;
  private mode: MatchMode = 'online';
  private roomCode = '';
  private phase: MatchPhase = 'lobby';
  private countdown = 0;
  private matchElapsed = 0;
  private aliveCount = 0;
  private humanCount = 0;
  private totalPlayers = 0;
  private zone: SafeZoneState | null = null;
  private killFeed: KillFeedEntry[] = [];
  private connectionError: string | null = null;

  private localSnapshot: PlayerSnapshot | null = null;
  private localMove: MovementState = {
    x: 0,
    y: 8,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    crouching: false,
    sprinting: false,
    parachuting: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
  };
  private localRig: CharacterRig | null = null;
  private localRigSkinId = '';
  private localRigWeaponSkinId = '';
  private remoteEntities = new Map<string, RemoteEntity>();
  private lootItems = new Map<string, LootItem>();
  private lootMeshes = new Map<string, THREE.Group>();

  // Camera & Input state
  private yaw = 0;
  private pitch = -0.06;
  private currentFov = 64;
  private camPos = new THREE.Vector3(0, 45, 90);
  private camLook = new THREE.Vector3(0, 12, 0);
  private titleOrbitTime = 0;
  private recoilPitch = 0;
  private recoilYaw = 0;
  private cameraTrauma = 0;
  private hitstopTimer = 0;
  private damageFlash = 0;
  private damageDirectionAngle: number | null = null;
  private hitMarker: { type: 'body' | 'head' | 'kill'; seq: number } | null = null;
  private hitMarkerSeq = 0;
  private lastShotLocalAt = 0;
  private footstepAccum = 0;
  private wasInSafeZone = true;

  // Inputs (desktop + mobile touch)
  private keys = new Set<string>();
  private mouseLeftDown = false;
  private mouseRightDown = false;
  private pointerLocked = false;
  private ignoreNextPointerLockMove = false;
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private pendingJump = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchShoot = false;
  private touchAim = false;
  private touchSprint = false;

  // Networking ticks
  private inputSeq = 0;
  private inputSendAccum = 0;
  private hudEmitAccum = 0;
  private recentGunfire: Array<{ x: number; z: number; time: number }> = [];

  // Pooled particles & tracers (zero-GC)
  private particleMesh: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;
  private tracers: PooledTracer[] = [];
  private tracerCursor = 0;

  // Loop & FPS tracking
  private frameId = 0;
  private lastFrameTime = performance.now();
  private fpsSamples = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private disposed = false;

  // Bound event listeners
  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, settings: GameSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = { ...settings };
    this.callbacks = callbacks;
    this.layout = getWorldLayout();
    this.isSoftwareGl = detectSoftwareGl();

    // Renderer configured per threejs skill & software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && settings.graphics !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && settings.graphics !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyPixelRatio();

    const rect = container.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Scene, Daylight Sky & Horizon-Matched Fog
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color('#9ed2ec');
    this.scene.background = skyColor;
    this.scene.fog = new THREE.Fog('#9ed2ec', 140, 540);

    // Procedural Studio Environment Map for metallic PBR reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Camera
    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.2, 950);

    // Warm/Cool Outdoor Lighting Rig (1 tight directional shadow caster + cool hemisphere fill)
    const hemi = new THREE.HemisphereLight(0xbbe6ff, 0x4b5d44, 0.88);
    hemi.position.set(0, 120, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.55);
    this.sunLight.position.set(110, 145, 75);
    this.sunLight.castShadow = !this.isSoftwareGl && settings.graphics !== 'low';
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 320;
    const d = 65;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Build Stylized Low-Poly 900x900 Island
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.island = buildIslandScene(maxAniso, this.sunLight.castShadow);
    this.scene.add(this.island.root);

    // Pre-allocate Zero-GC Particle Pool (InstancedMesh)
    const pGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        scale: 0,
        color: new THREE.Color(0xffffff),
      });
      _mat4.makeTranslation(0, -500, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.scene.add(this.particleMesh);

    // Pre-allocate Zero-GC Tracer Pool
    for (let i = 0; i < MAX_TRACERS; i++) {
      const positions = new Float32Array(6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      this.scene.add(line);
      this.tracers.push({ line, positions, life: 0, maxLife: 0.09 });
    }

    // Apply initial graphics settings
    this.applySettings(settings);

    // Pre-warm shaders on GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Multiplayer client
    this.network = new NetworkClient({
      onMessage: (msg) => this.handleServerMessage(msg),
      onError: (reason) => {
        this.connectionError = reason;
        this.emitHud();
      },
      onClose: (unexpected) => {
        if (unexpected && this.inMatch) {
          this.connectionError = 'Reconnecting to match server...';
          this.emitHud();
        }
      },
      onOpen: () => {
        this.connectionError = null;
      },
    });

    // Attach DOM & Window listeners
    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Start loop
    this.lastFrameTime = performance.now();
    this.tick();
  }

  private applyPixelRatio(): void {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      return;
    }
    const maxPr =
      this.settings.graphics === 'low'
        ? 1.0
        : this.settings.graphics === 'medium'
        ? 1.5
        : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(maxPr);
  }

  public applySettings(settings: GameSettings): void {
    this.settings = { ...settings };
    this.applyPixelRatio();
    const allowShadows = !this.isSoftwareGl && settings.graphics !== 'low';
    this.renderer.shadowMap.enabled = allowShadows;
    this.sunLight.castShadow = allowShadows;

    const fogFar = settings.graphics === 'low' ? 340 : settings.graphics === 'medium' ? 500 : 680;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = settings.graphics === 'low' ? 95 : 140;
      this.scene.fog.far = fogFar;
    }
    this.camera.far = fogFar + 260;
    this.camera.updateProjectionMatrix();
    this.island.applyQuality(settings.graphics);
  }

  public joinMatch(params: {
    mode: MatchMode;
    roomCode?: string;
    name: string;
    skinId: string;
    weaponSkinId: string;
    trailId: string;
  }): void {
    this.clearMatchEntities();
    this.inMatch = true;
    this.isPaused = false;
    this.mode = params.mode;
    this.connectionError = null;
    this.killFeed = [];
    this.recentGunfire = [];
    this.keys.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;

    this.network.connectAndJoin(params);
    soundEngine.startGameplayAmbience();
    this.emitHud();
  }

  public leaveMatch(): void {
    this.inMatch = false;
    this.isPaused = false;
    this.exitPointerLock();
    this.network.disconnect();
    this.clearMatchEntities();
    this.keys.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    soundEngine.stopAmbience();
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.exitPointerLock();
      this.keys.clear();
      this.mouseLeftDown = false;
      this.mouseRightDown = false;
    }
  }

  public requestPointerLock(): void {
    if (!this.inMatch || this.isPaused) return;
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Ignore if browser blocks pointer lock
    }
  }

  public exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  // Mobile Touch Controls API
  public setTouchMove(x: number, y: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
  }

  public addTouchLook(dx: number, dy: number): void {
    if (!this.inMatch || this.isPaused) return;
    const clampedDx = Math.max(-85, Math.min(85, dx));
    const clampedDy = Math.max(-85, Math.min(85, dy));
    const sens = 0.0045 * this.settings.mouseSensitivity * (this.isAiming() ? 0.55 : 1.0);
    this.yaw -= clampedDx * sens;
    this.pitch = Math.max(-0.58, Math.min(0.48, this.pitch - clampedDy * sens));
  }

  public setTouchShoot(down: boolean): void {
    this.touchShoot = down;
    if (down) this.tryShoot(true);
  }

  public setTouchAim(down: boolean): void {
    this.touchAim = down;
  }

  public setTouchSprint(down: boolean): void {
    this.touchSprint = down;
  }

  public triggerJump(): void {
    if (!this.inMatch || this.isPaused) return;
    this.pendingJump = true;
    if (this.localMove.grounded && !this.localMove.parachuting) {
      soundEngine.playJump();
    }
  }

  public triggerCrouchToggle(): void {
    if (!this.inMatch || this.isPaused) return;
    if (this.keys.has('KeyC')) this.keys.delete('KeyC');
    else this.keys.add('KeyC');
  }

  public triggerReload(): void {
    if (!this.inMatch || this.isPaused || !this.localSnapshot?.alive) return;
    this.network.send({ type: 'reload' });
    soundEngine.playReload();
  }

  public triggerSwitchWeapon(slot: 0 | 1): void {
    if (!this.inMatch || this.isPaused || !this.localSnapshot?.alive) return;
    if (this.localSnapshot.slots[slot]) {
      this.network.send({ type: 'switch_slot', slot });
      soundEngine.playUiClick();
    }
  }

  public triggerPickupNearest(): void {
    if (!this.inMatch || this.isPaused || !this.localSnapshot?.alive) return;
    const nearest = this.findNearestLoot();
    if (nearest) {
      this.network.send({ type: 'pickup', lootId: nearest.id });
      soundEngine.playPickup();
    }
  }

  public triggerUseHeal(item: 'bandage' | 'medkit'): void {
    if (!this.inMatch || this.isPaused || !this.localSnapshot?.alive) return;
    this.network.send({ type: 'use_heal', item });
    soundEngine.playUiClick();
  }

  public triggerFastDrop(): void {
    if (!this.inMatch || this.isPaused) return;
    if (this.localMove.parachuting) {
      this.network.send({ type: 'drop_now' });
      const gy = Math.max(0.5, getTerrainHeight(this.localMove.x, this.localMove.z));
      this.localMove.y = gy;
      this.localMove.vy = 0;
      this.localMove.grounded = true;
      this.localMove.parachuting = false;
    }
  }

  private clearMatchEntities(): void {
    if (this.localRig) {
      this.scene.remove(this.localRig.root);
      this.localRig = null;
    }
    for (const ent of this.remoteEntities.values()) {
      this.scene.remove(ent.rig.root);
    }
    this.remoteEntities.clear();
    for (const mesh of this.lootMeshes.values()) {
      this.scene.remove(mesh);
    }
    this.lootMeshes.clear();
    this.lootItems.clear();
    this.localPlayerId = null;
    this.localSnapshot = null;
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome': {
        this.localPlayerId = msg.playerId;
        this.roomCode = msg.roomCode;
        this.mode = msg.mode;
        this.phase = msg.phase;
        this.countdown = msg.countdown;
        this.zone = msg.zone;
        this.callbacks.onPhaseChange(msg.phase);

        // Sync loot
        for (const m of this.lootMeshes.values()) this.scene.remove(m);
        this.lootMeshes.clear();
        this.lootItems.clear();
        for (const item of msg.loot) {
          this.addLootVisual(item);
        }
        this.emitHud();
        break;
      }

      case 'snapshot': {
        const prevPhase = this.phase;
        this.phase = msg.phase;
        this.countdown = msg.countdown;
        this.matchElapsed = msg.matchElapsed;
        this.aliveCount = msg.aliveCount;
        this.humanCount = msg.humanCount;
        this.totalPlayers = msg.totalPlayers;
        this.zone = msg.zone;

        if (prevPhase !== msg.phase) {
          this.callbacks.onPhaseChange(msg.phase);
          if (msg.phase === 'playing') {
            soundEngine.playUiClick();
          }
        }

        const seenIds = new Set<string>();
        for (const ps of msg.players) {
          seenIds.add(ps.id);
          if (ps.id === this.localPlayerId) {
            this.reconcileLocalPlayer(ps);
          } else {
            this.syncRemoteEntity(ps);
          }
        }

        // Remove disconnected players no longer in snapshot
        for (const [id, ent] of this.remoteEntities.entries()) {
          if (!seenIds.has(id)) {
            this.scene.remove(ent.rig.root);
            this.remoteEntities.delete(id);
          }
        }
        break;
      }

      case 'shot_fx': {
        for (const ev of msg.events) {
          this.spawnShotVisual(ev);
        }
        break;
      }

      case 'hit_confirm': {
        this.hitMarkerSeq++;
        this.hitMarker = {
          type: msg.killed ? 'kill' : msg.headshot ? 'head' : 'body',
          seq: this.hitMarkerSeq,
        };
        soundEngine.playHitMarker(msg.headshot, msg.killed);
        if (msg.killed || msg.headshot) {
          this.hitstopTimer = msg.killed ? 0.045 : 0.025;
        }
        const targetEnt = this.remoteEntities.get(msg.targetId);
        if (targetEnt) {
          targetEnt.rig.setHitFlash();
        }
        this.emitHud();
        break;
      }

      case 'damage_taken': {
        this.damageFlash = Math.min(1, this.damageFlash + (msg.fromZone ? 0.45 : 0.78));
        this.cameraTrauma = Math.min(1, this.cameraTrauma + (msg.fromZone ? 0.16 : 0.36));
        soundEngine.playDamageHurt(msg.fromZone);
        if (!msg.fromZone && this.localSnapshot) {
          const dx = msg.sourceX - this.localMove.x;
          const dz = msg.sourceZ - this.localMove.z;
          const worldAngle = Math.atan2(-dx, -dz);
          this.damageDirectionAngle = worldAngle - this.yaw;
        } else {
          this.damageDirectionAngle = null;
        }
        this.emitHud();
        break;
      }

      case 'loot_removed': {
        this.lootItems.delete(msg.lootId);
        const mesh = this.lootMeshes.get(msg.lootId);
        if (mesh) {
          this.scene.remove(mesh);
          this.lootMeshes.delete(msg.lootId);
        }
        break;
      }

      case 'loot_added': {
        for (const item of msg.items) {
          this.addLootVisual(item);
        }
        break;
      }

      case 'kill_feed': {
        this.killFeed = [msg.entry, ...this.killFeed].slice(0, 5);
        this.emitHud();
        break;
      }

      case 'match_result': {
        this.exitPointerLock();
        if (msg.result.isVictory) soundEngine.playVictory();
        else soundEngine.playDefeat();
        this.callbacks.onMatchResult(msg.result);
        break;
      }

      case 'error': {
        this.connectionError = msg.message;
        this.emitHud();
        break;
      }
    }
  }

  private reconcileLocalPlayer(ps: PlayerSnapshot): void {
    const firstSync = this.localSnapshot === null;
    this.localSnapshot = ps;

    if (!this.localRig || this.localRigSkinId !== ps.skinId || this.localRigWeaponSkinId !== ps.weaponSkinId) {
      if (this.localRig) this.scene.remove(this.localRig.root);
      this.localRig = buildCharacterRig({
        skinId: ps.skinId,
        weaponSkinId: ps.weaponSkinId,
        trailId: ps.trailId,
        castShadow: this.sunLight.castShadow,
      });
      this.localRigSkinId = ps.skinId;
      this.localRigWeaponSkinId = ps.weaponSkinId;
      this.scene.add(this.localRig.root);
    }

    const activeWeapon = ps.slots[ps.activeSlot]?.weaponId ?? 'pistol';
    if (this.localRig.currentWeaponId !== activeWeapon) {
      this.localRig.setWeapon(activeWeapon, ps.weaponSkinId);
    }

    this.localRig.armorMesh.visible = ps.armor > 0;
    this.localRig.helmetMesh.visible = ps.helmet > 0;
    this.localRig.parachuteGroup.visible = ps.parachuting && ps.alive;

    if (firstSync) {
      this.localMove.x = ps.x;
      this.localMove.y = ps.y;
      this.localMove.z = ps.z;
      this.localMove.parachuting = ps.parachuting;
      this.localMove.grounded = !ps.airborne;
      this.yaw = ps.yaw;
      this.pitch = -0.08;
      return;
    }

    // Server authoritative parachute state
    if (ps.parachuting !== this.localMove.parachuting) {
      this.localMove.parachuting = ps.parachuting;
      if (ps.parachuting) {
        // Snap smoothly to airdrop origin when deployment starts
        this.localMove.x = ps.x;
        this.localMove.y = ps.y;
        this.localMove.z = ps.z;
        this.localMove.vy = ps.vy;
      }
    }

    // Smooth reconciliation: snap if large discrepancy (teleport/drop), otherwise gentle pull
    const dx = ps.x - this.localMove.x;
    const dy = ps.y - this.localMove.y;
    const dz = ps.z - this.localMove.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 4.5) {
      this.localMove.x = ps.x;
      this.localMove.y = ps.y;
      this.localMove.z = ps.z;
      this.localMove.vx = ps.vx;
      this.localMove.vy = ps.vy;
      this.localMove.vz = ps.vz;
    } else if (dist > 0.22) {
      const pull = 0.24;
      this.localMove.x += dx * pull;
      this.localMove.y += dy * pull;
      this.localMove.z += dz * pull;
    }
  }

  private syncRemoteEntity(ps: PlayerSnapshot): void {
    let ent = this.remoteEntities.get(ps.id);
    if (!ent) {
      const rig = buildCharacterRig({
        skinId: ps.skinId,
        weaponSkinId: ps.weaponSkinId,
        trailId: ps.trailId,
        castShadow: this.sunLight.castShadow,
      });
      rig.root.position.set(ps.x, ps.y, ps.z);
      this.scene.add(rig.root);

      const activeW = ps.slots[ps.activeSlot]?.weaponId ?? 'pistol';
      rig.setWeapon(activeW, ps.weaponSkinId);

      ent = {
        id: ps.id,
        rig,
        skinId: ps.skinId,
        weaponSkinId: ps.weaponSkinId,
        currX: ps.x,
        currY: ps.y,
        currZ: ps.z,
        currYaw: ps.yaw,
        targetX: ps.x,
        targetY: ps.y,
        targetZ: ps.z,
        targetYaw: ps.yaw,
        alive: ps.alive,
        crouching: ps.crouching,
        sprinting: ps.sprinting,
        parachuting: ps.parachuting,
        armor: ps.armor,
        helmet: ps.helmet,
        hp: ps.hp,
        speed: 0,
        weaponId: activeW,
      };
      this.remoteEntities.set(ps.id, ent);
    }

    ent.targetX = ps.x;
    ent.targetY = ps.y;
    ent.targetZ = ps.z;
    ent.targetYaw = ps.yaw;
    ent.speed = Math.hypot(ps.vx, ps.vz);
    ent.alive = ps.alive;
    ent.crouching = ps.crouching;
    ent.sprinting = ps.sprinting;
    ent.parachuting = ps.parachuting;
    ent.armor = ps.armor;
    ent.helmet = ps.helmet;
    ent.hp = ps.hp;

    const activeW = ps.slots[ps.activeSlot]?.weaponId ?? 'pistol';
    if (ent.weaponId !== activeW) {
      ent.weaponId = activeW;
      ent.rig.setWeapon(activeW, ps.weaponSkinId);
    }
    ent.rig.armorMesh.visible = ps.armor > 0;
    ent.rig.helmetMesh.visible = ps.helmet > 0;
    ent.rig.parachuteGroup.visible = ps.parachuting && ps.alive;
  }

  private addLootVisual(item: LootItem): void {
    if (this.lootItems.has(item.id)) return;
    this.lootItems.set(item.id, item);
    const mesh = buildLootMesh(item);
    mesh.position.set(item.x, item.y, item.z);
    this.scene.add(mesh);
    this.lootMeshes.set(item.id, mesh);
  }

  private spawnShotVisual(ev: ShotVisualEvent): void {
    // Tracer line from muzzle to impact point
    const tracer = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % MAX_TRACERS;
    tracer.positions[0] = ev.originX;
    tracer.positions[1] = ev.originY;
    tracer.positions[2] = ev.originZ;
    tracer.positions[3] = ev.endX;
    tracer.positions[4] = ev.endY;
    tracer.positions[5] = ev.endZ;
    tracer.line.geometry.attributes.position.needsUpdate = true;
    tracer.line.visible = true;
    tracer.life = tracer.maxLife;
    const lMat = tracer.line.material as THREE.LineBasicMaterial;
    lMat.color.setHex(ev.headshot ? 0xfbbf24 : ev.hitPlayerId ? 0xf87171 : 0xfef08a);
    lMat.opacity = 0.9;

    // Impact sparks / hit particles
    const hitColor = ev.hitPlayerId ? (ev.headshot ? 0xfbbf24 : 0xef4444) : 0xe2e8f0;
    this.spawnParticles(ev.endX, ev.endY, ev.endZ, ev.hitPlayerId ? 7 : 4, hitColor, 5.5);

    // Muzzle flash particles
    this.spawnParticles(ev.originX, ev.originY, ev.originZ, 3, 0xfbbf24, 3.0);

    // Spatial sound & minimap gunfire blip for remote shooters
    if (ev.shooterId !== this.localPlayerId) {
      const dist = Math.hypot(ev.originX - this.localMove.x, ev.originZ - this.localMove.z);
      if (dist < 140) {
        const atten = Math.max(0, 1 - dist / 140);
        soundEngine.playWeaponShot(ev.weaponId, atten * 0.72);
      }
      this.recentGunfire.push({ x: ev.originX, z: ev.originZ, time: performance.now() });
      if (this.recentGunfire.length > 16) this.recentGunfire.shift();
    }
  }

  private spawnParticles(x: number, y: number, z: number, count: number, hexColor: number, speed: number): void {
    const budget = this.settings.graphics === 'low' ? Math.max(1, Math.floor(count * 0.5)) : count;
    for (let i = 0; i < budget; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = (Math.random() - 0.5) * speed;
      p.vy = Math.random() * speed * 0.75 + 1.2;
      p.vz = (Math.random() - 0.5) * speed;
      p.maxLife = 0.22 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.scale = 0.7 + Math.random() * 0.8;
      p.color.setHex(hexColor);
    }
  }

  private isAiming(): boolean {
    return (this.mouseRightDown || this.touchAim) && this.inMatch && !this.isPaused && !this.localMove.parachuting;
  }

  private tryShoot(isTriggerPress: boolean): void {
    if (!this.inMatch || this.isPaused || this.phase !== 'playing') return;
    if (!this.localSnapshot || !this.localSnapshot.alive || this.localMove.parachuting) return;
    const slot = this.localSnapshot.slots[this.localSnapshot.activeSlot];
    if (!slot || this.localSnapshot.reloading) return;

    const cfg = WEAPONS[slot.weaponId];
    if (!cfg.automatic && !isTriggerPress) return;
    if (slot.ammoInMag <= 0) {
      if (isTriggerPress) this.triggerReload();
      return;
    }

    const now = performance.now();
    const minMs = 1000 / cfg.fireRate;
    if (now - this.lastShotLocalAt < minMs) return;
    this.lastShotLocalAt = now;

    // Immediate tactile client feedback (server validates actual damage & ammo)
    soundEngine.playWeaponShot(cfg.id, 1.0);
    this.recoilPitch = Math.min(0.16, this.recoilPitch + cfg.recoilPitch);
    this.recoilYaw += (Math.random() - 0.5) * 2 * cfg.recoilYaw;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + (cfg.id === 'sniper' || cfg.id === 'shotgun' ? 0.32 : 0.11));

    // Compute world aim ray from camera center crosshair -> world hitpoint -> muzzle direction
    this.camera.getWorldDirection(_vecA);
    const camHit = castWeaponRay(
      {
        ox: this.camera.position.x,
        oy: this.camera.position.y,
        oz: this.camera.position.z,
        dx: _vecA.x,
        dy: _vecA.y,
        dz: _vecA.z,
      },
      cfg.maxRange,
      this.localPlayerId || '',
      Array.from(this.remoteEntities.values()).map((e) => ({
        id: e.id,
        x: e.currX,
        y: e.currY,
        z: e.currZ,
        crouching: e.crouching,
        alive: e.alive,
      })),
      this.layout.colliders
    );

    const originX = this.localMove.x;
    const originY = this.localMove.y + (this.localMove.crouching ? 1.05 : 1.52);
    const originZ = this.localMove.z;

    const dx = camHit.endX - originX;
    const dy = camHit.endY - originY;
    const dz = camHit.endZ - originZ;
    const len = Math.hypot(dx, dy, dz) || 1;

    this.network.send({
      type: 'shoot',
      seq: this.inputSeq,
      originX,
      originY,
      originZ,
      dirX: dx / len,
      dirY: dy / len,
      dirZ: dz / len,
      aiming: this.isAiming(),
    });
  }

  private findNearestLoot(): LootItem | null {
    if (!this.localSnapshot?.alive) return null;
    let best: LootItem | null = null;
    let bestD = 4.2;
    for (const item of this.lootItems.values()) {
      const d = Math.hypot(item.x - this.localMove.x, item.z - this.localMove.z);
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    return best;
  }

  private getCurrentPoiName(x: number, z: number): string {
    for (const poi of POINTS_OF_INTEREST) {
      if (Math.hypot(x - poi.x, z - poi.z) <= poi.radius * 1.15) {
        return poi.name;
      }
    }
    return 'Island Wilderness';
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Track FPS
    this.fpsSamples++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.6) {
      this.currentFps = Math.round(this.fpsSamples / this.fpsAccum);
      this.fpsSamples = 0;
      this.fpsAccum = 0;
    }

    // Hitstop ticks real dt while briefly pausing local sim feel
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    }
    const simDt = this.hitstopTimer > 0 ? dt * 0.25 : dt;

    // Animate island landmarks & safe zone wall
    if (this.island.radarDishPivot) {
      this.island.radarDishPivot.rotation.y += dt * 0.55;
    }
    this.island.waterMesh.position.y = Math.sin(now * 0.0012) * 0.08;

    if (this.zone) {
      this.island.safeZoneWall.visible = this.inMatch;
      this.island.safeZoneRing.visible = this.inMatch;
      this.island.safeZoneWall.position.x = this.zone.currentX;
      this.island.safeZoneWall.position.z = this.zone.currentZ;
      this.island.safeZoneWall.scale.set(this.zone.currentRadius, 1, this.zone.currentRadius);

      this.island.safeZoneRing.position.x = this.zone.currentX;
      this.island.safeZoneRing.position.z = this.zone.currentZ;
      this.island.safeZoneRing.scale.set(this.zone.currentRadius, 1, this.zone.currentRadius);
    } else {
      this.island.safeZoneWall.visible = false;
      this.island.safeZoneRing.visible = false;
    }

    if (!this.inMatch) {
      this.updateTitleCameraTour(dt);
    } else {
      this.updateMatchSimulation(simDt, dt, now);
    }

    this.updateParticlesAndTracers(dt);
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  /**
   * Software-WebGL fenceSync frame pacer per threejs skill (prevents CPU starvation in headless Chromium).
   */
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateTitleCameraTour(dt: number): void {
    this.titleOrbitTime += dt * 0.11;
    const radius = 260;
    const cx = Math.cos(this.titleOrbitTime) * radius + 15;
    const cz = Math.sin(this.titleOrbitTime) * radius - 35;
    const cy = 78 + Math.sin(this.titleOrbitTime * 1.6) * 16;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(10, 14, -40);
    if (Math.abs(this.camera.fov - 56) > 0.1) {
      this.camera.fov = 56;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateMatchSimulation(simDt: number, dt: number, now: number): void {
    // Rotate loot pickups gently
    for (const mesh of this.lootMeshes.values()) {
      const spinner = mesh.getObjectByName('spinner');
      if (spinner) {
        spinner.rotation.y += dt * 1.6;
        spinner.position.y = 0.58 + Math.sin(now * 0.003 + mesh.position.x) * 0.09;
      }
    }

    // Decay screen feedback
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.4);
    const recoilDecay = 1 - Math.exp(-12 * dt);
    this.recoilPitch += (0 - this.recoilPitch) * recoilDecay;
    this.recoilYaw += (0 - this.recoilYaw) * recoilDecay;

    // Arrow keys fallback camera rotation (handy without mouse lock)
    if (!this.isPaused) {
      const turnRate = 2.0 * this.settings.mouseSensitivity;
      if (this.keys.has('ArrowLeft')) this.yaw += turnRate * dt;
      if (this.keys.has('ArrowRight')) this.yaw -= turnRate * dt;
      if (this.keys.has('ArrowUp')) this.pitch = Math.min(0.48, this.pitch + 1.1 * dt);
      if (this.keys.has('ArrowDown')) this.pitch = Math.max(-0.58, this.pitch - 1.1 * dt);
    }

    // Read movement input
    let moveForward = 0;
    let moveRight = 0;
    if (!this.isPaused && this.localSnapshot?.alive) {
      if (this.keys.has('KeyW')) moveForward += 1;
      if (this.keys.has('KeyS')) moveForward -= 1;
      if (this.keys.has('KeyD')) moveRight += 1;
      if (this.keys.has('KeyA')) moveRight -= 1;
      if (Math.abs(this.touchMoveY) > 0.08) moveForward = -this.touchMoveY;
      if (Math.abs(this.touchMoveX) > 0.08) moveRight = this.touchMoveX;
    }

    const sprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint) && !this.isAiming();
    const crouch = this.keys.has('KeyC');
    const aim = this.isAiming();
    const jumpPressed = this.pendingJump;
    this.pendingJump = false;

    // Client-side movement prediction
    if (this.localSnapshot?.alive) {
      const activeSlot = this.localSnapshot.slots[this.localSnapshot.activeSlot];
      const wMult = activeSlot ? WEAPONS[activeSlot.weaponId].moveSpeedMultiplier : 1.0;

      const prevGrounded = this.localMove.grounded;
      this.localMove = stepPlayerMovement(
        this.localMove,
        {
          moveForward,
          moveRight,
          yaw: this.yaw,
          jump: jumpPressed,
          sprint,
          crouch,
          aim,
          weaponSpeedMult: this.localSnapshot.healing ? 0.35 : wMult,
        },
        simDt,
        this.layout.colliders
      );

      // Landing dust & footstep audio
      if (!prevGrounded && this.localMove.grounded) {
        this.spawnParticles(this.localMove.x, this.localMove.y + 0.1, this.localMove.z, 6, 0xcbd5e1, 3.2);
        soundEngine.playFootstep(true);
      }

      const horizSpeed = Math.hypot(this.localMove.vx, this.localMove.vz);
      if (this.localMove.grounded && horizSpeed > 1.2) {
        this.footstepAccum += horizSpeed * simDt;
        if (this.footstepAccum > (sprint ? 2.6 : 2.2)) {
          this.footstepAccum = 0;
          soundEngine.playFootstep(sprint);
        }
      }

      // Send authoritative input packets at 20Hz
      this.inputSendAccum += dt;
      if (this.inputSendAccum >= 0.05) {
        this.inputSeq++;
        this.network.send({
          type: 'input',
          seq: this.inputSeq,
          dt: this.inputSendAccum,
          moveForward,
          moveRight,
          yaw: this.yaw,
          pitch: this.pitch,
          jump: jumpPressed || this.keys.has('Space'),
          sprint,
          crouch,
          aim,
        });
        this.inputSendAccum = 0;
      }

      // Continuous fire for automatic weapons
      if (this.mouseLeftDown || this.touchShoot) {
        this.tryShoot(false);
      }

      // Safe-zone boundary warning audio
      if (this.zone && this.phase === 'playing') {
        const inside = Math.hypot(this.localMove.x - this.zone.currentX, this.localMove.z - this.zone.currentZ) <= this.zone.currentRadius;
        if (this.wasInSafeZone && !inside) {
          soundEngine.playZoneWarning();
        }
        this.wasInSafeZone = inside;
      }
    }

    // Update Local Character Rig
    if (this.localRig && this.localSnapshot) {
      const rig = this.localRig;
      rig.root.position.set(this.localMove.x, this.localMove.y, this.localMove.z);
      rig.root.rotation.y = this.yaw;
      const speed = Math.hypot(this.localMove.vx, this.localMove.vz);
      this.animateCharacterRig(rig, speed, this.localMove.crouching, this.localSnapshot.alive, this.pitch, dt);
      // Hide local rig body when zoomed into Sniper scope
      const scoped = this.isScopedActive();
      rig.root.visible = !scoped;
    }

    // Interpolate Remote Players & Bots smoothly
    const interpAlpha = 1 - Math.exp(-14 * dt);
    for (const ent of this.remoteEntities.values()) {
      ent.currX += (ent.targetX - ent.currX) * interpAlpha;
      ent.currY += (ent.targetY - ent.currY) * interpAlpha;
      ent.currZ += (ent.targetZ - ent.currZ) * interpAlpha;

      // Shortest angle yaw interpolation
      let dyaw = ent.targetYaw - ent.currYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      ent.currYaw += dyaw * interpAlpha;

      ent.rig.root.position.set(ent.currX, ent.currY, ent.currZ);
      ent.rig.root.rotation.y = ent.currYaw;
      this.animateCharacterRig(ent.rig, ent.speed, ent.crouching, ent.alive, 0, dt);
    }

    // Keep tight directional shadow frustum centered near player
    this.sunLight.position.set(this.localMove.x + 75, this.localMove.y + 115, this.localMove.z + 55);
    this.sunLight.target.position.set(this.localMove.x, this.localMove.y, this.localMove.z);
    this.sunLight.target.updateMatrixWorld();

    // Update Third-Person Over-The-Shoulder Camera with wall collision pull-in
    this.updateThirdPersonCamera(dt);

    // Prune old gunfire blips
    if (this.recentGunfire.length > 0) {
      this.recentGunfire = this.recentGunfire.filter((g) => now - g.time < 2200);
    }

    // Emit throttled HUD snapshot (~10Hz)
    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private animateCharacterRig(
    rig: CharacterRig,
    speed: number,
    crouching: boolean,
    alive: boolean,
    pitch: number,
    dt: number
  ): void {
    // Hit flash decay
    if (rig.hitFlashTimer > 0) {
      rig.hitFlashTimer -= dt;
      if (rig.hitFlashTimer <= 0) {
        for (const m of rig.flashMaterials) {
          m.emissive.setHex(0x000000);
          m.emissiveIntensity = 0;
        }
      }
    }

    // KO topple transition
    if (!alive) {
      rig.koTimer = Math.min(1, rig.koTimer + dt * 3.2);
      rig.bodyGroup.rotation.x = -Math.PI * 0.48 * rig.koTimer;
      rig.bodyGroup.position.y = 0.25 * rig.koTimer;
      rig.shadowDisc.visible = false;
      return;
    }

    rig.koTimer = 0;
    rig.bodyGroup.rotation.x = 0;
    rig.shadowDisc.visible = true;

    // Distance-synced stride cycle
    if (speed > 0.35) {
      rig.stridePhase += speed * dt * 1.45;
      const swing = Math.sin(rig.stridePhase) * Math.min(0.68, speed * 0.085);
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
    } else {
      const settle = 1 - Math.exp(-12 * dt);
      rig.leftLeg.rotation.x *= 1 - settle;
      rig.rightLeg.rotation.x *= 1 - settle;
    }

    // Smooth crouch compression
    const targetScaleY = crouching ? 0.76 : 1.0;
    rig.bodyGroup.scale.y += (targetScaleY - rig.bodyGroup.scale.y) * (1 - Math.exp(-14 * dt));
    rig.bodyGroup.position.y = 0;

    // Subtle upper-body pitch aim tracking
    rig.rightArm.rotation.x = 1.25 + pitch * 0.65;
    rig.headGroup.rotation.x = pitch * 0.45;
  }

  private isScopedActive(): boolean {
    if (!this.isAiming() || !this.localSnapshot) return false;
    const w = this.localSnapshot.slots[this.localSnapshot.activeSlot]?.weaponId;
    return w === 'sniper';
  }

  private updateThirdPersonCamera(dt: number): void {
    const aim = this.isAiming();
    const scoped = this.isScopedActive();
    const slot = this.localSnapshot?.slots[this.localSnapshot.activeSlot];
    const activeWeapon = slot ? WEAPONS[slot.weaponId] : WEAPONS.pistol;

    const effYaw = this.yaw + this.recoilYaw;
    const effPitch = Math.max(-0.6, Math.min(0.52, this.pitch + this.recoilPitch));

    // Trauma shake
    const shakeMag = this.cameraTrauma * this.cameraTrauma * 0.28;
    const shakeX = (Math.random() - 0.5) * shakeMag;
    const shakeY = (Math.random() - 0.5) * shakeMag;

    // Smooth FOV transition (sprint widen / ADS zoom / sniper optic zoom)
    const targetFov = aim
      ? activeWeapon.adsFov
      : this.localMove.sprinting
      ? 70
      : this.localMove.parachuting
      ? 74
      : 64;
    this.currentFov += (targetFov - this.currentFov) * (1 - Math.exp(-12 * dt));
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const eyeHeight = this.localMove.crouching ? 1.25 : 1.68;
    const pivotX = this.localMove.x;
    const pivotY = this.localMove.y + eyeHeight;
    const pivotZ = this.localMove.z;

    const sinY = Math.sin(effYaw);
    const cosY = Math.cos(effYaw);
    const cosP = Math.cos(effPitch);
    const sinP = Math.sin(effPitch);

    // Forward look direction vector
    const fwdX = -sinY * cosP;
    const fwdY = sinP;
    const fwdZ = -cosY * cosP;

    // Right shoulder vector
    const rightX = cosY;
    const rightZ = -sinY;

    if (scoped) {
      // First-person optic scope camera position
      this.camPos.set(pivotX + shakeX * 0.2, pivotY + 0.08 + shakeY * 0.2, pivotZ);
      this.camLook.set(pivotX + fwdX * 40, pivotY + fwdY * 40, pivotZ + fwdZ * 40);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      return;
    }

    const desiredDist = this.localMove.parachuting ? 7.8 : aim ? 2.5 : 4.8;
    const shoulderOffset = this.localMove.parachuting ? 0 : aim ? 0.68 : 0.85;
    const verticalPitchWeight = effPitch > 0 ? 0.58 : 0.92;

    let wantX = pivotX - fwdX * desiredDist + rightX * shoulderOffset;
    let wantY = pivotY - fwdY * desiredDist * verticalPitchWeight + (this.localMove.parachuting ? 1.8 : 0.42);
    let wantZ = pivotZ - fwdZ * desiredDist + rightZ * shoulderOffset;

    // Camera wall collision pull-in against world AABBs
    const rayDx = wantX - pivotX;
    const rayDy = wantY - pivotY;
    const rayDz = wantZ - pivotZ;
    const rayLen = Math.hypot(rayDx, rayDy, rayDz) || 1;
    let safeDist = rayLen;

    for (let i = 0; i < this.layout.colliders.length; i++) {
      const hitT = intersectRayAABB(
        {
          ox: pivotX,
          oy: pivotY,
          oz: pivotZ,
          dx: rayDx / rayLen,
          dy: rayDy / rayLen,
          dz: rayDz / rayLen,
        },
        this.layout.colliders[i],
        safeDist
      );
      if (hitT !== null && hitT - 0.35 < safeDist) {
        safeDist = Math.max(0.75, hitT - 0.35);
      }
    }

    const pullRatio = safeDist / rayLen;
    wantX = pivotX + rayDx * pullRatio;
    wantY = pivotY + rayDy * pullRatio;
    wantZ = pivotZ + rayDz * pullRatio;

    // Keep camera above terrain surface
    const camGround = getTerrainHeight(wantX, wantZ) + 0.45;
    if (wantY < camGround) wantY = camGround;

    const damp = 1 - Math.exp(-18 * dt);
    this.camPos.x += (wantX - this.camPos.x) * damp;
    this.camPos.y += (wantY - this.camPos.y) * damp;
    this.camPos.z += (wantZ - this.camPos.z) * damp;

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camLook.set(
      pivotX + rightX * shoulderOffset * 0.45 + fwdX * 36,
      pivotY + fwdY * 36,
      pivotZ + rightZ * shoulderOffset * 0.45 + fwdZ * 36
    );
    this.camera.lookAt(this.camLook);
  }

  private updateParticlesAndTracers(dt: number): void {
    let anyParticleChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticleChanged = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _mat4.makeTranslation(0, -500, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      p.vy -= 14 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const frac = p.life / p.maxLife;
      const s = p.scale * frac;
      _vecB.set(p.x, p.y, p.z);
      _scale.set(s, s, s);
      _quat.identity();
      _mat4.compose(_vecB, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyParticleChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = this.tracers[i];
      if (tr.life <= 0) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.line.visible = false;
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = tr.life / tr.maxLife;
      }
    }
  }

  private emitHud(): void {
    const local = this.localSnapshot;
    const inSafeZone =
      !this.zone || !local
        ? true
        : Math.hypot(this.localMove.x - this.zone.currentX, this.localMove.z - this.zone.currentZ) <=
          this.zone.currentRadius;

    const slot = local?.slots[local.activeSlot];
    const wCfg = slot ? WEAPONS[slot.weaponId] : WEAPONS.pistol;
    const moveSpeed = Math.hypot(this.localMove.vx, this.localMove.vz);
    const spread = (this.isAiming() ? wCfg.adsSpread : wCfg.hipSpread) + moveSpeed * 0.002 + this.recoilPitch * 0.35;

    this.callbacks.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      roomCode: this.roomCode,
      countdown: this.countdown,
      matchElapsed: this.matchElapsed,
      aliveCount: this.aliveCount,
      humanCount: this.humanCount,
      totalPlayers: this.totalPlayers,
      rttMs: this.network.rttMs,
      fps: this.currentFps,
      localPlayer: local
        ? {
            ...local,
            x: this.localMove.x,
            y: this.localMove.y,
            z: this.localMove.z,
            yaw: this.yaw,
            pitch: this.pitch,
            crouching: this.localMove.crouching,
            sprinting: this.localMove.sprinting,
            parachuting: this.localMove.parachuting,
            aiming: this.isAiming(),
          }
        : null,
      nearestLoot: this.findNearestLoot(),
      inSafeZone,
      zone: this.zone,
      killFeed: this.killFeed,
      hitMarker: this.hitMarker,
      damageFlash: this.damageFlash,
      damageDirectionAngle: this.damageDirectionAngle,
      pointerLocked: this.pointerLocked,
      isScoped: this.isScopedActive(),
      activePoiName: this.getCurrentPoiName(this.localMove.x, this.localMove.z),
      crosshairSpread: spread,
      otherPlayers: Array.from(this.remoteEntities.values()).map((e) => ({
        id: e.id,
        x: e.currX,
        z: e.currZ,
        alive: e.alive,
        isBot: false,
      })),
      recentGunfire: this.recentGunfire,
      lootItems: Array.from(this.lootItems.values()),
      connectionError: this.connectionError,
    });
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // Do not hijack typing in text inputs
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (!this.inMatch) return;

    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      this.callbacks.onTogglePause();
      return;
    }

    if (this.isPaused) return;

    if (e.code === 'KeyM') {
      e.preventDefault();
      this.callbacks.onToggleMap();
      return;
    }

    if (!this.keys.has(e.code)) {
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.localMove.parachuting) this.triggerFastDrop();
        else this.triggerJump();
      } else if (e.code === 'KeyR') {
        this.triggerReload();
      } else if (e.code === 'KeyE') {
        this.triggerPickupNearest();
      } else if (e.code === 'Digit1') {
        this.triggerSwitchWeapon(0);
      } else if (e.code === 'Digit2') {
        this.triggerSwitchWeapon(1);
      } else if (e.code === 'Digit4') {
        this.triggerUseHeal('bandage');
      } else if (e.code === 'Digit5') {
        this.triggerUseHeal('medkit');
      }
    }

    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (!this.inMatch || this.isPaused) return;
    if (e.target !== this.renderer.domElement) return;
    soundEngine.unlock();

    if (e.button === 0) {
      if (!this.pointerLocked) {
        this.requestPointerLock();
      }
      this.mouseLeftDown = true;
      this.draggingLook = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.tryShoot(true);
    } else if (e.button === 2) {
      this.mouseRightDown = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseLeftDown = false;
      this.draggingLook = false;
    } else if (e.button === 2) {
      this.mouseRightDown = false;
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.inMatch || this.isPaused) return;
    if (!this.pointerLocked && !this.draggingLook) return;

    if (this.ignoreNextPointerLockMove) {
      this.ignoreNextPointerLockMove = false;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      return;
    }

    const rawDx = this.pointerLocked ? e.movementX : e.clientX - this.lastMouseX;
    const rawDy = this.pointerLocked ? e.movementY : e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    // Guard against browser pointer-lock acquisition jump spikes
    if (Math.abs(rawDx) > 260 || Math.abs(rawDy) > 260) return;
    const dx = Math.max(-85, Math.min(85, rawDx));
    const dy = Math.max(-85, Math.min(85, rawDy));

    const sens = 0.0024 * this.settings.mouseSensitivity * (this.isAiming() ? 0.5 : 1.0);
    this.yaw -= dx * sens;
    this.pitch = Math.max(-0.58, Math.min(0.48, this.pitch - dy * sens));
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.inMatch) e.preventDefault();
  };

  private onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (locked !== this.pointerLocked) {
      this.ignoreNextPointerLockMove = true;
    }
    this.pointerLocked = locked;
    this.emitHud();
  };

  private onWindowBlur = () => {
    this.keys.clear();
    this.mouseLeftDown = false;
    this.mouseRightDown = false;
    this.draggingLook = false;
  };

  private handleResize = () => {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, rect.width || window.innerWidth);
    const h = Math.max(1, rect.height || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('blur', this.onWindowBlur);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.network.disconnect();
    soundEngine.stopAllLoops();

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('blur', this.onWindowBlur);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

// Keep unused vector helper referenced cleanly
void _vecC;
