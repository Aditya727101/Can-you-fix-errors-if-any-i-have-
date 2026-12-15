# CrazyGames Publishing Checklist — Dropzone: Last Survivor

Use this checklist before submitting to the CrazyGames Developer Portal (`developer.crazygames.com`):

## SDK v3 Integration (`src/services/crazyGames.ts`)
- [x] Official CrazyGames HTML5 SDK v3 APIs used (`window.CrazyGames.SDK`).
- [x] `sdk.init()` awaited cleanly with safe fallback outside CrazyGames.
- [x] `game.loadingStart()` and `game.loadingStop()` fired around asset/scene boot.
- [x] `game.gameplayStart()` and `game.gameplayStop()` called on match start, pause, and match end.
- [x] `game.happytime()` triggered on Battle Royale Victory.
- [x] `game.inviteLink` & `game.showInviteButton` / `hideInviteButton` wired for Friend Rooms.
- [x] `game.addSettingsChangeListener` respects CrazyGames platform mute button.
- [x] `user.getUser()` and `data.getItem` / `data.setItem` integrated with localStorage fallback.

## Monetization & Ads Compliance
- [x] Exclusively uses CrazyGames `ad.requestAd('midgame' | 'rewarded')`.
- [x] Zero third-party ad networks (no AdSense, no external banners/pop-ups).
- [x] Ads never display during active combat, parachute deployment, or final circle.
- [x] Midgame ad triggered only on post-match replay transition; Rewarded ad is strictly optional post-match 2x XP/Coins and hidden when ads are unavailable or AdBlock is active.
- [x] Audio mutes during ads and restores afterward; failed/unfilled ads never freeze the game.
- [x] Fully playable when monetization is disabled during Basic Launch.

## Gameplay, Viewport & QA Requirements
- [x] Tested at 907 × 510 (CrazyGames embedded viewport), 1440 × 900, and 390 × 844 mobile portrait.
- [x] Zero external asset 404s (all 3D geometry, procedural CanvasTextures, and Web Audio SFX are bundled/procedural).
- [x] Bots are transparently labeled `[BOT]` and never misrepresented as human players.
- [x] Training Mode clearly distinguished from Online Solo Battle Royale.
- [x] Cosmetic-only progression (zero pay-to-win items, zero third-party login gates).
- [ ] Configure live `VITE_WS_URL` pointing to your deployed TLS (`wss://`) multiplayer backend before final zip export.
