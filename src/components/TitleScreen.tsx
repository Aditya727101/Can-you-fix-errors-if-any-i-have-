import React, { useState } from 'react';
import {
  Crosshair,
  Gift,
  HelpCircle,
  Settings,
  Shield,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { calculateLevelFromXp } from '../../shared/config/progression';
import { canClaimDailyReward, PlayerProfile } from '../services/progressionStore';

export type LobbyModalType = 'armory' | 'rewards' | 'settings' | 'howto' | 'friends' | null;

interface TitleScreenProps {
  profile: PlayerProfile;
  onUpdateUsername: (name: string) => void;
  onPlayOnline: () => void;
  onPlayTraining: () => void;
  onOpenModal: (modal: LobbyModalType) => void;
  onToggleMute: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  profile,
  onUpdateUsername,
  onPlayOnline,
  onPlayTraining,
  onOpenModal,
  onToggleMute,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(profile.username);
  const levelInfo = calculateLevelFromXp(profile.xp);
  const dailyAvailable = canClaimDailyReward(profile);

  const commitName = () => {
    const clean = nameDraft.replace(/[^a-zA-Z0-9 _-]/g, '').trim().slice(0, 18);
    if (clean.length >= 2) {
      onUpdateUsername(clean);
    } else {
      setNameDraft(profile.username);
    }
    setEditingName(false);
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-5 sm:p-8">
      {/* Subtle left-side scrim so title lockup stays razor-legible over sunlit 3D terrain */}
      <div
        className="fixed inset-0 pointer-events-none -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(10, 16, 24, 0.84) 0%, rgba(10, 16, 24, 0.56) 38%, rgba(10, 16, 24, 0.08) 72%, rgba(10, 16, 24, 0.22) 100%)',
        }}
      />

      {/* TOP BAR: Profile summary on left, functional utility actions on right */}
      <div className="flex flex-wrap items-center justify-between gap-4 pointer-events-auto">
        {/* Player Profile & Progression Strip */}
        <div className="flex items-center gap-4 bg-[#0e151d]/90 border border-slate-700/75 rounded-lg px-4 py-2.5 shadow-lg">
          <div className="w-10 h-10 rounded-md bg-amber-500/15 border border-amber-500/50 flex items-center justify-center font-display font-bold text-lg text-amber-400 font-mono-num">
            {levelInfo.level}
          </div>
          <div className="min-w-[140px]">
            {editingName ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitName();
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={commitName}
                  autoFocus
                  maxLength={18}
                  aria-label="Player Callsign"
                  className="bg-slate-900 border border-amber-400 rounded px-2 py-0.5 text-sm font-semibold text-white w-32 outline-none"
                />
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setNameDraft(profile.username);
                  setEditingName(true);
                }}
                title="Click to edit callsign"
                className="text-left text-sm font-bold text-white hover:text-amber-300 transition-colors cursor-pointer"
              >
                {profile.username}
              </button>
            )}
            <div className="mt-1 flex items-center gap-2">
              <div className="w-24 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-amber-400"
                  style={{ width: `${Math.round(levelInfo.progress * 100)}%` }}
                />
              </div>
              <span className="text-[11px] font-mono-num text-slate-400">
                {levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP
              </span>
            </div>
          </div>

          <div className="h-7 w-px bg-slate-700/80 hidden sm:block" />

          <div className="hidden sm:flex items-center gap-4 text-xs text-slate-300 font-mono-num">
            <div>
              <span className="text-slate-400 mr-1.5">COINS</span>
              <span className="text-amber-400 font-bold text-sm">{profile.coins}</span>
            </div>
            <div>
              <span className="text-slate-400 mr-1.5">WINS</span>
              <span className="text-white font-bold text-sm">{profile.totalWins}</span>
            </div>
            <div>
              <span className="text-slate-400 mr-1.5">KILLS</span>
              <span className="text-white font-bold text-sm">{profile.totalKills}</span>
            </div>
          </div>
        </div>

        {/* Functional Menu Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenModal('armory')}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0e151d]/90 border border-slate-700/80 hover:border-amber-400 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Shield className="w-4 h-4 text-amber-400" />
            <span>Armory</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenModal('rewards')}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0e151d]/90 border border-slate-700/80 hover:border-amber-400 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Gift className="w-4 h-4 text-emerald-400" />
            <span>Rewards{dailyAvailable ? ' (1)' : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenModal('howto')}
            aria-label="How to Play"
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0e151d]/90 border border-slate-700/80 hover:border-amber-400 text-xs font-semibold text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HelpCircle className="w-4 h-4 text-sky-400" />
            <span className="hidden sm:inline">How to Play</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenModal('settings')}
            aria-label="Settings"
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-[#0e151d]/90 border border-slate-700/80 hover:border-amber-400 text-slate-100 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={profile.settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-[#0e151d]/90 border border-slate-700/80 hover:border-amber-400 text-slate-100 transition-colors cursor-pointer"
          >
            {profile.settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* CENTER-LEFT: Bespoke SVG Emblem & Primary Play Modes */}
      <div className="max-w-md pointer-events-auto my-auto py-4">
        {/* Custom Inline SVG Logo Lockup */}
        <svg
          viewBox="0 0 420 122"
          className="w-full max-w-[390px] h-auto mb-5"
          role="img"
          aria-label="Dropzone: Last Survivor"
        >
          {/* Tactical Crest Icon */}
          <g transform="translate(4, 8)">
            <polygon
              points="38,2 72,20 72,62 38,84 4,62 4,20"
              fill="#0e151d"
              stroke="#f59e0b"
              strokeWidth="3"
            />
            <polygon points="38,14 58,28 38,44 18,28" fill="#f59e0b" />
            <path d="M22 44 L38 56 L54 44 L54 54 L38 66 L22 54 Z" fill="#e2e8f0" />
            <circle cx="38" cy="28" r="5" fill="#0e151d" />
          </g>
          {/* Display Title */}
          <text
            x="92"
            y="62"
            fill="#f8fafc"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="700"
            fontSize="50"
            letterSpacing="2"
          >
            DROPZONE
          </text>
          <rect x="92" y="72" width="292" height="3" fill="#f59e0b" />
          <text
            x="93"
            y="98"
            fill="#cbd5e1"
            fontFamily="Chakra Petch, sans-serif"
            fontWeight="600"
            fontSize="20"
            letterSpacing="6.5"
          >
            LAST SURVIVOR
          </text>
        </svg>

        <p className="text-sm text-slate-200 leading-relaxed mb-6 max-w-sm">
          20-player island battle royale. Drop across five landmarks, scavenge six weapon classes, and outlast the closing storm.
        </p>

        {/* Primary Play Actions */}
        <div className="flex flex-col gap-3 max-w-[310px]">
          <button
            type="button"
            data-start="true"
            onClick={onPlayOnline}
            className="w-full flex items-center justify-between px-5 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-lg tracking-wide shadow-xl transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Crosshair className="w-5 h-5" />
              PLAY ONLINE
            </span>
            <span className="text-xs font-sans font-bold opacity-80">SOLO · 20P</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onPlayTraining}
              className="px-4 py-2.5 rounded-lg bg-[#0e151d]/92 hover:bg-slate-800 border border-slate-600/80 hover:border-slate-400 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              Training (Bots)
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('friends')}
              className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#0e151d]/92 hover:bg-slate-800 border border-slate-600/80 hover:border-amber-400 text-sm font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Users className="w-4 h-4 text-amber-400" />
              <span>Friend Room</span>
            </button>
          </div>
        </div>
      </div>

      {/* BOTTOM SAFE MARGIN: Single Flat Borderless Control Hint Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300/90 hud-text-stroke">
        <span>
          WASD Move · Shift Sprint · Space Jump · C Crouch · Click Shoot · Right-Click Aim · R Reload · E Loot · 1/2 Swap · M Map · Esc Pause
        </span>
        <span className="text-slate-400 font-mono-num hidden md:inline">
          Press Enter to Deploy
        </span>
      </div>
    </div>
  );
};
