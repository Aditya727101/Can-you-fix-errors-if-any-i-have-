import {
  ClientMessage,
  MatchMode,
  ServerMessage,
} from '../../shared/types/protocol';

export interface NetworkCallbacks {
  onOpen?: () => void;
  onClose?: (wasUnexpected: boolean) => void;
  onMessage: (msg: ServerMessage) => void;
  onError?: (reason: string) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private intentionalClose = false;
  private pingInterval: number | null = null;
  private reconnectTimer: number | null = null;
  private lastJoinPayload: Extract<ClientMessage, { type: 'join' }> | null = null;
  public reconnectToken: string | null = null;
  public rttMs = 0;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  private getWsUrl(): string {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl && envUrl.trim().length > 0) {
      return envUrl.trim();
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  public connectAndJoin(params: {
    mode: MatchMode;
    roomCode?: string;
    name: string;
    skinId: string;
    weaponSkinId: string;
    trailId: string;
  }): void {
    this.disconnect();
    this.intentionalClose = false;
    this.reconnectToken = null;
    this.lastJoinPayload = {
      type: 'join',
      mode: params.mode,
      roomCode: params.roomCode,
      name: params.name,
      skinId: params.skinId,
      weaponSkinId: params.weaponSkinId,
      trailId: params.trailId,
    };
    this.openSocket();
  }

  private openSocket(): void {
    const url = this.getWsUrl();
    try {
      this.ws = new WebSocket(url);
    } catch {
      this.callbacks.onError?.('Unable to connect to multiplayer server.');
      return;
    }

    this.ws.onopen = () => {
      this.callbacks.onOpen?.();
      if (this.lastJoinPayload) {
        const joinMsg: Extract<ClientMessage, { type: 'join' }> = {
          ...this.lastJoinPayload,
          reconnectToken: this.reconnectToken ?? undefined,
        };
        this.send(joinMsg);
      }
      this.startPing();
    };

    this.ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as ServerMessage;
        if (msg.type === 'welcome') {
          this.reconnectToken = msg.reconnectToken;
        } else if (msg.type === 'pong') {
          this.rttMs = Math.max(1, Math.round(Date.now() - msg.clientTime));
        }
        this.callbacks.onMessage(msg);
      } catch {
        // Ignore malformed messages
      }
    };

    this.ws.onerror = () => {
      this.callbacks.onError?.('Connection interrupted.');
    };

    this.ws.onclose = () => {
      this.stopPing();
      const unexpected = !this.intentionalClose;
      this.callbacks.onClose?.(unexpected);
      if (unexpected && this.lastJoinPayload && this.reconnectToken) {
        // Attempt clean auto-reconnect after brief backoff
        this.reconnectTimer = window.setTimeout(() => {
          if (!this.intentionalClose) {
            this.openSocket();
          }
        }, 1800);
      }
    };
  }

  private startPing(): void {
    this.stopPing();
    this.pingInterval = window.setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: 'ping', clientTime: Date.now() });
      }
    }, 3000);
  }

  private stopPing(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
  }
}
