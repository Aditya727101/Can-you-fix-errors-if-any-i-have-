import React, { useState } from 'react';
import { calculateLevelFromXp } from '../../shared/config/progression';
import { MatchResultSummary } from '../../shared/types/protocol';
import { crazyGames } from '../services/crazyGames';
import { PlayerProfile } from '../services/progressionStore';

interface PauseModalProps {
  onResume: () => void;
  onOpenSettings: () => void;
  onLeaveToLobby: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  onResume,
  onOpenSettings,
  onLeaveToLobby,
}) => {
  return (
    <div
      className="fixed inset-0 z-40 bg-[#080d14]/82 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-[#0e151d] border border-slate-700 rounded-xl p-6 w-full max-w-sm shadow-2xl space-y-4 text-center">
        <div>
          <h2 className="font-display font-bold text-2xl text-white">Match Paused</h2>
          <p className="text-xs text-slate-400 mt-1">
            Online matches continue in real time on the island server.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base cursor-pointer"
          >
            Resume Match
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold cursor-pointer"
          >
            Settings & Graphics
          </button>
          <button
            type="button"
            onClick={onLeaveToLobby}
            className="w-full py-2.5 rounded-lg bg-red-950/80 hover:bg-red-900 border border-red-800/80 text-red-200 text-sm font-semibold cursor-pointer"
          >
            Return to Lobby
          </button>
        </div>
      </div>
    </div>
  );
};

interface ResultsModalProps {
  result: MatchResultSummary;
  profile: PlayerProfile;
  leveledUp: boolean;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
  onGrantRewardedBonus: (bonusXp: number, bonusCoins: number) => void;
}

function formatSurvival(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({
  result,
  profile,
  leveledUp,
  onPlayAgain,
  onReturnToLobby,
  onGrantRewardedBonus,
}) => {
  const [bonusClaimed, setBonusClaimed] = useState(false);
  const [adBusy, setAdBusy] = useState(false);

  const levelInfo = calculateLevelFromXp(profile.xp);
  const canOfferRewardedAd = crazyGames.canShowRewardedAd() && !bonusClaimed;

  const handleRewardedBonus = async () => {
    if (adBusy || bonusClaimed) return;
    setAdBusy(true);
    const outcome = await crazyGames.requestAd('rewarded', {
      onPause: () => {},
      onResume: () => {},
    });
    setAdBusy(false);
    if (outcome.completed) {
      setBonusClaimed(true);
      onGrantRewardedBonus(result.xpEarned, result.coinsEarned);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#080d14]/88 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-[#0e151d] border border-slate-700 rounded-xl p-6 w-full max-w-lg shadow-2xl space-y-5">
        {/* Outcome Header */}
        <div className="text-center border-b border-slate-800 pb-4">
          <div
            className={`font-display font-bold text-3xl tracking-wide ${
              result.isVictory ? 'text-amber-400' : 'text-slate-100'
            }`}
          >
            {result.isVictory ? 'VICTORY · LAST SURVIVOR' : 'ELIMINATED'}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            {result.mode === 'training' ? 'Training Match (Bots)' : 'Solo Battle Royale'} · Winner:{' '}
            <span className="text-slate-200 font-semibold">{result.winnerName}</span>
          </p>
        </div>

        {/* Stat Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
          <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">PLACEMENT</div>
            <div className="font-display font-bold text-2xl text-amber-400 font-mono-num mt-0.5">
              #{result.placement}
              <span className="text-xs text-slate-500">/{result.totalPlayers}</span>
            </div>
          </div>
          <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">ELIMINATIONS</div>
            <div className="font-display font-bold text-2xl text-white font-mono-num mt-0.5">
              {result.kills}
            </div>
          </div>
          <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">DAMAGE</div>
            <div className="font-display font-bold text-2xl text-white font-mono-num mt-0.5">
              {result.damageDealt}
            </div>
          </div>
          <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-3">
            <div className="text-[11px] text-slate-400">SURVIVED</div>
            <div className="font-display font-bold text-xl text-white font-mono-num mt-1">
              {formatSurvival(result.survivalTimeSec)}
            </div>
          </div>
        </div>

        {/* Rewards & Level Progression */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">
              Level {levelInfo.level} {leveledUp ? '· LEVEL UP!' : ''}
            </span>
            <span className="font-mono-num text-emerald-400 font-bold">
              +{result.xpEarned} XP · +{result.coinsEarned} Coins
            </span>
          </div>
          <div className="h-2 w-full bg-slate-800 rounded-sm overflow-hidden">
            <div
              className="h-full bg-amber-400"
              style={{ width: `${Math.round(levelInfo.progress * 100)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num text-right">
            {levelInfo.currentLevelXp} / {levelInfo.nextLevelXp} XP
          </div>
        </div>

        {/* Optional CrazyGames Rewarded Ad Bonus (strictly hidden when ads unavailable) */}
        {canOfferRewardedAd && (
          <button
            type="button"
            disabled={adBusy}
            onClick={handleRewardedBonus}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {adBusy ? 'Loading Bonus...' : `Watch Rewarded Video for 2x XP & Coins (+${result.coinsEarned} Coins)`}
          </button>
        )}

        {/* Primary Post-Match Actions */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={onReturnToLobby}
            className="py-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold cursor-pointer"
          >
            Return to Lobby
          </button>
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base cursor-pointer"
          >
            Play Again
          </button>
        </div>
      </div>
    </div>
  );
};
