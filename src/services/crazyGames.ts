// Official CrazyGames HTML5 SDK v3 integration wrapper
// Docs: https://docs.crazygames.com/

interface CrazyGamesUser {
  username: string;
  profilePictureUrl: string;
}

interface CrazyGamesSDKv3 {
  init: () => Promise<void>;
  environment: 'crazygames' | 'local' | 'disabled';
  game: {
    loadingStart: () => void;
    loadingStop: () => void;
    gameplayStart: () => void;
    gameplayStop: () => void;
    happytime: () => void;
    inviteLink: (params: Record<string, string>) => string;
    showInviteButton: (params: Record<string, string>) => string;
    hideInviteButton: () => void;
    getInviteParam: (key: string) => string | null;
    settings?: {
      muteAudio?: boolean;
      disableChat?: boolean;
    };
    addSettingsChangeListener?: (cb: (settings: { muteAudio?: boolean }) => void) => void;
  };
  ad: {
    requestAd: (
      type: 'midgame' | 'rewarded',
      callbacks?: {
        adStarted?: () => void;
        adFinished?: () => void;
        adError?: (error: unknown) => void;
      }
    ) => void;
    hasAdblock?: () => Promise<boolean>;
  };
  user: {
    isUserAccountAvailable: boolean;
    getUser: () => Promise<CrazyGamesUser | null>;
  };
  data: {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
    removeItem: (key: string) => void;
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSDKv3;
    };
  }
}

class CrazyGamesService {
  private initialized = false;
  private sdkAvailable = false;
  private adblockDetected = false;
  private muteListeners = new Set<(muted: boolean) => void>();

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    const host = window.location.hostname;
    const isCrazyGamesHost =
      host.includes('crazygames.') ||
      host.includes('1001juegos.') ||
      Boolean(window.CrazyGames?.SDK);

    if (isCrazyGamesHost && !window.CrazyGames?.SDK) {
      await this.loadScript('https://sdk.crazygames.com/crazygames-sdk-v3.js');
    }

    const sdk = window.CrazyGames?.SDK;
    if (!sdk) {
      this.sdkAvailable = false;
      return;
    }

    try {
      await sdk.init();
      this.sdkAvailable = sdk.environment !== 'disabled';

      if (sdk.game?.addSettingsChangeListener) {
        sdk.game.addSettingsChangeListener((settings) => {
          if (typeof settings.muteAudio === 'boolean') {
            for (const cb of this.muteListeners) cb(settings.muteAudio);
          }
        });
      }

      if (sdk.game?.settings?.muteAudio) {
        for (const cb of this.muteListeners) cb(true);
      }

      if (sdk.ad?.hasAdblock) {
        try {
          this.adblockDetected = await sdk.ad.hasAdblock();
        } catch {
          this.adblockDetected = false;
        }
      }
    } catch {
      this.sdkAvailable = false;
    }
  }

  private loadScript(src: string): Promise<void> {
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => resolve();
      document.head.appendChild(script);
    });
  }

  private get sdk(): CrazyGamesSDKv3 | null {
    return this.sdkAvailable ? window.CrazyGames?.SDK ?? null : null;
  }

  public isAvailable(): boolean {
    return this.sdkAvailable;
  }

  public canShowRewardedAd(): boolean {
    return this.sdkAvailable && !this.adblockDetected;
  }

  public onMuteChange(cb: (muted: boolean) => void): () => void {
    this.muteListeners.add(cb);
    return () => this.muteListeners.delete(cb);
  }

  public loadingStart(): void {
    try {
      this.sdk?.game.loadingStart();
    } catch {
      // Safe no-op outside CrazyGames
    }
  }

  public loadingStop(): void {
    try {
      this.sdk?.game.loadingStop();
    } catch {
      // Safe no-op
    }
  }

  public gameplayStart(): void {
    try {
      this.sdk?.game.gameplayStart();
    } catch {
      // Safe no-op
    }
  }

  public gameplayStop(): void {
    try {
      this.sdk?.game.gameplayStop();
    } catch {
      // Safe no-op
    }
  }

  public happytime(): void {
    try {
      this.sdk?.game.happytime();
    } catch {
      // Safe no-op
    }
  }

  public getInviteRoomCode(): string | null {
    try {
      const fromSdk = this.sdk?.game.getInviteParam?.('roomId');
      if (fromSdk) return fromSdk;
    } catch {
      // Fallback to URL query
    }
    const params = new URLSearchParams(window.location.search);
    return params.get('room') || params.get('roomId');
  }

  public createInviteLink(roomCode: string): string {
    try {
      const link = this.sdk?.game.inviteLink({ roomId: roomCode });
      if (link) return link;
    } catch {
      // Fallback to local URL
    }
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    return url.toString();
  }

  public showInviteButton(roomCode: string): void {
    try {
      this.sdk?.game.showInviteButton({ roomId: roomCode });
    } catch {
      // Safe no-op
    }
  }

  public hideInviteButton(): void {
    try {
      this.sdk?.game.hideInviteButton();
    } catch {
      // Safe no-op
    }
  }

  public async getUser(): Promise<CrazyGamesUser | null> {
    try {
      if (this.sdk?.user?.isUserAccountAvailable) {
        return await this.sdk.user.getUser();
      }
    } catch {
      return null;
    }
    return null;
  }

  public dataGet(key: string): string | null {
    try {
      const sdkVal = this.sdk?.data?.getItem(key);
      if (sdkVal !== undefined && sdkVal !== null) return sdkVal;
    } catch {
      // Fallback to localStorage
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  public dataSet(key: string, value: string): void {
    try {
      this.sdk?.data?.setItem(key, value);
    } catch {
      // Ignore if SDK unavailable
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore quota errors
    }
  }

  /**
   * Requests an official CrazyGames video ad strictly at natural breaks.
   * Gracefully resolves even on AdBlock, unfilled inventory, or Basic Launch.
   */
  public requestAd(
    type: 'midgame' | 'rewarded',
    hooks: { onPause: () => void; onResume: () => void }
  ): Promise<{ completed: boolean }> {
    return new Promise((resolve) => {
      const sdk = this.sdk;
      if (!sdk || this.adblockDetected) {
        resolve({ completed: false });
        return;
      }

      let settled = false;
      const finish = (completed: boolean) => {
        if (settled) return;
        settled = true;
        hooks.onResume();
        resolve({ completed });
      };

      // Safety timeout so an unresponsive ad never freezes the game
      const safetyTimer = window.setTimeout(() => finish(false), 12000);

      try {
        sdk.ad.requestAd(type, {
          adStarted: () => {
            hooks.onPause();
          },
          adFinished: () => {
            window.clearTimeout(safetyTimer);
            finish(true);
          },
          adError: () => {
            window.clearTimeout(safetyTimer);
            finish(false);
          },
        });
      } catch {
        window.clearTimeout(safetyTimer);
        finish(false);
      }
    });
  }
}

export const crazyGames = new CrazyGamesService();
