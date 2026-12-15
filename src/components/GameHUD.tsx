import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX, Map as MapIcon, Pause, Copy, Check } from 'lucide-react';
import { RARITY_COLORS, WEAPONS, WeaponId } from '../../shared/config/weapons';
import { HudSnapshot } from '../game/GameEngine';
import { MinimapCanvas } from './MinimapCanvas';

interface GameHUDProps {
  hud: HudSnapshot;
  muted: boolean;
  showFullMap: boolean;
  onToggleMute: () => void;
  onToggleMap: () => void;
  onTogglePause: () => void;
  onSwitchSlot: (slot: 0 | 1) => void;
  onUseHeal: (item: 'bandage' | 'medkit') => void;
  onPickup: () => void;
  onFastDrop: () => void;
  onCopyInvite: () => void;
}

function WeaponSilhouette({ weaponId }: { weaponId: WeaponId }) {
  if (weaponId === 'sniper') {
    return (
      <svg viewBox="0 0 64 20" className="w-12 h-4 fill-current" aria-hidden="true">
        <path d="M2 10h12l3-2h16v-3h10v3h19v2H44l-2 2h-6l-1 5h-4l1-5H19l-4 3H2v-5z" />
      </svg>
    );
  }
  if (weaponId === 'shotgun') {
    return (
      <svg viewBox="0 0 64 20" className="w-12 h-4 fill-current" aria-hidden="true">
        <path d="M3 11l11-2h42v3H42v2H27l-2-2h-7l-6 4H3v-5z" />
      </svg>
    );
  }
  if (weaponId === 'smg') {
    return (
      <svg viewBox="0 0 64 20" className="w-11 h-4 fill-current" aria-hidden="true">
        <path d="M10 8h34v4h-8l-2 6h-4l2-6h-6l-2 5h-4l1-5H10V8z" />
      </svg>
    );
  }
  if (weaponId === 'pistol') {
    return (
      <svg viewBox="0 0 64 20" className="w-9 h-4 fill-current" aria-hidden="true">
        <path d="M18 6h26v5H28l-3 7h-6l2-7h-3V6z" />
      </svg>
    );
  }
  // Assault rifle / DMR
  return (
    <svg viewBox="0 0 64 20" className="w-12 h-4 fill-current" aria-hidden="true">
      <path d="M3 9h14l3-2h18l2 2h19v3H40l-2 2h-4l2 5h-4l-2-5h-8l-2 4h-4l1-4h-3l-5 3H3V9z" />
    </svg>
  );
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function getCompassLabel(yaw: number): string {
  // yaw=0 faces North (-Z), increasing yaw turns left (West)
  let deg = ((-yaw * 180) / Math.PI) % 360;
  if (deg < 0) deg += 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  muted,
  showFullMap,
  onToggleMute,
  onToggleMap,
  onTogglePause,
  onSwitchSlot,
  onUseHeal,
  onPickup,
  onFastDrop,
  onCopyInvite,
}) => {
  const [ghostHp, setGhostHp] = useState(100);
  const [hitVisible, setHitVisible] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const player = hud.localPlayer;
  const hp = player?.hp ?? 100;
  const maxHp = player?.maxHp ?? 100;
  const armor = player?.armor ?? 0;
  const helmet = player?.helmet ?? 0;

  // Trailing damage ghost bar
  useEffect(() => {
    const t = window.setTimeout(() => setGhostHp(hp), 260);
    return () => window.clearTimeout(t);
  }, [hp]);

  // Brief hitmarker flash
  useEffect(() => {
    if (!hud.hitMarker) return;
    setHitVisible(true);
    const t = window.setTimeout(() => setHitVisible(false), 180);
    return () => window.clearTimeout(t);
  }, [hud.hitMarker]);

  const activeSlot = player?.slots[player.activeSlot] ?? null;
  const activeWeapon = activeSlot ? WEAPONS[activeSlot.weaponId] : null;
  const activeReserve = activeWeapon && player ? player.reserveAmmo[activeWeapon.ammoType] : 0;

  const crosshairGap = Math.max(5, Math.min(28, Math.round(hud.crosshairSpread * 380)));

  const handleCopy = () => {
    onCopyInvite();
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  return (
    <div className="fixed inset-0 pointer-events-none z-20 overflow-hidden">
      {/* Peripheral Damage & Out-of-Zone Vignette */}
      {(hud.damageFlash > 0.02 || !hud.inSafeZone || hp < 28) && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: !hud.inSafeZone
              ? 'inset 0 0 95px rgba(14, 165, 233, 0.55)'
              : `inset 0 0 110px rgba(220, 38, 38, ${Math.min(0.75, hud.damageFlash * 0.75 + (hp < 28 ? 0.35 : 0))})`,
          }}
        />
      )}

      {/* Sniper Scope Overlay when aiming Kestrel .308 */}
      {hud.isScoped && (
        <div className="fixed inset-0 pointer-events-none flex items-center justify-center">
          <div
            className="w-full h-full"
            style={{
              background:
                'radial-gradient(circle at center, transparent 27%, rgba(6, 10, 15, 0.96) 28.5%)',
            }}
          />
          <div className="fixed left-0 right-0 top-1/2 h-px bg-slate-900/80" />
          <div className="fixed top-0 bottom-0 left-1/2 w-px bg-slate-900/80" />
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-red-500" />
        </div>
      )}

      {/* Center Dynamic Crosshair & Hit Marker */}
      {!hud.isScoped && player?.alive && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          {/* Center dot */}
          <div className="w-1 h-1 rounded-full bg-amber-300 shadow-[0_0_2px_rgba(0,0,0,0.95)]" />
          {/* Four dynamic ticks */}
          <div
            className="absolute left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-white shadow-[0_0_2px_#000]"
            style={{ bottom: `${crosshairGap}px` }}
          />
          <div
            className="absolute left-1/2 -translate-x-1/2 w-0.5 h-2.5 bg-white shadow-[0_0_2px_#000]"
            style={{ top: `${crosshairGap}px` }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-0.5 w-2.5 bg-white shadow-[0_0_2px_#000]"
            style={{ right: `${crosshairGap}px` }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-0.5 w-2.5 bg-white shadow-[0_0_2px_#000]"
            style={{ left: `${crosshairGap}px` }}
          />

          {/* Hit Marker X */}
          {hitVisible && hud.hitMarker && (
            <svg
              viewBox="0 0 32 32"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8"
              aria-hidden="true"
            >
              <g
                stroke={
                  hud.hitMarker.type === 'kill'
                    ? '#ef4444'
                    : hud.hitMarker.type === 'head'
                    ? '#fbbf24'
                    : '#ffffff'
                }
                strokeWidth={hud.hitMarker.type === 'body' ? '2.4' : '3'}
                strokeLinecap="round"
              >
                <line x1="6" y1="6" x2="12" y2="12" />
                <line x1="26" y1="6" x2="20" y2="12" />
                <line x1="6" y1="26" x2="12" y2="20" />
                <line x1="26" y1="26" x2="20" y2="20" />
              </g>
            </svg>
          )}
        </div>
      )}

      {/* TOP-LEFT: Minimap + POI & Room Code */}
      <div className="fixed top-3 left-3 flex flex-col gap-1.5">
        <div className="relative bg-[#0e151d]/90 p-1.5 rounded-lg border border-slate-700/70 shadow-lg">
          <MinimapCanvas
            size={146}
            playerX={player?.x ?? 0}
            playerZ={player?.z ?? 0}
            playerYaw={player?.yaw ?? 0}
            zone={hud.zone}
            gunfire={hud.recentGunfire}
          />
          <div className="mt-1 flex items-center justify-between px-0.5 text-[11px] font-medium text-slate-300">
            <span className="truncate max-w-[100px]">{hud.activePoiName}</span>
            <span className="font-mono-num text-slate-400">[M]</span>
          </div>
        </div>

        {/* Friend Room / Lobby Code Strip */}
        {hud.roomCode && (
          <div className="pointer-events-auto flex items-center justify-between gap-2 bg-[#0e151d]/90 px-2.5 py-1.5 rounded-md border border-slate-700/70 text-xs">
            <div className="flex items-center gap-1.5 text-slate-300">
              <span className="text-slate-400">
                {hud.mode === 'training' ? 'Training' : 'Room'}
              </span>
              <span className="font-mono-num font-bold text-amber-400">{hud.roomCode}</span>
            </div>
            {hud.mode !== 'training' && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  handleCopy();
                }}
                aria-label="Copy room invite link"
                className="flex items-center gap-1 text-slate-200 hover:text-amber-300 transition-colors cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Invite'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* TOP-CENTER: Compass, Safe Zone & Match Counters */}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-5 bg-[#0e151d]/90 px-4 py-1.5 rounded-lg border border-slate-700/70 shadow-lg">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] text-slate-400 font-medium">ALIVE</span>
            <span
              data-testid="hud-alive"
              className="font-display font-bold text-xl text-white font-mono-num"
            >
              {hud.aliveCount || hud.totalPlayers || 1}
            </span>
          </div>

          <div className="h-5 w-px bg-slate-700" />

          <div className="flex items-center gap-2">
            <span className="font-display font-bold text-base text-amber-400 w-7 text-center">
              {getCompassLabel(player?.yaw ?? 0)}
            </span>
            <span className="text-xs text-slate-300 font-mono-num">
              {hud.phase === 'lobby'
                ? `Drop in ${Math.ceil(hud.countdown)}s`
                : hud.zone
                ? `${hud.zone.isShrinking ? 'Storm Closing' : hud.zone.phaseLabel} · ${formatClock(hud.zone.timeRemaining)}`
                : formatClock(hud.matchElapsed)}
            </span>
          </div>

          <div className="h-5 w-px bg-slate-700" />

          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] text-slate-400 font-medium">KILLS</span>
            <span
              data-testid="hud-kills"
              className="font-display font-bold text-xl text-amber-400 font-mono-num"
            >
              {player?.kills ?? 0}
            </span>
          </div>
        </div>

        {/* Contextual Banner (Lobby countdown / Parachute / Out of Zone / Connection) */}
        {hud.connectionError && (
          <div className="bg-red-950/95 border border-red-500/70 px-3 py-1 rounded text-xs font-medium text-red-200">
            {hud.connectionError}
          </div>
        )}
        {!hud.inSafeZone && hud.phase === 'playing' && (
          <div className="bg-sky-950/95 border border-sky-400/80 px-3 py-1 rounded text-xs font-semibold text-sky-200">
            Outside Safe Zone — Move inside the blue boundary
          </div>
        )}
        {hud.phase === 'lobby' && (
          <div className="bg-[#0e151d]/90 border border-amber-500/50 px-3.5 py-1 rounded text-xs text-amber-200 font-medium">
            {hud.mode === 'training'
              ? 'Training Match (Bots) · Deploying shortly'
              : `Pre-Match Staging · ${hud.humanCount} Online · Launching in ${Math.ceil(hud.countdown)}s`}
          </div>
        )}
        {player?.parachuting && (
          <div className="pointer-events-auto flex items-center gap-3 bg-[#0e151d]/92 border border-amber-400/70 px-3.5 py-1.5 rounded text-xs text-slate-100">
            <span>Airdrop Active — Steer with WASD</span>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onFastDrop();
              }}
              className="px-2.5 py-0.5 rounded bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400 cursor-pointer"
            >
              Fast Land [Space]
            </button>
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Utility Controls & Kill Feed */}
      <div className="fixed top-3 right-3 flex flex-col items-end gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="w-9 h-9 flex items-center justify-center rounded-md bg-[#0e151d]/90 border border-slate-700/70 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMap();
            }}
            aria-label="Toggle Tactical Map"
            className="w-9 h-9 flex items-center justify-center rounded-md bg-[#0e151d]/90 border border-slate-700/70 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <MapIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onTogglePause();
            }}
            aria-label="Pause Game"
            className="w-9 h-9 flex items-center justify-center rounded-md bg-[#0e151d]/90 border border-slate-700/70 text-slate-200 hover:border-amber-400 hover:text-amber-300 transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>

        {/* Kill Feed */}
        <div className="flex flex-col items-end gap-1 max-w-[270px]">
          {hud.killFeed.map((kf) => (
            <div
              key={kf.id}
              className="bg-[#0e151d]/85 border border-slate-700/60 px-2.5 py-1 rounded text-[11px] flex items-center gap-1.5 text-slate-200 whitespace-nowrap"
            >
              <span className={kf.killerIsBot ? 'text-slate-400' : 'text-amber-300 font-semibold'}>
                {kf.killerName}
              </span>
              <span className="text-slate-500">[{kf.weaponName}{kf.headshot ? ' HS' : ''}]</span>
              <span className={kf.victimIsBot ? 'text-slate-400' : 'text-red-300 font-semibold'}>
                {kf.victimName}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* INTERACTION PROMPT + RELOAD / HEAL PROGRESS */}
      <div className="fixed bottom-36 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        {player?.reloading && (
          <div className="bg-[#0e151d]/92 border border-amber-400/70 px-4 py-1.5 rounded-md flex items-center gap-3">
            <span className="text-xs font-semibold text-amber-300">RELOADING</span>
            <div className="w-28 h-1.5 bg-slate-800 rounded overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${Math.round(player.reloadProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {player?.healing && (
          <div className="bg-[#0e151d]/92 border border-emerald-400/70 px-4 py-1.5 rounded-md flex items-center gap-3">
            <span className="text-xs font-semibold text-emerald-300">
              {player.healType === 'medkit' ? 'APPLYING MEDKIT' : 'BANDAGING'}
            </span>
            <div className="w-28 h-1.5 bg-slate-800 rounded overflow-hidden">
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${Math.round(player.healProgress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {hud.nearestLoot && player?.alive && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPickup();
            }}
            className="pointer-events-auto flex items-center gap-2.5 bg-[#0e151d]/95 border border-slate-500/80 hover:border-amber-400 px-3.5 py-2 rounded-md shadow-lg cursor-pointer"
          >
            <span className="font-mono-num font-bold text-xs px-1.5 py-0.5 rounded bg-amber-500 text-slate-950">
              E
            </span>
            <span className="text-xs font-semibold text-white">{hud.nearestLoot.label}</span>
            <span
              className="text-[11px] font-medium capitalize"
              style={{ color: RARITY_COLORS[hud.nearestLoot.rarity] }}
            >
              · {hud.nearestLoot.rarity}
            </span>
          </button>
        )}
      </div>

      {/* BOTTOM-CENTER: Vitals (HP, Armor, Helmet) & Consumables */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 flex items-end gap-2.5">
        <div className="bg-[#0e151d]/92 border border-slate-700/80 rounded-lg px-3.5 py-2.5 w-[276px] shadow-xl">
          {/* Armor & Helmet top micro-row */}
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <div className="flex items-center gap-2">
              <span className="text-sky-300 font-semibold">ARMOR</span>
              <span data-testid="hud-armor" className="font-mono-num text-slate-200 font-bold">
                {armor}
              </span>
              <span className="text-slate-600">/</span>
              <span className="text-amber-300 font-semibold">HELM</span>
              <span className="font-mono-num text-slate-200 font-bold">{helmet}</span>
            </div>
            <span data-testid="hud-hp" className="font-mono-num font-bold text-sm text-white">
              {hp} <span className="text-slate-500 text-xs">/ {maxHp}</span>
            </span>
          </div>

          {/* Armor thin bar */}
          <div className="h-1.5 w-full bg-slate-800 rounded-sm overflow-hidden mb-1.5">
            <div
              className="h-full bg-sky-400 transition-transform duration-150 origin-left"
              style={{ width: `${Math.min(100, armor)}%` }}
            />
          </div>

          {/* Health bar with trailing damage ghost */}
          <div className="relative h-3.5 w-full bg-slate-900 rounded-sm overflow-hidden border border-slate-700/70">
            <div
              className="absolute inset-y-0 left-0 bg-amber-400/70 transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, (ghostHp / maxHp) * 100))}%` }}
            />
            <div
              className={`absolute inset-y-0 left-0 ${hp < 30 ? 'bg-red-500' : 'bg-emerald-500'}`}
              style={{ width: `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%` }}
            />
          </div>

          {/* Consumables quick-use */}
          <div className="pointer-events-auto mt-2 flex items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onUseHeal('bandage');
              }}
              disabled={!player || player.bandages <= 0 || hp >= maxHp}
              className="flex-1 flex items-center justify-between px-2 py-1 rounded bg-slate-800/90 hover:bg-slate-700 disabled:opacity-45 text-slate-200 cursor-pointer disabled:cursor-default"
            >
              <span>[4] Bandage</span>
              <span className="font-mono-num font-bold text-emerald-300">{player?.bandages ?? 0}</span>
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onUseHeal('medkit');
              }}
              disabled={!player || player.medkits <= 0 || hp >= maxHp}
              className="flex-1 flex items-center justify-between px-2 py-1 rounded bg-slate-800/90 hover:bg-slate-700 disabled:opacity-45 text-slate-200 cursor-pointer disabled:cursor-default"
            >
              <span>[5] Medkit</span>
              <span className="font-mono-num font-bold text-emerald-300">{player?.medkits ?? 0}</span>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT: 2-Slot Weapon Rack & Live Ammo */}
      <div className="fixed bottom-3 right-3 flex flex-col items-end gap-1.5">
        {/* Active Ammo Big Readout */}
        {activeSlot && activeWeapon && (
          <div className="bg-[#0e151d]/92 border border-slate-700/80 rounded-lg px-4 py-2 text-right shadow-xl min-w-[180px]">
            <div className="text-[11px] text-slate-400 font-medium">
              {activeWeapon.name} · {activeWeapon.roleHint}
            </div>
            <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
              <span
                data-testid="hud-ammo"
                className={`font-display font-bold text-3xl font-mono-num leading-none ${
                  activeSlot.ammoInMag === 0 ? 'text-red-400' : 'text-white'
                }`}
              >
                {activeSlot.ammoInMag}
              </span>
              <span className="font-mono-num text-sm text-slate-400">/ {activeReserve}</span>
            </div>
          </div>
        )}

        {/* Two Weapon Slots */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          {([0, 1] as const).map((slotIdx) => {
            const slot = player?.slots[slotIdx] ?? null;
            const cfg = slot ? WEAPONS[slot.weaponId] : null;
            const selected = player?.activeSlot === slotIdx;
            return (
              <button
                key={slotIdx}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSwitchSlot(slotIdx);
                }}
                disabled={!slot}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer disabled:cursor-default ${
                  selected
                    ? 'bg-amber-500/20 border-amber-400 text-white'
                    : 'bg-[#0e151d]/88 border-slate-700/70 text-slate-300 hover:border-slate-500'
                }`}
              >
                <span className="font-mono-num text-[11px] font-bold text-amber-400">
                  {slotIdx + 1}
                </span>
                {cfg ? (
                  <>
                    <WeaponSilhouette weaponId={cfg.id} />
                    <span className="text-xs font-semibold whitespace-nowrap">{cfg.shortName}</span>
                  </>
                ) : (
                  <span className="text-xs text-slate-500 whitespace-nowrap">Empty Slot</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* FULL TACTICAL MAP OVERLAY [M] */}
      {showFullMap && (
        <div className="fixed inset-0 pointer-events-auto bg-[#080d14]/88 flex items-center justify-center p-4 z-40">
          <div className="bg-[#0e151d] border border-slate-700 rounded-xl p-5 max-w-[540px] w-full flex flex-col items-center gap-3 shadow-2xl">
            <div className="w-full flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-xl text-white">Island Tactical Map</h2>
                <p className="text-xs text-slate-400">
                  Blue ring: current storm boundary · White dashed: next safe zone
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMap}
                className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
              >
                Close [M]
              </button>
            </div>
            <MinimapCanvas
              size={440}
              fullMap
              playerX={player?.x ?? 0}
              playerZ={player?.z ?? 0}
              playerYaw={player?.yaw ?? 0}
              zone={hud.zone}
              gunfire={hud.recentGunfire}
            />
          </div>
        </div>
      )}
    </div>
  );
};
