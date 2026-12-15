import React, { useState } from 'react';
import { Check, Copy, Lock, X } from 'lucide-react';
import { POINTS_OF_INTEREST } from '../../shared/config/mapData';
import {
  ACHIEVEMENTS,
  calculateLevelFromXp,
  CHARACTER_SKINS,
  DAILY_REWARDS,
  DROP_TRAILS,
  WEAPON_SKINS,
} from '../../shared/config/progression';
import { WEAPON_LIST } from '../../shared/config/weapons';
import { crazyGames } from '../services/crazyGames';
import {
  canClaimDailyReward,
  claimAchievement,
  claimDailyReward,
  GameSettings,
  getAchievementProgress,
  GraphicsQuality,
  PlayerProfile,
  saveProfile,
} from '../services/progressionStore';
import { LobbyModalType } from './TitleScreen';

interface LobbyModalsProps {
  activeModal: LobbyModalType;
  profile: PlayerProfile;
  onClose: () => void;
  onUpdateProfile: (profile: PlayerProfile) => void;
  onUpdateSettings: (settings: GameSettings) => void;
  onJoinFriendRoom: (roomCode?: string) => void;
}

export const LobbyModals: React.FC<LobbyModalsProps> = ({
  activeModal,
  profile,
  onClose,
  onUpdateProfile,
  onUpdateSettings,
  onJoinFriendRoom,
}) => {
  const [armoryTab, setArmoryTab] = useState<'character' | 'weapon' | 'trail'>('character');
  const [roomInput, setRoomInput] = useState('');
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [dailyNotice, setDailyNotice] = useState<string | null>(null);

  if (!activeModal) return null;

  const levelInfo = calculateLevelFromXp(profile.xp);

  const handleBuyOrEquipCharacter = (skinId: string, cost: number, unlockLevel: number) => {
    const owned = profile.ownedCharacterSkins.includes(skinId);
    if (owned) {
      const next = { ...profile, equippedCharacterSkin: skinId };
      saveProfile(next);
      onUpdateProfile(next);
      return;
    }
    if (levelInfo.level < unlockLevel || profile.coins < cost) return;
    const next: PlayerProfile = {
      ...profile,
      coins: profile.coins - cost,
      ownedCharacterSkins: [...profile.ownedCharacterSkins, skinId],
      equippedCharacterSkin: skinId,
    };
    saveProfile(next);
    onUpdateProfile(next);
  };

  const handleBuyOrEquipWeaponSkin = (skinId: string, cost: number, unlockLevel: number) => {
    const owned = profile.ownedWeaponSkins.includes(skinId);
    if (owned) {
      const next = { ...profile, equippedWeaponSkin: skinId };
      saveProfile(next);
      onUpdateProfile(next);
      return;
    }
    if (levelInfo.level < unlockLevel || profile.coins < cost) return;
    const next: PlayerProfile = {
      ...profile,
      coins: profile.coins - cost,
      ownedWeaponSkins: [...profile.ownedWeaponSkins, skinId],
      equippedWeaponSkin: skinId,
    };
    saveProfile(next);
    onUpdateProfile(next);
  };

  const handleBuyOrEquipTrail = (trailId: string, cost: number, unlockLevel: number) => {
    const owned = profile.ownedDropTrails.includes(trailId);
    if (owned) {
      const next = { ...profile, equippedDropTrail: trailId };
      saveProfile(next);
      onUpdateProfile(next);
      return;
    }
    if (levelInfo.level < unlockLevel || profile.coins < cost) return;
    const next: PlayerProfile = {
      ...profile,
      coins: profile.coins - cost,
      ownedDropTrails: [...profile.ownedDropTrails, trailId],
      equippedDropTrail: trailId,
    };
    saveProfile(next);
    onUpdateProfile(next);
  };

  const handleClaimDaily = () => {
    const res = claimDailyReward(profile);
    if (res.reward) {
      onUpdateProfile(res.profile);
      setDailyNotice(`Claimed Day ${res.reward.day}: +${res.reward.coins} Coins & +${res.reward.xp} XP`);
    }
  };

  const handleCreateRoom = async () => {
    try {
      const res = await fetch('/api/rooms/create', { method: 'POST' });
      const data = await res.json();
      if (data?.room?.code) {
        setCreatedCode(data.room.code);
      }
    } catch {
      onJoinFriendRoom();
    }
  };

  const handleCopyFriendLink = (code: string) => {
    const link = crazyGames.createInviteLink(code);
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#080d14]/85 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-[#0e151d] border border-slate-700 rounded-xl w-full max-w-2xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div>
            <h2 className="font-display font-bold text-xl text-white">
              {activeModal === 'armory' && 'Armory & Cosmetics'}
              {activeModal === 'rewards' && 'Daily Rewards & Achievements'}
              {activeModal === 'settings' && 'Game Settings'}
              {activeModal === 'howto' && 'How to Play'}
              {activeModal === 'friends' && 'Friend Room'}
            </h2>
            {activeModal === 'armory' && (
              <p className="text-xs text-slate-400">
                Cosmetic-only gear unlocked through gameplay · Balance:{' '}
                <span className="text-amber-400 font-mono-num font-bold">{profile.coins} Coins</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 flex items-center justify-center rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* === ARMORY === */}
          {activeModal === 'armory' && (
            <>
              <div className="flex items-center gap-1.5 bg-slate-900/90 p-1 rounded-lg w-fit">
                {(
                  [
                    ['character', 'Survivor Outfits'],
                    ['weapon', 'Weapon Finishes'],
                    ['trail', 'Parachute Trails'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setArmoryTab(key)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                      armoryTab === key
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {armoryTab === 'character' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CHARACTER_SKINS.map((skin) => {
                    const owned = profile.ownedCharacterSkins.includes(skin.id);
                    const equipped = profile.equippedCharacterSkin === skin.id;
                    const locked = levelInfo.level < skin.unlockLevel && !owned;
                    return (
                      <div
                        key={skin.id}
                        className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 ${
                          equipped
                            ? 'bg-amber-500/10 border-amber-400'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-md border border-slate-600 flex flex-col overflow-hidden shrink-0">
                            <div className="flex-1" style={{ backgroundColor: skin.primaryColor }} />
                            <div className="h-3" style={{ backgroundColor: skin.accentColor }} />
                          </div>
                          <div>
                            <div className="text-sm font-bold text-white">{skin.name}</div>
                            <div className="text-xs text-slate-400">{skin.description}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={equipped || locked || (!owned && profile.coins < skin.cost)}
                          onClick={() => handleBuyOrEquipCharacter(skin.id, skin.cost, skin.unlockLevel)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                            equipped
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : owned
                              ? 'bg-slate-700 hover:bg-slate-600 text-white'
                              : locked
                              ? 'bg-slate-800 text-slate-500'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-45'
                          }`}
                        >
                          {equipped ? (
                            'Equipped'
                          ) : owned ? (
                            'Equip'
                          ) : locked ? (
                            <span className="flex items-center gap-1">
                              <Lock className="w-3 h-3" /> Lv {skin.unlockLevel}
                            </span>
                          ) : (
                            `${skin.cost} Coins`
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {armoryTab === 'weapon' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {WEAPON_SKINS.map((skin) => {
                    const owned = profile.ownedWeaponSkins.includes(skin.id);
                    const equipped = profile.equippedWeaponSkin === skin.id;
                    const locked = levelInfo.level < skin.unlockLevel && !owned;
                    return (
                      <div
                        key={skin.id}
                        className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 ${
                          equipped
                            ? 'bg-amber-500/10 border-amber-400'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-md border border-slate-600 flex flex-col overflow-hidden shrink-0">
                            <div className="flex-1" style={{ backgroundColor: skin.bodyColor }} />
                            <div className="h-3" style={{ backgroundColor: skin.accentColor }} />
                          </div>
                          <div>
                            <div className="text-sm font-bold text-white">{skin.name}</div>
                            <div className="text-xs text-slate-400">Applies to all 6 weapon classes</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={equipped || locked || (!owned && profile.coins < skin.cost)}
                          onClick={() => handleBuyOrEquipWeaponSkin(skin.id, skin.cost, skin.unlockLevel)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                            equipped
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : owned
                              ? 'bg-slate-700 hover:bg-slate-600 text-white'
                              : locked
                              ? 'bg-slate-800 text-slate-500'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-45'
                          }`}
                        >
                          {equipped ? 'Equipped' : owned ? 'Equip' : locked ? `Lv ${skin.unlockLevel}` : `${skin.cost} Coins`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {armoryTab === 'trail' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {DROP_TRAILS.map((trail) => {
                    const owned = profile.ownedDropTrails.includes(trail.id);
                    const equipped = profile.equippedDropTrail === trail.id;
                    const locked = levelInfo.level < trail.unlockLevel && !owned;
                    return (
                      <div
                        key={trail.id}
                        className={`p-3.5 rounded-lg border flex items-center justify-between gap-3 ${
                          equipped
                            ? 'bg-amber-500/10 border-amber-400'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="w-10 h-10 rounded-full border-2 border-slate-600 shrink-0"
                            style={{ backgroundColor: trail.color }}
                          />
                          <div>
                            <div className="text-sm font-bold text-white">{trail.name}</div>
                            <div className="text-xs text-slate-400">Parachute canopy & drop color</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={equipped || locked || (!owned && profile.coins < trail.cost)}
                          onClick={() => handleBuyOrEquipTrail(trail.id, trail.cost, trail.unlockLevel)}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                            equipped
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : owned
                              ? 'bg-slate-700 hover:bg-slate-600 text-white'
                              : locked
                              ? 'bg-slate-800 text-slate-500'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-45'
                          }`}
                        >
                          {equipped ? 'Equipped' : owned ? 'Equip' : locked ? `Lv ${trail.unlockLevel}` : `${trail.cost} Coins`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* === DAILY REWARDS & ACHIEVEMENTS === */}
          {activeModal === 'rewards' && (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white">7-Day Supply Drop</h3>
                    <p className="text-xs text-slate-400">
                      Current Streak: Day {profile.dailyStreak % 7 || (profile.dailyStreak > 0 ? 7 : 0)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canClaimDailyReward(profile)}
                    onClick={handleClaimDaily}
                    className="px-4 py-2 rounded-md bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 text-xs font-bold cursor-pointer disabled:cursor-default"
                  >
                    {canClaimDailyReward(profile) ? 'Claim Today’s Drop' : 'Claimed Today'}
                  </button>
                </div>

                {dailyNotice && (
                  <div className="text-xs font-medium text-emerald-300 bg-emerald-950/60 border border-emerald-700/60 px-3 py-2 rounded-md">
                    {dailyNotice}
                  </div>
                )}

                <div className="grid grid-cols-7 gap-1.5">
                  {DAILY_REWARDS.map((r) => {
                    const claimed = profile.dailyStreak >= r.day;
                    const isNext = !claimed && profile.dailyStreak + 1 === r.day && canClaimDailyReward(profile);
                    return (
                      <div
                        key={r.day}
                        className={`p-2 rounded-md border text-center ${
                          claimed
                            ? 'bg-emerald-950/40 border-emerald-600/50 text-emerald-300'
                            : isNext
                            ? 'bg-amber-500/15 border-amber-400 text-white'
                            : 'bg-slate-900/70 border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="text-[10px] font-semibold">D{r.day}</div>
                        <div className="font-mono-num text-xs font-bold text-amber-300 mt-1">
                          {r.coins}
                        </div>
                        <div className="text-[10px] text-slate-400">+{r.xp} XP</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-2.5">
                <h3 className="text-sm font-bold text-white">Career Achievements</h3>
                <div className="space-y-2">
                  {ACHIEVEMENTS.map((ach) => {
                    const prog = getAchievementProgress(profile, ach.id);
                    return (
                      <div
                        key={ach.id}
                        className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 flex items-center justify-between gap-4"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-white">{ach.title}</span>
                            <span className="font-mono-num text-slate-400">
                              {prog.current} / {prog.target}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">{ach.description}</p>
                          <div className="mt-1.5 h-1.5 w-full bg-slate-800 rounded-sm overflow-hidden">
                            <div
                              className="h-full bg-amber-400"
                              style={{ width: `${Math.round((prog.current / prog.target) * 100)}%` }}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!prog.completed || prog.claimed}
                          onClick={() => onUpdateProfile(claimAchievement(profile, ach.id))}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-default ${
                            prog.claimed
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : prog.completed
                              ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-500'
                          }`}
                        >
                          {prog.claimed ? 'Claimed' : `+${ach.rewardCoins} Coins`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {/* === SETTINGS === */}
          {activeModal === 'settings' && (
            <div className="space-y-5">
              <div>
                <div className="text-sm font-semibold text-white mb-2">Graphics Quality Preset</div>
                <div className="grid grid-cols-3 gap-2">
                  {(['low', 'medium', 'high'] as GraphicsQuality[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onUpdateSettings({ ...profile.settings, graphics: preset })}
                      className={`py-2.5 px-3 rounded-lg border text-xs font-bold uppercase transition-colors cursor-pointer ${
                        profile.settings.graphics === preset
                          ? 'bg-amber-500 text-slate-950 border-amber-400'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-400 mt-1.5">
                  LOW disables shadows and trims foliage for smooth 30–60 FPS on integrated graphics.
                </p>
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Audio Controls</span>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ ...profile.settings, muted: !profile.settings.muted })
                    }
                    className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                      profile.settings.muted
                        ? 'bg-red-500/20 text-red-300 border border-red-500/50'
                        : 'bg-slate-800 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {profile.settings.muted ? 'Master Muted' : 'Audio Active'}
                  </button>
                </div>

                {(
                  [
                    ['masterVolume', 'Master Volume'],
                    ['musicVolume', 'Music & Ambience'],
                    ['sfxVolume', 'Sound Effects'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block">
                    <div className="flex justify-between text-xs text-slate-300 mb-1">
                      <span>{label}</span>
                      <span className="font-mono-num">
                        {Math.round(profile.settings[key] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={profile.settings[key]}
                      onChange={(e) =>
                        onUpdateSettings({
                          ...profile.settings,
                          [key]: Number(e.target.value),
                        })
                      }
                      className="w-full dz-slider"
                    />
                  </label>
                ))}
              </div>

              <div className="border-t border-slate-800 pt-4 space-y-3.5">
                <label className="block">
                  <div className="flex justify-between text-xs text-slate-300 mb-1">
                    <span>Mouse Aim Sensitivity</span>
                    <span className="font-mono-num">
                      {profile.settings.mouseSensitivity.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={2.4}
                    step={0.05}
                    value={profile.settings.mouseSensitivity}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...profile.settings,
                        mouseSensitivity: Number(e.target.value),
                      })
                    }
                    className="w-full dz-slider"
                  />
                </label>

                <div>
                  <div className="text-xs text-slate-300 mb-1.5">Mobile Touch Controls</div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['auto', 'on', 'off'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({ ...profile.settings, showTouchControls: opt })
                        }
                        className={`py-1.5 rounded border text-xs font-semibold uppercase cursor-pointer ${
                          profile.settings.showTouchControls === opt
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-slate-900 text-slate-300 border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* === FRIEND ROOM === */}
          {activeModal === 'friends' && (
            <div className="space-y-5">
              <p className="text-sm text-slate-300">
                Create a private multiplayer room code to share with friends, or enter a code to drop into their match together.
              </p>

              <div className="p-4 rounded-lg bg-slate-900/80 border border-slate-800 space-y-3">
                <div className="text-xs font-bold text-amber-400 uppercase tracking-wider">
                  Host a Friend Match
                </div>
                {createdCode ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-400">Room Code</div>
                      <div className="font-mono-num font-bold text-2xl text-white tracking-widest">
                        {createdCode}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyFriendLink(createdCode)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? 'Invite Copied' : 'Copy Invite Link'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinFriendRoom(createdCode)}
                        className="px-4 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                      >
                        Enter Room
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleCreateRoom}
                    className="px-4 py-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
                  >
                    Create New Friend Room
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = roomInput.trim().toUpperCase();
                  if (clean.length >= 4) onJoinFriendRoom(clean);
                }}
                className="p-4 rounded-lg bg-slate-900/80 border border-slate-800 space-y-3"
              >
                <label htmlFor="friend-code-input" className="block text-xs font-bold text-sky-400 uppercase tracking-wider">
                  Join Existing Room by Code
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="friend-code-input"
                    type="text"
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                    placeholder="Enter 6-char code"
                    className="flex-1 bg-slate-950 border border-slate-700 focus:border-amber-400 rounded-md px-3 py-2 text-sm font-mono-num text-white outline-none"
                  />
                  <button
                    type="submit"
                    disabled={roomInput.trim().length < 4}
                    className="px-4 py-2 rounded-md bg-sky-500 hover:bg-sky-400 disabled:opacity-45 text-slate-950 text-xs font-bold cursor-pointer disabled:cursor-default"
                  >
                    Join Room
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* === HOW TO PLAY === */}
          {activeModal === 'howto' && (
            <div className="space-y-5 text-xs text-slate-300">
              <div>
                <h3 className="text-sm font-bold text-white mb-2">Controls</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    ['WASD', 'Move'],
                    ['Shift', 'Sprint'],
                    ['Space', 'Jump / Fast Land'],
                    ['C', 'Crouch'],
                    ['Left Click', 'Shoot (click locks aim)'],
                    ['Right Click', 'Aim Down Sights / Scope'],
                    ['R', 'Reload'],
                    ['E', 'Pick Up Loot'],
                    ['1 / 2', 'Switch Weapon Slot'],
                    ['4 / 5', 'Bandage / Medkit'],
                    ['M', 'Full Tactical Map'],
                    ['Esc / P', 'Pause Menu'],
                  ].map(([k, desc]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between bg-slate-900/75 border border-slate-800 px-2.5 py-1.5 rounded"
                    >
                      <span className="font-mono-num font-bold text-amber-400">{k}</span>
                      <span className="text-slate-300">{desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white mb-2">Five Island Landmarks</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {POINTS_OF_INTEREST.map((poi) => (
                    <div key={poi.id} className="bg-slate-900/75 border border-slate-800 p-2.5 rounded">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white">{poi.name}</span>
                        <span className="text-[11px] text-amber-400 uppercase">{poi.lootTier} loot</span>
                      </div>
                      <p className="text-slate-400 mt-0.5">{poi.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-white mb-2">Six Balanced Weapon Classes</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {WEAPON_LIST.map((w) => (
                    <div key={w.id} className="bg-slate-900/75 border border-slate-800 p-2.5 rounded">
                      <div className="font-bold text-white">{w.name}</div>
                      <div className="text-slate-400">{w.roleHint}</div>
                      <div className="mt-1 font-mono-num text-[11px] text-slate-300">
                        DMG {w.damage}{w.pellets > 1 ? `x${w.pellets}` : ''} · MAG {w.magazineSize}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
