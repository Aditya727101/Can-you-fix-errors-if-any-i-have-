import crypto from 'crypto';
import type { WebSocket } from 'ws';
import { ClientMessage, MatchMode, RoomInfo } from '../shared/types/protocol';
import { GameRoom } from './GameRoom';

export class Matchmaker {
  private rooms = new Map<string, GameRoom>();
  private roomsByCode = new Map<string, GameRoom>();

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    return this.roomsByCode.has(code) ? this.generateRoomCode() : code;
  }

  public listPublicRooms(): RoomInfo[] {
    const list: RoomInfo[] = [];
    for (const room of this.rooms.values()) {
      if (room.mode !== 'training') {
        list.push(room.getInfo());
      }
    }
    return list;
  }

  public createFriendRoom(): RoomInfo {
    const room = this.spawnRoom('friend');
    return room.getInfo();
  }

  private spawnRoom(mode: MatchMode, customCode?: string): GameRoom {
    const code = customCode && /^[A-Z0-9]{4,8}$/.test(customCode) && !this.roomsByCode.has(customCode)
      ? customCode
      : this.generateRoomCode();

    const room = new GameRoom({
      mode,
      code,
      onEmpty: (roomId) => {
        const existing = this.rooms.get(roomId);
        if (existing) {
          this.roomsByCode.delete(existing.code);
          this.rooms.delete(roomId);
        }
      },
    });
    this.rooms.set(room.roomId, room);
    this.roomsByCode.set(room.code, room);
    return room;
  }

  public joinMatch(
    ws: WebSocket,
    msg: Extract<ClientMessage, { type: 'join' }>
  ): { room: GameRoom; playerId: string } | null {
    const mode: MatchMode =
      msg.mode === 'training' || msg.mode === 'friend' ? msg.mode : 'online';

    let targetRoom: GameRoom | undefined;

    if (msg.roomCode) {
      const normalized = String(msg.roomCode).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      targetRoom = this.roomsByCode.get(normalized);
      if (!targetRoom) {
        // Create friend room with requested code so CrazyGames invite links work seamlessly
        targetRoom = this.spawnRoom('friend', normalized || undefined);
      } else if (!targetRoom.isJoinable()) {
        // Room already deep in match; spin up a fresh room
        targetRoom = this.spawnRoom(mode);
      }
    } else if (mode === 'training') {
      targetRoom = this.spawnRoom('training');
    } else if (mode === 'friend') {
      targetRoom = this.spawnRoom('friend');
    } else {
      // Public Solo Online Matchmaking: find an open online room first
      for (const room of this.rooms.values()) {
        if (room.mode === 'online' && room.isJoinable()) {
          targetRoom = room;
          break;
        }
      }
      if (!targetRoom) {
        targetRoom = this.spawnRoom('online');
      }
    }

    const player = targetRoom.addHumanPlayer(ws, msg);
    if (!player) return null;
    return { room: targetRoom, playerId: player.id };
  }
}
