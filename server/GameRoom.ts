import crypto from 'crypto';
import type { WebSocket } from 'ws';
import {
  getTerrainHeight,
  getWorldLayout,
  WorldLayout,
} from '../shared/config/mapData';
import {
  AMMO_PACK_AMOUNTS,
  AmmoType,
  MAX_RESERVE_AMMO,
  WeaponId,
  WEAPONS,
  WEAPON_LIST,
} from '../shared/config/weapons';
import {
  CHARACTER_SKINS,
  computeMatchRewards,
  DROP_TRAILS,
  WEAPON_SKINS,
} from '../shared/config/progression';
import {
  castWeaponRay,
  computeDamageWithProtection,
  TargetCapsule,
} from '../shared/combat/ballistics';
import { MovementState, stepPlayerMovement } from '../shared/physics/movement';
import { SafeZoneController } from '../shared/zone/safeZone';
import {
  ClientMessage,
  KillFeedEntry,
  LootItem,
  MatchMode,
  MatchPhase,
  MatchResultSummary,
  PlayerSnapshot,
  RoomInfo,
  ServerMessage,
  ShotVisualEvent,
  WeaponSlotState,
} from '../shared/types/protocol';
import { BOT_CALLSIGNS, BotActorView, BotBrain, createBotBrain, updateBotAI } from './BotAI';

const TICK_RATE = 20;
const TICK_DT = 1 / TICK_RATE;
const MAX_PICKUP_DIST = 4.6;
const BANDAGE_TIME = 2.6;
const MEDKIT_TIME = 4.4;

interface ServerPlayer {
  id: string;
  reconnectToken: string;
  ws: WebSocket | null;
  name: string;
  isBot: boolean;
  botBrain: BotBrain | null;
  skinId: string;
  weaponSkinId: string;
  trailId: string;
  move: MovementState;
  yaw: number;
  pitch: number;
  aiming: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  helmet: number;
  maxHelmet: number;
  alive: boolean;
  deathOrder: number;
  joinedAt: number;
  diedAt: number | null;
  activeSlot: 0 | 1;
  slots: [WeaponSlotState | null, WeaponSlotState | null];
  reserveAmmo: Record<AmmoType, number>;
  bandages: number;
  medkits: number;
  reloading: boolean;
  reloadTimer: number;
  reloadDuration: number;
  healing: boolean;
  healTimer: number;
  healDuration: number;
  healType: 'bandage' | 'medkit' | null;
  lastShotAt: number;
  kills: number;
  damageDealt: number;
  lastSeq: number;
  lastAttackedBy: string | null;
  lastAttackedAt: number;
  zoneDamageAccum: number;
  pendingInputs: Array<Extract<ClientMessage, { type: 'input' }>>;
  resultSent: boolean;
  disconnectedAt: number | null;
  msgCountWindow: number;
  msgWindowStart: number;
}

export class GameRoom {
  public readonly roomId: string;
  public readonly code: string;
  public readonly mode: MatchMode;
  public readonly maxPlayers: number;
  public phase: MatchPhase = 'lobby';
  public countdown: number;
  public matchElapsed = 0;

  private layout: WorldLayout;
  private zone: SafeZoneController;
  private players = new Map<string, ServerPlayer>();
  private loot = new Map<string, LootItem>();
  private pendingShotFx: ShotVisualEvent[] = [];
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private matchStartTime = 0;
  private finishedAt: number | null = null;
  private deathCounter = 0;
  private lootSeq = 1;
  private onEmptyCallback: (roomId: string) => void;

  constructor(params: {
    mode: MatchMode;
    code: string;
    maxPlayers?: number;
    onEmpty: (roomId: string) => void;
  }) {
    this.roomId = crypto.randomUUID().slice(0, 10);
    this.code = params.code;
    this.mode = params.mode;
    this.maxPlayers = params.maxPlayers ?? Math.min(20, Number(process.env.MAX_PLAYERS_PER_ROOM || 20));
    this.countdown =
      params.mode === 'training'
        ? 1.5
        : params.mode === 'friend'
        ? 8
        : Number(process.env.LOBBY_COUNTDOWN_SECONDS || 5);
    this.onEmptyCallback = params.onEmpty;
    this.layout = getWorldLayout();
    this.zone = new SafeZoneController(Date.now());

    this.spawnInitialLoot();
    this.startLoop();
  }

  public getInfo(): RoomInfo {
    let humanCount = 0;
    let botCount = 0;
    for (const p of this.players.values()) {
      if (p.isBot) botCount++;
      else if (p.ws && p.ws.readyState === 1) humanCount++;
    }
    return {
      roomId: this.roomId,
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      humanCount,
      botCount,
      maxPlayers: this.maxPlayers,
      joinable: this.isJoinable(),
    };
  }

  public isJoinable(): boolean {
    if (this.phase === 'finished') return false;
    if (this.phase === 'lobby') return this.players.size < this.maxPlayers;
    // Allow human players (especially friend invite links) to drop into early match replacing an alive bot
    if ((this.phase === 'deploying' || this.phase === 'playing') && this.matchElapsed < 45) {
      return this.getHumanCount() < this.maxPlayers;
    }
    return false;
  }

  public getHumanCount(): number {
    let n = 0;
    for (const p of this.players.values()) {
      if (!p.isBot && p.ws && p.ws.readyState === 1) n++;
    }
    return n;
  }

  private sanitizeName(raw: string): string {
    const cleaned = String(raw || 'Survivor')
      .replace(/[^a-zA-Z0-9 _-]/g, '')
      .trim()
      .slice(0, 18);
    return cleaned.length >= 2 ? cleaned : 'Survivor';
  }

  public addHumanPlayer(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join' }>
  ): ServerPlayer | null {
    // Reconnect check
    if (msg.reconnectToken) {
      for (const existing of this.players.values()) {
        if (!existing.isBot && existing.reconnectToken === msg.reconnectToken) {
          existing.ws = ws;
          existing.disconnectedAt = null;
          this.sendWelcome(existing);
          return existing;
        }
      }
    }

    // If joining during early deploying and room is full of bots, replace one alive bot
    if (this.players.size >= this.maxPlayers) {
      let replacedBotId: string | null = null;
      for (const p of this.players.values()) {
        if (p.isBot && p.alive) {
          replacedBotId = p.id;
          break;
        }
      }
      if (replacedBotId) {
        this.players.delete(replacedBotId);
      } else {
        return null;
      }
    }

    const id = `p_${crypto.randomBytes(4).toString('hex')}`;
    const reconnectToken = crypto.randomBytes(12).toString('hex');
    const spawnIdx = this.players.size % this.layout.dropZones.length;
    const dz = this.layout.dropZones[spawnIdx];
    const startX = dz.x + (Math.random() - 0.5) * 8;
    const startZ = dz.z + (Math.random() - 0.5) * 8;
    const groundY = Math.max(1, getTerrainHeight(startX, startZ));

    // Face toward Radar Ridge / island center so spawn vista always shows landmarks
    const faceYaw = Math.atan2(-(20 - startX), -(-245 - startZ));

    const validSkin = CHARACTER_SKINS.some((s) => s.id === msg.skinId)
      ? msg.skinId
      : CHARACTER_SKINS[0].id;
    const validWeaponSkin = WEAPON_SKINS.some((s) => s.id === msg.weaponSkinId)
      ? msg.weaponSkinId
      : WEAPON_SKINS[0].id;
    const validTrail = DROP_TRAILS.some((t) => t.id === msg.trailId)
      ? msg.trailId
      : DROP_TRAILS[0].id;

    const player: ServerPlayer = {
      id,
      reconnectToken,
      ws,
      name: this.sanitizeName(msg.name),
      isBot: false,
      botBrain: null,
      skinId: validSkin,
      weaponSkinId: validWeaponSkin,
      trailId: validTrail,
      move: {
        x: startX,
        y: this.phase === 'deploying' || this.phase === 'playing' ? groundY + 24 : groundY,
        z: startZ,
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: this.phase === 'lobby',
        crouching: false,
        sprinting: false,
        parachuting: this.phase === 'deploying' || this.phase === 'playing',
        coyoteTimer: 0,
        jumpBufferTimer: 0,
      },
      yaw: faceYaw,
      pitch: 0,
      aiming: false,
      hp: 100,
      maxHp: 100,
      armor: 0,
      maxArmor: 100,
      helmet: 0,
      maxHelmet: 60,
      alive: true,
      deathOrder: 0,
      joinedAt: Date.now(),
      diedAt: null,
      activeSlot: 0,
      slots: [{ weaponId: 'pistol', ammoInMag: WEAPONS.pistol.magazineSize }, null],
      reserveAmmo: {
        rifle: 0,
        smg: 0,
        shells: 0,
        sniper: 0,
        pistol: 30,
      },
      bandages: 2,
      medkits: 0,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: 0,
      healing: false,
      healTimer: 0,
      healDuration: 0,
      healType: null,
      lastShotAt: 0,
      kills: 0,
      damageDealt: 0,
      lastSeq: 0,
      lastAttackedBy: null,
      lastAttackedAt: 0,
      zoneDamageAccum: 0,
      pendingInputs: [],
      resultSent: false,
      disconnectedAt: null,
      msgCountWindow: 0,
      msgWindowStart: Date.now(),
    };

    this.players.set(id, player);
    this.sendWelcome(player);
    this.broadcastSnapshot();
    return player;
  }

  private sendWelcome(player: ServerPlayer): void {
    this.sendToPlayer(player, {
      type: 'welcome',
      playerId: player.id,
      reconnectToken: player.reconnectToken,
      roomId: this.roomId,
      roomCode: this.code,
      mode: this.mode,
      phase: this.phase,
      countdown: this.countdown,
      maxPlayers: this.maxPlayers,
      loot: Array.from(this.loot.values()),
      zone: this.zone.state,
    });
  }

  public handleDisconnect(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return;
    p.ws = null;
    p.disconnectedAt = Date.now();
  }

  public handleClientMessage(playerId: string, msg: ClientMessage): void {
    const p = this.players.get(playerId);
    if (!p || p.isBot) return;

    // Simple per-socket anti-flood rate limit (max 90 msgs / sec)
    const now = Date.now();
    if (now - p.msgWindowStart > 1000) {
      p.msgWindowStart = now;
      p.msgCountWindow = 0;
    }
    p.msgCountWindow++;
    if (p.msgCountWindow > 90) return;

    switch (msg.type) {
      case 'ping':
        this.sendToPlayer(p, {
          type: 'pong',
          clientTime: Number(msg.clientTime) || 0,
          serverTime: now,
        });
        break;
      case 'input':
        if (p.pendingInputs.length < 8) {
          p.pendingInputs.push(msg);
        }
        break;
      case 'shoot':
        if (this.phase === 'playing' && p.alive && !p.move.parachuting) {
          this.processShot(p, msg.originX, msg.originY, msg.originZ, msg.dirX, msg.dirY, msg.dirZ, msg.aiming);
        }
        break;
      case 'reload':
        if (p.alive) this.startReload(p);
        break;
      case 'switch_slot':
        if (p.alive && (msg.slot === 0 || msg.slot === 1) && p.slots[msg.slot]) {
          p.activeSlot = msg.slot;
          p.reloading = false;
          p.reloadTimer = 0;
        }
        break;
      case 'pickup':
        if (p.alive && typeof msg.lootId === 'string') {
          this.processPickup(p, msg.lootId);
        }
        break;
      case 'use_heal':
        if (p.alive && (msg.item === 'bandage' || msg.item === 'medkit')) {
          this.startHeal(p, msg.item);
        }
        break;
      case 'drop_now':
        if (p.move.parachuting) {
          const gy = Math.max(0.5, getTerrainHeight(p.move.x, p.move.z));
          p.move.y = gy;
          p.move.vy = 0;
          p.move.grounded = true;
          p.move.parachuting = false;
        }
        break;
      case 'leave':
        this.removePlayerImmediately(playerId);
        break;
    }
  }

  private removePlayerImmediately(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (p.alive && (this.phase === 'playing' || this.phase === 'deploying')) {
      p.alive = false;
      p.diedAt = Date.now();
      this.deathCounter++;
      p.deathOrder = this.deathCounter;
    }
    p.ws = null;
    this.players.delete(playerId);
    this.checkWinner();
    if (this.getHumanCount() === 0) {
      this.cleanup();
    }
  }

  private spawnInitialLoot(): void {
    this.loot.clear();
    for (const anchor of this.layout.lootAnchors) {
      // Spawn a weapon + ammo pair or support item at each anchor
      const roll = Math.random();
      if (roll < 0.56) {
        const w = this.pickRandomWeapon(anchor.highTier);
        this.addLootItem({
          kind: 'weapon',
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          rarity: w.rarity,
          weaponId: w.id,
          ammoType: w.ammoType,
          amount: w.magazineSize,
          label: w.name,
        });
        // Companion ammo box next to weapon
        this.addLootItem({
          kind: 'ammo',
          x: anchor.x + 1.2,
          y: getTerrainHeight(anchor.x + 1.2, anchor.z + 0.6),
          z: anchor.z + 0.6,
          rarity: 'common',
          ammoType: w.ammoType,
          amount: AMMO_PACK_AMOUNTS[w.ammoType],
          label: `${w.ammoType.toUpperCase()} Ammo (${AMMO_PACK_AMOUNTS[w.ammoType]})`,
        });
      } else if (roll < 0.72) {
        this.addLootItem({
          kind: 'armor',
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          rarity: anchor.highTier ? 'rare' : 'uncommon',
          amount: anchor.highTier ? 75 : 50,
          label: anchor.highTier ? 'Heavy Tactical Vest' : 'Light Kevlar Vest',
        });
      } else if (roll < 0.84) {
        this.addLootItem({
          kind: 'helmet',
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          rarity: anchor.highTier ? 'rare' : 'uncommon',
          amount: anchor.highTier ? 60 : 40,
          label: anchor.highTier ? 'Ballistic Helmet' : 'Scout Helmet',
        });
      } else if (roll < 0.93) {
        this.addLootItem({
          kind: 'medkit',
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          rarity: 'rare',
          amount: 1,
          label: 'Field Medkit',
        });
      } else {
        this.addLootItem({
          kind: 'bandage',
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          rarity: 'common',
          amount: 2,
          label: 'Bandages (x2)',
        });
      }
    }
  }

  private pickRandomWeapon(highTier: boolean) {
    let total = 0;
    const weights = WEAPON_LIST.map((w) => {
      let wt = w.spawnWeight;
      if (highTier && (w.id === 'sniper' || w.id === 'dmr' || w.id === 'assault_rifle')) {
        wt *= 1.85;
      }
      total += wt;
      return { w, wt };
    });
    let r = Math.random() * total;
    for (const entry of weights) {
      r -= entry.wt;
      if (r <= 0) return entry.w;
    }
    return WEAPONS.assault_rifle;
  }

  private addLootItem(spec: Omit<LootItem, 'id'>): LootItem {
    const id = `l_${this.lootSeq++}`;
    const item: LootItem = { id, ...spec };
    this.loot.set(id, item);
    return item;
  }

  private startMatchDeployment(): void {
    // Fill remaining slots up to maxPlayers with server-controlled tactical bots
    let botIndex = 0;
    while (this.players.size < this.maxPlayers) {
      const botId = `bot_${botIndex}_${crypto.randomBytes(2).toString('hex')}`;
      const callsign = BOT_CALLSIGNS[botIndex % BOT_CALLSIGNS.length];
      const dz = this.layout.dropZones[(this.players.size + botIndex) % this.layout.dropZones.length];
      const x = dz.x + (Math.random() - 0.5) * 45;
      const z = dz.z + (Math.random() - 0.5) * 45;
      const gy = Math.max(1.5, getTerrainHeight(x, z));

      const bot: ServerPlayer = {
        id: botId,
        reconnectToken: '',
        ws: null,
        name: callsign,
        isBot: true,
        botBrain: createBotBrain(botIndex),
        skinId: CHARACTER_SKINS[botIndex % CHARACTER_SKINS.length].id,
        weaponSkinId: WEAPON_SKINS[botIndex % WEAPON_SKINS.length].id,
        trailId: DROP_TRAILS[botIndex % DROP_TRAILS.length].id,
        move: {
          x,
          y: gy + 24 + Math.random() * 8,
          z,
          vx: 0,
          vy: 0,
          vz: 0,
          grounded: false,
          crouching: false,
          sprinting: false,
          parachuting: true,
          coyoteTimer: 0,
          jumpBufferTimer: 0,
        },
        yaw: Math.random() * Math.PI * 2,
        pitch: 0,
        aiming: false,
        hp: 100,
        maxHp: 100,
        armor: botIndex % 3 === 0 ? 35 : 0,
        maxArmor: 100,
        helmet: 0,
        maxHelmet: 60,
        alive: true,
        deathOrder: 0,
        joinedAt: Date.now(),
        diedAt: null,
        activeSlot: 0,
        slots: [{ weaponId: 'pistol', ammoInMag: WEAPONS.pistol.magazineSize }, null],
        reserveAmmo: {
          rifle: 30,
          smg: 40,
          shells: 12,
          sniper: 10,
          pistol: 45,
        },
        bandages: 2,
        medkits: botIndex % 4 === 0 ? 1 : 0,
        reloading: false,
        reloadTimer: 0,
        reloadDuration: 0,
        healing: false,
        healTimer: 0,
        healDuration: 0,
        healType: null,
        lastShotAt: 0,
        kills: 0,
        damageDealt: 0,
        lastSeq: 0,
        lastAttackedBy: null,
        lastAttackedAt: 0,
        zoneDamageAccum: 0,
        pendingInputs: [],
        resultSent: false,
        disconnectedAt: null,
        msgCountWindow: 0,
        msgWindowStart: Date.now(),
      };
      this.players.set(botId, bot);
      botIndex++;
    }

    // Place human players into parachute airdrop over clear drop zones
    let hIdx = 0;
    for (const p of this.players.values()) {
      if (!p.isBot) {
        const dz = this.layout.dropZones[hIdx % this.layout.dropZones.length];
        p.move.x = dz.x + (Math.random() - 0.5) * 10;
        p.move.z = dz.z + (Math.random() - 0.5) * 10;
        const gy = Math.max(1.5, getTerrainHeight(p.move.x, p.move.z));
        p.move.y = gy + 24;
        p.move.vy = 0;
        p.move.grounded = false;
        p.move.parachuting = true;
        hIdx++;
      }
    }

    this.phase = 'deploying';
    this.matchStartTime = Date.now();
    this.matchElapsed = 0;
  }

  private startLoop(): void {
    this.tickInterval = setInterval(() => this.tick(), 1000 / TICK_RATE);
  }

  private tick(): void {
    const now = Date.now();

    // Clean up long-disconnected human players (15s grace window)
    for (const p of Array.from(this.players.values())) {
      if (!p.isBot && p.disconnectedAt && now - p.disconnectedAt > 15000) {
        this.removePlayerImmediately(p.id);
      }
    }

    if (this.getHumanCount() === 0 && (this.phase === 'finished' || this.matchElapsed > 10)) {
      this.cleanup();
      return;
    }

    if (this.phase === 'lobby') {
      this.countdown -= TICK_DT;
      // Allow players to move freely on the island during staging countdown
      this.stepHumanInputs(now);
      if (this.countdown <= 0) {
        this.startMatchDeployment();
      }
    } else if (this.phase === 'deploying' || this.phase === 'playing') {
      this.matchElapsed += TICK_DT;

      if (this.phase === 'deploying') {
        // Transition to active combat as soon as any human lands or after 3.5s
        let anyHumanLanded = false;
        for (const p of this.players.values()) {
          if (!p.isBot && !p.move.parachuting) {
            anyHumanLanded = true;
            break;
          }
        }
        if (anyHumanLanded || this.matchElapsed >= 3.5) {
          this.phase = 'playing';
        }
      }

      this.stepHumanInputs(now);
      this.stepBots(now);
      this.stepTimersAndZone(now);
      this.checkWinner();
    } else if (this.phase === 'finished') {
      if (this.finishedAt && now - this.finishedAt > 45000) {
        this.cleanup();
        return;
      }
    }

    this.broadcastSnapshot();
    if (this.pendingShotFx.length > 0) {
      this.broadcast({ type: 'shot_fx', events: this.pendingShotFx });
      this.pendingShotFx = [];
    }
  }

  private stepHumanInputs(now: number): void {
    for (const p of this.players.values()) {
      if (p.isBot || !p.alive) continue;

      if (p.pendingInputs.length > 0) {
        const inputs = p.pendingInputs.splice(0, p.pendingInputs.length);
        for (const inp of inputs) {
          const dt = Math.min(0.08, Math.max(0.008, Number(inp.dt) || TICK_DT));
          p.yaw = Number.isFinite(inp.yaw) ? inp.yaw : p.yaw;
          p.pitch = Math.max(-1.25, Math.min(1.25, Number.isFinite(inp.pitch) ? inp.pitch : p.pitch));
          p.aiming = Boolean(inp.aim);

          // Moving rapidly cancels healing
          if (p.healing && (Math.abs(inp.moveForward) > 0.35 || Math.abs(inp.moveRight) > 0.35 || inp.jump)) {
            p.healing = false;
            p.healTimer = 0;
            p.healType = null;
          }

          const activeWeapon = p.slots[p.activeSlot];
          const wMult = activeWeapon ? WEAPONS[activeWeapon.weaponId].moveSpeedMultiplier : 1.0;

          p.move = stepPlayerMovement(
            p.move,
            {
              moveForward: inp.moveForward,
              moveRight: inp.moveRight,
              yaw: p.yaw,
              jump: Boolean(inp.jump),
              sprint: Boolean(inp.sprint),
              crouch: Boolean(inp.crouch),
              aim: p.aiming,
              weaponSpeedMult: p.healing ? 0.35 : wMult,
            },
            dt,
            this.layout.colliders
          );
          p.lastSeq = inp.seq;
        }
      } else {
        // Apply gravity/parachute even when idle
        p.move = stepPlayerMovement(
          p.move,
          {
            moveForward: 0,
            moveRight: 0,
            yaw: p.yaw,
            jump: false,
            sprint: false,
            crouch: p.move.crouching,
            aim: p.aiming,
          },
          TICK_DT,
          this.layout.colliders
        );
      }

      // Suppress unused param warning
      void now;
    }
  }

  private stepBots(now: number): void {
    const actorViews: BotActorView[] = [];
    for (const p of this.players.values()) {
      const slot = p.slots[p.activeSlot] ?? p.slots[0];
      actorViews.push({
        id: p.id,
        x: p.move.x,
        y: p.move.y,
        z: p.move.z,
        yaw: p.yaw,
        pitch: p.pitch,
        hp: p.hp,
        maxHp: p.maxHp,
        alive: p.alive,
        crouching: p.move.crouching,
        parachuting: p.move.parachuting,
        reloading: p.reloading,
        healing: p.healing,
        bandages: p.bandages,
        medkits: p.medkits,
        weaponId: slot ? slot.weaponId : 'pistol',
        ammoInMag: slot ? slot.ammoInMag : 0,
        hasPrimaryWeapon: Boolean(
          (p.slots[0] && p.slots[0].weaponId !== 'pistol') ||
            (p.slots[1] && p.slots[1].weaponId !== 'pistol')
        ),
        lastAttackedBy: p.lastAttackedBy,
        lastAttackedAt: p.lastAttackedAt,
      });
    }

    const lootArr = Array.from(this.loot.values());

    for (const p of this.players.values()) {
      if (!p.isBot || !p.alive || !p.botBrain) continue;
      const view = actorViews.find((a) => a.id === p.id);
      if (!view) continue;

      const dec = updateBotAI(
        view,
        p.botBrain,
        actorViews,
        lootArr,
        this.zone.state,
        this.layout.colliders,
        now,
        TICK_DT
      );

      p.yaw = dec.yaw;
      p.pitch = dec.pitch;
      p.aiming = dec.aim;

      const activeWeapon = p.slots[p.activeSlot];
      const wMult = activeWeapon ? WEAPONS[activeWeapon.weaponId].moveSpeedMultiplier : 1.0;

      p.move = stepPlayerMovement(
        p.move,
        {
          moveForward: dec.moveForward,
          moveRight: dec.moveRight,
          yaw: dec.yaw,
          jump: dec.jump,
          sprint: dec.sprint,
          crouch: dec.crouch,
          aim: dec.aim,
          weaponSpeedMult: p.healing ? 0.3 : wMult,
        },
        TICK_DT,
        this.layout.colliders
      );

      if (dec.wantPickupId) {
        this.processPickup(p, dec.wantPickupId);
      }
      if (dec.wantHeal) {
        this.startHeal(p, dec.wantHeal);
      }
      if (dec.wantReload) {
        this.startReload(p);
      }
      if (dec.wantShoot && this.phase === 'playing' && !p.move.parachuting) {
        const eyeY = p.move.y + (p.move.crouching ? 1.05 : 1.5);
        this.processShot(p, p.move.x, eyeY, p.move.z, dec.shootDirX, dec.shootDirY, dec.shootDirZ, dec.aim);
      }
    }
  }

  private stepTimersAndZone(now: number): void {
    if (this.phase === 'playing') {
      this.zone.update(TICK_DT);
    }

    for (const p of this.players.values()) {
      if (!p.alive) continue;

      // Reload progression
      if (p.reloading) {
        p.reloadTimer -= TICK_DT;
        if (p.reloadTimer <= 0) {
          this.finishReload(p);
        }
      }

      // Healing progression
      if (p.healing) {
        p.healTimer -= TICK_DT;
        if (p.healTimer <= 0) {
          if (p.healType === 'medkit' && p.medkits > 0) {
            p.medkits -= 1;
            p.hp = p.maxHp;
          } else if (p.healType === 'bandage' && p.bandages > 0) {
            p.bandages -= 1;
            p.hp = Math.min(p.maxHp, p.hp + 28);
          }
          p.healing = false;
          p.healTimer = 0;
          p.healType = null;
        }
      }

      // Safe-zone storm damage
      if (this.phase === 'playing' && !p.move.parachuting && this.zone.isOutsideZone(p.move.x, p.move.z)) {
        p.zoneDamageAccum += this.zone.state.damagePerSecond * TICK_DT;
        if (p.zoneDamageAccum >= 1) {
          const dmg = Math.floor(p.zoneDamageAccum);
          p.zoneDamageAccum -= dmg;
          this.applyDamage(p, dmg, null, 'Safe Zone', false, p.move.x, p.move.z, true, now);
        }
      } else {
        p.zoneDamageAccum = 0;
      }
    }
  }

  private startReload(p: ServerPlayer): void {
    if (p.reloading) return;
    const slot = p.slots[p.activeSlot];
    if (!slot) return;
    const cfg = WEAPONS[slot.weaponId];
    if (slot.ammoInMag >= cfg.magazineSize) return;
    if (p.reserveAmmo[cfg.ammoType] <= 0) return;

    p.reloading = true;
    p.reloadDuration = cfg.reloadDuration;
    p.reloadTimer = cfg.reloadDuration;
    p.healing = false;
    p.healType = null;
  }

  private finishReload(p: ServerPlayer): void {
    p.reloading = false;
    p.reloadTimer = 0;
    const slot = p.slots[p.activeSlot];
    if (!slot) return;
    const cfg = WEAPONS[slot.weaponId];
    const needed = cfg.magazineSize - slot.ammoInMag;
    const avail = p.reserveAmmo[cfg.ammoType];
    const load = Math.min(needed, avail);
    slot.ammoInMag += load;
    p.reserveAmmo[cfg.ammoType] -= load;
  }

  private startHeal(p: ServerPlayer, item: 'bandage' | 'medkit'): void {
    if (p.healing || p.hp >= p.maxHp) return;
    if (item === 'bandage' && p.bandages <= 0) return;
    if (item === 'medkit' && p.medkits <= 0) return;
    p.healing = true;
    p.healType = item;
    p.healDuration = item === 'medkit' ? MEDKIT_TIME : BANDAGE_TIME;
    p.healTimer = p.healDuration;
    p.reloading = false;
  }

  private processPickup(p: ServerPlayer, lootId: string): void {
    const item = this.loot.get(lootId);
    if (!item) return;

    const dist = Math.hypot(item.x - p.move.x, item.z - p.move.z);
    if (dist > MAX_PICKUP_DIST) return;

    let consumed = false;

    if (item.kind === 'weapon' && item.weaponId) {
      const cfg = WEAPONS[item.weaponId];
      // Put in empty slot, or replace pistol first, or replace active slot
      let targetSlot: 0 | 1 = p.activeSlot;
      if (!p.slots[0]) targetSlot = 0;
      else if (!p.slots[1]) targetSlot = 1;
      else if (p.slots[0].weaponId === 'pistol' && cfg.id !== 'pistol') targetSlot = 0;
      else if (p.slots[1].weaponId === 'pistol' && cfg.id !== 'pistol') targetSlot = 1;

      const dropped = p.slots[targetSlot];
      p.slots[targetSlot] = {
        weaponId: item.weaponId,
        ammoInMag: item.amount || cfg.magazineSize,
      };
      p.activeSlot = targetSlot;
      p.reloading = false;
      p.reserveAmmo[cfg.ammoType] = Math.min(
        MAX_RESERVE_AMMO[cfg.ammoType],
        p.reserveAmmo[cfg.ammoType] + Math.round(cfg.startingReserve * 0.5)
      );
      consumed = true;

      // Drop swapped non-pistol weapon on the ground
      if (dropped && dropped.weaponId !== 'pistol') {
        const dropCfg = WEAPONS[dropped.weaponId];
        const newLoot = this.addLootItem({
          kind: 'weapon',
          x: p.move.x + 0.8,
          y: getTerrainHeight(p.move.x + 0.8, p.move.z),
          z: p.move.z,
          rarity: dropCfg.rarity,
          weaponId: dropped.weaponId,
          ammoType: dropCfg.ammoType,
          amount: dropped.ammoInMag,
          label: dropCfg.name,
        });
        this.broadcast({ type: 'loot_added', items: [newLoot] });
      }
    } else if (item.kind === 'ammo' && item.ammoType) {
      const maxCap = MAX_RESERVE_AMMO[item.ammoType];
      if (p.reserveAmmo[item.ammoType] < maxCap) {
        p.reserveAmmo[item.ammoType] = Math.min(maxCap, p.reserveAmmo[item.ammoType] + item.amount);
        consumed = true;
      }
    } else if (item.kind === 'armor') {
      if (p.armor < item.amount) {
        p.armor = Math.min(p.maxArmor, item.amount);
        consumed = true;
      }
    } else if (item.kind === 'helmet') {
      if (p.helmet < item.amount) {
        p.helmet = Math.min(p.maxHelmet, item.amount);
        consumed = true;
      }
    } else if (item.kind === 'medkit') {
      if (p.medkits < 3) {
        p.medkits += item.amount;
        consumed = true;
      }
    } else if (item.kind === 'bandage') {
      if (p.bandages < 8) {
        p.bandages = Math.min(8, p.bandages + item.amount);
        consumed = true;
      }
    }

    if (consumed) {
      this.loot.delete(lootId);
      this.broadcast({ type: 'loot_removed', lootId, byPlayerId: p.id });
    }
  }

  private processShot(
    shooter: ServerPlayer,
    originX: number,
    originY: number,
    originZ: number,
    dirX: number,
    dirY: number,
    dirZ: number,
    aiming: boolean
  ): void {
    const slot = shooter.slots[shooter.activeSlot];
    if (!slot || shooter.reloading) return;
    const cfg = WEAPONS[slot.weaponId];

    // Server-authoritative fire rate enforcement
    const now = Date.now();
    const minIntervalMs = (1000 / cfg.fireRate) * 0.88;
    if (now - shooter.lastShotAt < minIntervalMs) return;

    if (slot.ammoInMag <= 0) {
      this.startReload(shooter);
      return;
    }

    shooter.lastShotAt = now;
    slot.ammoInMag -= 1;
    shooter.healing = false;
    shooter.healType = null;

    // Validate shot origin against shooter's authoritative server position (prevent shooting from across map)
    const eyeY = shooter.move.y + (shooter.move.crouching ? 1.05 : 1.52);
    const originDelta = Math.hypot(originX - shooter.move.x, originY - eyeY, originZ - shooter.move.z);
    const ox = originDelta < 2.5 ? originX : shooter.move.x;
    const oy = originDelta < 2.5 ? originY : eyeY;
    const oz = originDelta < 2.5 ? originZ : shooter.move.z;

    const dirLen = Math.hypot(dirX, dirY, dirZ);
    if (!Number.isFinite(dirLen) || dirLen < 0.001) return;
    const baseDx = dirX / dirLen;
    const baseDy = dirY / dirLen;
    const baseDz = dirZ / dirLen;

    const targets: TargetCapsule[] = [];
    for (const t of this.players.values()) {
      if (t.alive && t.id !== shooter.id) {
        targets.push({
          id: t.id,
          x: t.move.x,
          y: t.move.y,
          z: t.move.z,
          crouching: t.move.crouching,
          alive: t.alive,
        });
      }
    }

    const spread = aiming ? cfg.adsSpread : cfg.hipSpread;
    const damageByTarget = new Map<string, { dmg: number; headshot: boolean }>();

    for (let pellet = 0; pellet < cfg.pellets; pellet++) {
      // Spread perturbation
      const sX = (Math.random() - 0.5) * 2 * spread;
      const sY = (Math.random() - 0.5) * 2 * spread;
      const sZ = (Math.random() - 0.5) * 2 * spread;
      let dx = baseDx + sX;
      let dy = baseDy + sY;
      let dz = baseDz + sZ;
      const dLen = Math.hypot(dx, dy, dz) || 1;
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;

      const hit = castWeaponRay(
        { ox, oy, oz, dx, dy, dz },
        cfg.maxRange,
        shooter.id,
        targets,
        this.layout.colliders
      );

      // Emit tracer visual (for shotgun emit 3 of 7 pellets to save bandwidth)
      if (cfg.pellets === 1 || pellet % 2 === 0) {
        this.pendingShotFx.push({
          shooterId: shooter.id,
          weaponId: cfg.id,
          originX: ox,
          originY: oy,
          originZ: oz,
          endX: hit.endX,
          endY: hit.endY,
          endZ: hit.endZ,
          hitPlayerId: hit.hitPlayerId,
          headshot: hit.headshot,
        });
      }

      if (hit.hitPlayerId) {
        const victim = this.players.get(hit.hitPlayerId);
        if (victim && victim.alive) {
          const calc = computeDamageWithProtection({
            weapon: cfg,
            distance: hit.distance,
            headshot: hit.headshot,
            armor: victim.armor,
            helmet: victim.helmet,
          });
          victim.armor = Math.max(0, victim.armor - calc.armorLoss);
          victim.helmet = Math.max(0, victim.helmet - calc.helmetLoss);

          const prev = damageByTarget.get(victim.id) ?? { dmg: 0, headshot: false };
          prev.dmg += calc.hpDamage;
          prev.headshot = prev.headshot || hit.headshot;
          damageByTarget.set(victim.id, prev);
        }
      }
    }

    // Apply aggregated hit damage (important for shotgun multi-pellet hits)
    for (const [victimId, info] of damageByTarget.entries()) {
      const victim = this.players.get(victimId);
      if (!victim || !victim.alive) continue;
      const killed = this.applyDamage(
        victim,
        info.dmg,
        shooter,
        cfg.shortName,
        info.headshot,
        shooter.move.x,
        shooter.move.z,
        false,
        now
      );
      if (!shooter.isBot) {
        this.sendToPlayer(shooter, {
          type: 'hit_confirm',
          targetId: victim.id,
          damage: info.dmg,
          headshot: info.headshot,
          killed,
        });
      }
    }

    // Auto-start reload when magazine hits 0
    if (slot.ammoInMag === 0) {
      this.startReload(shooter);
    }
  }

  private applyDamage(
    victim: ServerPlayer,
    amount: number,
    attacker: ServerPlayer | null,
    weaponLabel: string,
    headshot: boolean,
    sourceX: number,
    sourceZ: number,
    fromZone: boolean,
    now: number
  ): boolean {
    if (!victim.alive) return false;
    victim.hp = Math.max(0, victim.hp - amount);

    if (attacker) {
      attacker.damageDealt += amount;
      victim.lastAttackedBy = attacker.id;
      victim.lastAttackedAt = now;
    }

    if (!victim.isBot) {
      this.sendToPlayer(victim, {
        type: 'damage_taken',
        amount,
        sourceX,
        sourceZ,
        fromZone,
      });
    }

    if (victim.hp <= 0) {
      victim.alive = false;
      victim.diedAt = now;
      this.deathCounter++;
      victim.deathOrder = this.deathCounter;

      if (attacker && attacker.id !== victim.id) {
        attacker.kills += 1;
      }

      const killEntry: KillFeedEntry = {
        id: `kf_${now}_${Math.random().toString(36).slice(2, 6)}`,
        killerName: attacker ? attacker.name : 'Safe Zone',
        killerIsBot: attacker ? attacker.isBot : false,
        victimName: victim.name,
        victimIsBot: victim.isBot,
        weaponName: weaponLabel,
        headshot,
        timestamp: now,
      };
      this.broadcast({ type: 'kill_feed', entry: killEntry });

      this.dropPlayerLoot(victim);

      // Send immediate match result summary to eliminated human player
      if (!victim.isBot && !victim.resultSent) {
        const aliveNow = this.getAliveCount();
        this.sendResultToPlayer(victim, aliveNow + 1, false, attacker?.name ?? 'Safe Zone', attacker?.isBot ?? false);
      }
      return true;
    }

    return false;
  }

  private dropPlayerLoot(victim: ServerPlayer): void {
    const dropped: LootItem[] = [];
    const baseY = getTerrainHeight(victim.move.x, victim.move.z);

    // Drop primary non-pistol weapon
    const bestSlot =
      victim.slots[0]?.weaponId !== 'pistol'
        ? victim.slots[0]
        : victim.slots[1]?.weaponId !== 'pistol'
        ? victim.slots[1]
        : null;

    if (bestSlot) {
      const cfg = WEAPONS[bestSlot.weaponId];
      dropped.push(
        this.addLootItem({
          kind: 'weapon',
          x: victim.move.x,
          y: baseY,
          z: victim.move.z,
          rarity: cfg.rarity,
          weaponId: bestSlot.weaponId,
          ammoType: cfg.ammoType,
          amount: cfg.magazineSize,
          label: cfg.name,
        })
      );
    }

    // Always drop a medkit or bandage crate on death for rewarding combat
    dropped.push(
      this.addLootItem({
        kind: 'medkit',
        x: victim.move.x + 1.0,
        y: getTerrainHeight(victim.move.x + 1.0, victim.move.z + 0.4),
        z: victim.move.z + 0.4,
        rarity: 'rare',
        amount: 1,
        label: 'Field Medkit',
      })
    );

    if (dropped.length > 0) {
      this.broadcast({ type: 'loot_added', items: dropped });
    }
  }

  private getAliveCount(): number {
    let n = 0;
    for (const p of this.players.values()) {
      if (p.alive) n++;
    }
    return n;
  }

  private checkWinner(): void {
    if (this.phase !== 'playing') return;

    const alivePlayers: ServerPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.alive) alivePlayers.push(p);
    }

    if (alivePlayers.length <= 1) {
      this.phase = 'finished';
      this.finishedAt = Date.now();
      const winner = alivePlayers[0] ?? null;

      for (const p of this.players.values()) {
        if (!p.isBot && !p.resultSent) {
          const isWinner = winner?.id === p.id;
          const placement = isWinner ? 1 : Math.max(2, this.players.size - p.deathOrder + 1);
          this.sendResultToPlayer(
            p,
            placement,
            isWinner,
            winner?.name ?? 'No Survivor',
            winner?.isBot ?? false
          );
        }
      }
    }
  }

  private sendResultToPlayer(
    player: ServerPlayer,
    placement: number,
    isVictory: boolean,
    winnerName: string,
    winnerIsBot: boolean
  ): void {
    player.resultSent = true;
    const endTime = player.diedAt ?? Date.now();
    const survivalTimeSec = Math.max(1, Math.round((endTime - (this.matchStartTime || player.joinedAt)) / 1000));
    const totalPlayers = Math.max(2, this.players.size);
    const rewards = computeMatchRewards({
      placement,
      totalPlayers,
      kills: player.kills,
      damageDealt: player.damageDealt,
      survivalTimeSec,
      isTraining: this.mode === 'training',
    });

    const result: MatchResultSummary = {
      placement,
      totalPlayers,
      kills: player.kills,
      damageDealt: Math.round(player.damageDealt),
      survivalTimeSec,
      winnerName,
      winnerIsBot,
      isVictory,
      xpEarned: rewards.xp,
      coinsEarned: rewards.coins,
      mode: this.mode,
    };

    this.sendToPlayer(player, { type: 'match_result', result });
  }

  private buildPlayerSnapshots(): PlayerSnapshot[] {
    const out: PlayerSnapshot[] = [];
    for (const p of this.players.values()) {
      out.push({
        id: p.id,
        name: p.name,
        isBot: p.isBot,
        skinId: p.skinId,
        weaponSkinId: p.weaponSkinId,
        trailId: p.trailId,
        x: Math.round(p.move.x * 100) / 100,
        y: Math.round(p.move.y * 100) / 100,
        z: Math.round(p.move.z * 100) / 100,
        vx: Math.round(p.move.vx * 100) / 100,
        vy: Math.round(p.move.vy * 100) / 100,
        vz: Math.round(p.move.vz * 100) / 100,
        yaw: Math.round(p.yaw * 1000) / 1000,
        pitch: Math.round(p.pitch * 1000) / 1000,
        hp: Math.round(p.hp),
        maxHp: p.maxHp,
        armor: Math.round(p.armor),
        maxArmor: p.maxArmor,
        helmet: Math.round(p.helmet),
        maxHelmet: p.maxHelmet,
        alive: p.alive,
        crouching: p.move.crouching,
        sprinting: p.move.sprinting,
        aiming: p.aiming,
        airborne: !p.move.grounded,
        parachuting: p.move.parachuting,
        reloading: p.reloading,
        reloadProgress:
          p.reloading && p.reloadDuration > 0
            ? Math.max(0, Math.min(1, 1 - p.reloadTimer / p.reloadDuration))
            : 0,
        healing: p.healing,
        healProgress:
          p.healing && p.healDuration > 0
            ? Math.max(0, Math.min(1, 1 - p.healTimer / p.healDuration))
            : 0,
        healType: p.healType,
        activeSlot: p.activeSlot,
        slots: p.slots,
        reserveAmmo: p.reserveAmmo,
        bandages: p.bandages,
        medkits: p.medkits,
        kills: p.kills,
        damageDealt: Math.round(p.damageDealt),
        lastSeq: p.lastSeq,
      });
    }
    return out;
  }

  private broadcastSnapshot(): void {
    const payload: ServerMessage = {
      type: 'snapshot',
      serverTime: Date.now(),
      phase: this.phase,
      countdown: Math.max(0, Math.round(this.countdown * 10) / 10),
      matchElapsed: Math.round(this.matchElapsed),
      aliveCount: this.getAliveCount(),
      humanCount: this.getHumanCount(),
      totalPlayers: this.players.size,
      zone: this.zone.state,
      players: this.buildPlayerSnapshots(),
    };
    this.broadcast(payload);
  }

  private sendToPlayer(p: ServerPlayer, msg: ServerMessage): void {
    if (p.ws && p.ws.readyState === 1) {
      try {
        p.ws.send(JSON.stringify(msg));
      } catch {
        // Ignore transient write errors on closing sockets
      }
    }
  }

  private broadcast(msg: ServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (!p.isBot && p.ws && p.ws.readyState === 1) {
        try {
          p.ws.send(raw);
        } catch {
          // Ignore closing socket errors
        }
      }
    }
  }

  public cleanup(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.onEmptyCallback(this.roomId);
  }
}
