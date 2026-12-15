# DROPZONE: LAST SURVIVOR

**Dropzone: Last Survivor** is a lightweight, fast-paced 3D browser multiplayer battle royale third-person shooter designed for web browsers and CrazyGames.com distribution.

---

## Core Features

- **Stylized Low-Poly 900 × 900 Island** with 5 distinct POIs:
  - **Harbor Town** — Warehouses, coastal docks, shipping containers, mid-tier loot.
  - **Pinewood Village** — Accessible wooden cabins, narrow roads, instanced pine forests.
  - **Abandoned Industrial Zone** — Main factory hall, silos, gantry crane, high-tier loot.
  - **Radar Ridge** — Elevated hilltop bunker and giant rotating radar tower with long sightlines.
  - **Ancient Ruins** — Open limestone courtyards, corner columns, tactical cover.
- **6 Balanced Hitscan Weapons** (`shared/config/weapons.ts`):
  - Vanguard AR-47 (Assault Rifle)
  - Viper-9 SMG
  - Breacher-12 (Shotgun)
  - Kestrel .308 (Sniper Rifle with optic scope)
  - Falcon-14 DMR
  - Kobra-9 (Pistol)
- **Authoritative 20Hz Multiplayer Server** (`server.ts`, `server/GameRoom.ts`, `server/Matchmaker.ts`):
  - Real WebSocket multiplayer (`/ws`) for up to 20 combatants per match.
  - Server-authoritative movement validation, fire-rate checks, ammo/reload tracking, hitscan raycasts, headshot/armor/helmet mitigation, atomic loot pickup (no duplication), and shrinking 5-phase Safe Zone.
  - Client-side prediction, smooth server reconciliation, and remote player snapshot interpolation.
  - Clearly labeled `[BOT]` tactical AI (3 archetypes: Scout, Assault, Marksman) that backfills empty slots so matches launch quickly without fake humans.
  - Public Solo matchmaking, Friend Rooms (6-character room codes + invite links), and Training Mode.
- **Progression, Cosmetics & Retention**:
  - Player XP, Levels, Coins, Career Stats (Kills, Wins, Matches, Damage, Survival Record), Cosmetic-only Character Outfits, Weapon Finishes, Parachute Trails, 7-Day Daily Supply Drops, and 8 Achievements.
- **Performance & Platform Ready**:
  - `LOW` / `MEDIUM` / `HIGH` graphics presets, instanced foliage/rocks, pooled zero-GC particle/tracer rings, procedural Web Audio SFX/music (zero 404 assets), responsive mobile dual-stick touch controls, and CrazyGames HTML5 SDK v3 integration.

---

## Project Structure

```
.
├── server.ts                  # Express + WebSocket authoritative server entrypoint
├── server/
│   ├── Matchmaker.ts          # Public Solo, Friend Rooms & Training lobby manager
│   ├── GameRoom.ts            # 20Hz authoritative battle royale match simulation
│   └── BotAI.ts               # Vision/LOS-gated multi-archetype tactical bots
├── shared/
│   ├── config/
│   │   ├── mapData.ts         # Deterministic 900x900 terrain, 5 POIs & AABB colliders
│   │   ├── weapons.ts         # Central balanced stats for all 6 weapons
│   │   └── progression.ts     # XP curves, cosmetics catalog, daily rewards, achievements
│   ├── physics/movement.ts    # Shared client/server movement & sliding AABB collision
│   ├── combat/ballistics.ts   # Ray-vs-AABB/Terrain/Capsule hitscan & armor math
│   ├── zone/safeZone.ts       # 5-phase shrinking safe-zone state machine
│   └── types/protocol.ts      # Client <-> Server WebSocket protocol types
├── src/
│   ├── game/
│   │   ├── GameEngine.ts      # Three.js renderer, camera, prediction, interpolation, FX
│   │   ├── IslandBuilder.ts   # Low-poly terrain, POIs, instanced trees/rocks, storm wall
│   │   └── models.ts          # Composite 3-12 part characters, weapons, loot pickups
│   ├── networking/NetworkClient.ts
│   ├── audio/SoundEngine.ts   # Procedural Web Audio API sound & ambience synthesizer
│   ├── services/
│   │   ├── crazyGames.ts      # Official CrazyGames HTML5 SDK v3 wrapper
│   │   └── progressionStore.ts
│   ├── components/
│   │   ├── TitleScreen.tsx
│   │   ├── GameHUD.tsx
│   │   ├── MinimapCanvas.tsx
│   │   ├── MobileControls.tsx
│   │   ├── LobbyModals.tsx
│   │   └── ResultsModal.tsx
│   └── App.tsx
├── tests/gameLogic.test.ts    # Deterministic unit tests (node:test)
├── docs/
│   ├── DEPLOYMENT.md          # Standalone multiplayer server deployment guide
│   └── CRAZYGAMES_CHECKLIST.md
└── Dockerfile                 # Standalone multiplayer backend container image
```

---

## Local Setup Instructions

### Prerequisites
- Node.js 20+ (22 LTS recommended)
- npm 10+

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment (Optional)
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

### 3. Run Development Server (Frontend + Multiplayer Backend on Port 3000)
```bash
npm run dev
```
Open `http://localhost:3000` in two separate browser tabs or devices on your network to test live multiplayer synchronization.

### 4. Run Automated Unit Tests
```bash
npm test
```

### 5. Build Production Bundle
```bash
npm run build
```
Then run the full production server:
```bash
NODE_ENV=production npm start
```
