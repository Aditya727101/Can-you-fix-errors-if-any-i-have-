import { useCallback, useEffect, useRef, useState } from 'react';
import { MatchMode, MatchResultSummary } from '../shared/types/protocol';
import { soundEngine } from './audio/SoundEngine';
import { GameHUD } from './components/GameHUD';
import { LobbyModals } from './components/LobbyModals';
import { MobileControls } from './components/MobileControls';
import { PauseModal, ResultsModal } from './components/ResultsModal';
import { LobbyModalType, TitleScreen } from './components/TitleScreen';
import { GameEngine, HudSnapshot } from './game/GameEngine';
import { crazyGames } from './services/crazyGames';
import {
  applyMatchResultToProfile,
  GameSettings,
  loadProfile,
  PlayerProfile,
  saveProfile,
} from './services/progressionStore';

type ScreenState = 'title' | 'playing' | 'paused' | 'gameover';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const profileRef = useRef<PlayerProfile>(profile);
  profileRef.current = profile;

  const [screen, setScreen] = useState<ScreenState>('title');
  const screenRef = useRef<ScreenState>(screen);
  screenRef.current = screen;

  const [activeModal, setActiveModal] = useState<LobbyModalType>(null);
  const [showFullMap, setShowFullMap] = useState(false);
  const [lastMode, setLastMode] = useState<MatchMode>('online');
  const [lastRoomCode, setLastRoomCode] = useState<string | undefined>(undefined);
  const [matchResult, setMatchResult] = useState<MatchResultSummary | null>(null);
  const [leveledUp, setLeveledUp] = useState(false);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  // Sync body dataset state for accessibility & automated checks
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  // Detect touch device
  useEffect(() => {
    const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    setIsTouchDevice(hasTouch);
  }, []);

  // Initialize CrazyGames SDK v3 & sync audio settings
  useEffect(() => {
    let unsubMute: (() => void) | null = null;
    crazyGames.loadingStart();
    soundEngine.applySettings(profileRef.current.settings);

    crazyGames.init().then(async () => {
      crazyGames.loadingStop();
      unsubMute = crazyGames.onMuteChange((muted) => {
        soundEngine.setMuted(muted);
        setProfile((prev) => {
          const next = { ...prev, settings: { ...prev.settings, muted } };
          saveProfile(next);
          return next;
        });
      });

      const cgUser = await crazyGames.getUser();
      if (cgUser?.username) {
        setProfile((prev) => {
          const next = {
            ...prev,
            username: cgUser.username.slice(0, 18),
            avatarUrl: cgUser.profilePictureUrl || null,
          };
          saveProfile(next);
          return next;
        });
      }
    });

    return () => {
      unsubMute?.();
    };
  }, []);

  const startMatch = useCallback((mode: MatchMode, roomCode?: string) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setActiveModal(null);
    setShowFullMap(false);
    setMatchResult(null);
    setLeveledUp(false);
    setLastMode(mode);
    setLastRoomCode(roomCode);

    // Immediate state transition (t=0ms)
    document.body.dataset.state = 'playing';
    setScreen('playing');
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const p = profileRef.current;
    engineRef.current?.joinMatch({
      mode,
      roomCode,
      name: p.username,
      skinId: p.equippedCharacterSkin,
      weaponSkinId: p.equippedWeaponSkin,
      trailId: p.equippedDropTrail,
    });

    crazyGames.gameplayStart();
    if (roomCode && mode !== 'training') {
      crazyGames.showInviteButton(roomCode);
    }
  }, []);

  const returnToLobby = useCallback(() => {
    soundEngine.playUiClick();
    engineRef.current?.leaveMatch();
    crazyGames.gameplayStop();
    crazyGames.hideInviteButton();
    setShowFullMap(false);
    setMatchResult(null);
    setActiveModal(null);
    setScreen('title');
  }, []);

  // Mount isolated Three.js GameEngine ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new GameEngine(container, profileRef.current.settings, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onPhaseChange: (phase) => {
        if (phase === 'playing') {
          crazyGames.hideInviteButton();
        }
      },
      onMatchResult: (result) => {
        crazyGames.gameplayStop();
        crazyGames.hideInviteButton();
        if (result.isVictory) {
          crazyGames.happytime();
        }
        const applied = applyMatchResultToProfile(profileRef.current, result);
        setProfile(applied.profile);
        setLeveledUp(applied.leveledUp);
        setMatchResult(result);
        setShowFullMap(false);
        setScreen('gameover');
      },
      onToggleMap: () => {
        if (screenRef.current === 'playing') {
          setShowFullMap((prev) => !prev);
        }
      },
      onTogglePause: () => {
        if (screenRef.current === 'playing') {
          engine.setPaused(true);
          crazyGames.gameplayStop();
          setScreen('paused');
        } else if (screenRef.current === 'paused') {
          setActiveModal(null);
          engine.setPaused(false);
          crazyGames.gameplayStart();
          setScreen('playing');
        }
      },
    });

    engineRef.current = engine;

    // Support ?autostart=1 and ?room=CODE direct entry links
    const params = new URLSearchParams(window.location.search);
    const inviteRoom = crazyGames.getInviteRoomCode();
    if (inviteRoom) {
      startMatch('friend', inviteRoom);
    } else if (params.get('autostart') === '1') {
      const modeParam = params.get('mode') === 'training' ? 'training' : 'online';
      startMatch(modeParam);
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [startMatch]);

  // Title-to-start keyboard handshake (Enter / Space)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== 'title' || activeModal !== null) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        startMatch('online');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, activeModal, startMatch]);

  const handleUpdateSettings = (nextSettings: GameSettings) => {
    const nextProfile = { ...profileRef.current, settings: nextSettings };
    setProfile(nextProfile);
    saveProfile(nextProfile);
    soundEngine.applySettings(nextSettings);
    engineRef.current?.applySettings(nextSettings);
  };

  const handleToggleMute = () => {
    handleUpdateSettings({
      ...profileRef.current.settings,
      muted: !profileRef.current.settings.muted,
    });
  };

  const handlePlayAgain = async () => {
    // Natural break between completed matches: optional CrazyGames midgame ad with safe fallback
    await crazyGames.requestAd('midgame', {
      onPause: () => soundEngine.setMuted(true),
      onResume: () => soundEngine.setMuted(profileRef.current.settings.muted),
    });
    startMatch(lastMode, lastMode === 'friend' ? lastRoomCode : undefined);
  };

  const handleGrantRewardedBonus = (bonusXp: number, bonusCoins: number) => {
    const next: PlayerProfile = {
      ...profileRef.current,
      xp: profileRef.current.xp + bonusXp,
      coins: profileRef.current.coins + bonusCoins,
    };
    saveProfile(next);
    setProfile(next);
  };

  const showMobileTouch =
    screen === 'playing' &&
    !showFullMap &&
    (profile.settings.showTouchControls === 'on' ||
      (profile.settings.showTouchControls === 'auto' && isTouchDevice));

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#0e151d]">
      {/* Isolated Full-Viewport WebGL Mount Container (never re-rendered by React HUD state) */}
      <div
        ref={mountRef}
        data-testid="game-canvas-container"
        className="fixed inset-0 w-full h-full z-0"
      />

      {/* TITLE SCREEN */}
      {screen === 'title' && (
        <TitleScreen
          profile={profile}
          onUpdateUsername={(username) => {
            const next = { ...profile, username };
            saveProfile(next);
            setProfile(next);
          }}
          onPlayOnline={() => startMatch('online')}
          onPlayTraining={() => startMatch('training')}
          onOpenModal={(m) => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setActiveModal(m);
          }}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* IN-GAME HUD */}
      {(screen === 'playing' || screen === 'paused') && hud && (
        <GameHUD
          hud={hud}
          muted={profile.settings.muted}
          showFullMap={showFullMap}
          onToggleMute={handleToggleMute}
          onToggleMap={() => setShowFullMap((prev) => !prev)}
          onTogglePause={() => {
            if (screen === 'playing') {
              engineRef.current?.setPaused(true);
              crazyGames.gameplayStop();
              setScreen('paused');
            } else {
              engineRef.current?.setPaused(false);
              crazyGames.gameplayStart();
              setScreen('playing');
            }
          }}
          onSwitchSlot={(slot) => engineRef.current?.triggerSwitchWeapon(slot)}
          onUseHeal={(item) => engineRef.current?.triggerUseHeal(item)}
          onPickup={() => engineRef.current?.triggerPickupNearest()}
          onFastDrop={() => engineRef.current?.triggerFastDrop()}
          onCopyInvite={() => {
            if (hud.roomCode) {
              const link = crazyGames.createInviteLink(hud.roomCode);
              navigator.clipboard?.writeText(link).catch(() => {});
            }
          }}
        />
      )}

      {/* MOBILE TOUCH CONTROLS */}
      {showMobileTouch && (
        <MobileControls
          onMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
          onLook={(dx, dy) => engineRef.current?.addTouchLook(dx, dy)}
          onShoot={(down) => engineRef.current?.setTouchShoot(down)}
          onAim={(down) => engineRef.current?.setTouchAim(down)}
          onJump={() => engineRef.current?.triggerJump()}
          onSprint={(down) => engineRef.current?.setTouchSprint(down)}
          onReload={() => engineRef.current?.triggerReload()}
          onSwitchWeapon={() => {
            const nextSlot = hud?.localPlayer?.activeSlot === 0 ? 1 : 0;
            engineRef.current?.triggerSwitchWeapon(nextSlot);
          }}
        />
      )}

      {/* PAUSE MODAL */}
      {screen === 'paused' && activeModal === null && (
        <PauseModal
          onResume={() => {
            soundEngine.playUiClick();
            engineRef.current?.setPaused(false);
            crazyGames.gameplayStart();
            setScreen('playing');
          }}
          onOpenSettings={() => {
            soundEngine.playUiClick();
            setActiveModal('settings');
          }}
          onLeaveToLobby={returnToLobby}
        />
      )}

      {/* MATCH RESULTS MODAL */}
      {screen === 'gameover' && matchResult && (
        <ResultsModal
          result={matchResult}
          profile={profile}
          leveledUp={leveledUp}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={returnToLobby}
          onGrantRewardedBonus={handleGrantRewardedBonus}
        />
      )}

      {/* LOBBY / SETTINGS MODALS */}
      <LobbyModals
        activeModal={activeModal}
        profile={profile}
        onClose={() => {
          soundEngine.playUiClick();
          setActiveModal(null);
        }}
        onUpdateProfile={(next) => {
          soundEngine.playUiClick();
          setProfile(next);
        }}
        onUpdateSettings={handleUpdateSettings}
        onJoinFriendRoom={(code) => startMatch('friend', code)}
      />
    </main>
  );
}
