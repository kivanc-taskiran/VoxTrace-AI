import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  validateSignalingMessage,
  type PeerMediaState,
  type PeerSummary,
  type RoomStats,
  type SignalingMessage,
  type TranscriptSegment
} from '@voxtrace/shared';

interface ConnectedPeer {
  peerId: string;
  roomId: string;
  displayName: string;
  joinedAt: string;
  mediaState: PeerMediaState;
  socket: WebSocket;
  lastSeenAt: number;
}

export interface SignalingServerOptions {
  server?: HttpServer;
  path?: string;
  staleTimeoutMs?: number;
  cleanupIntervalMs?: number;
  onTranscriptChunk?: (roomId: string, segment: TranscriptSegment) => void;
  onRoomJoined?: (roomId: string, peer: PeerSummary) => void;
}

export class SignalingServer {
  public readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Map<string, ConnectedPeer>>();
  private readonly socketToPeer = new Map<WebSocket, ConnectedPeer>();
  private readonly staleTimeoutMs: number;
  private readonly cleanupTimer: ReturnType<typeof setInterval>;
  private readonly onTranscriptChunk?: (roomId: string, segment: TranscriptSegment) => void;
  private readonly onRoomJoined?: (roomId: string, peer: PeerSummary) => void;

  constructor(options: SignalingServerOptions = {}) {
    this.staleTimeoutMs = options.staleTimeoutMs ?? 45_000;
    const cleanupIntervalMs = options.cleanupIntervalMs ?? 15_000;
    this.onTranscriptChunk = options.onTranscriptChunk;
    this.onRoomJoined = options.onRoomJoined;

    this.wss = new WebSocketServer({
      server: options.server,
      noServer: !options.server,
      path: options.path ?? '/ws'
    });

    this.wss.on('connection', (socket) => {
      this.handleConnection(socket);
    });

    this.cleanupTimer = setInterval(() => {
      this.pruneStalePeers();
    }, cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  public getRooms(): RoomStats[] {
    const stats: RoomStats[] = [];
    for (const [roomId, peersMap] of this.rooms.entries()) {
      const peers = Array.from(peersMap.values()).map((p) => this.toPeerSummary(p));
      stats.push({ roomId, peerCount: peers.length, peers });
    }
    return stats;
  }

  public getRoomPeers(roomId: string): PeerSummary[] {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return Array.from(room.values()).map((p) => this.toPeerSummary(p));
  }

  public broadcastToRoom(
    roomId: string,
    message: SignalingMessage,
    excludePeerId?: string
  ): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const payload = JSON.stringify(message);
    for (const peer of room.values()) {
      if (excludePeerId && peer.peerId === excludePeerId) continue;
      if (peer.socket.readyState === WebSocket.OPEN) {
        peer.socket.send(payload);
      }
    }
  }

  public pruneStalePeers(now: number = Date.now()): string[] {
    const removedPeerIds: string[] = [];
    for (const [roomId, room] of this.rooms.entries()) {
      for (const [peerId, peer] of room.entries()) {
        const isClosed =
          peer.socket.readyState === WebSocket.CLOSED ||
          peer.socket.readyState === WebSocket.CLOSING;
        const isTimedOut = now - peer.lastSeenAt > this.staleTimeoutMs;
        if (isClosed || isTimedOut) {
          removedPeerIds.push(peerId);
          this.removePeer(peer, 'stale');
          if (peer.socket.readyState === WebSocket.OPEN) {
            peer.socket.close(4000, 'Stale peer timeout');
          }
        }
      }
      if (room.size === 0) {
        this.rooms.delete(roomId);
      }
    }
    return removedPeerIds;
  }

  public async close(): Promise<void> {
    clearInterval(this.cleanupTimer);
    for (const client of this.wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
    this.rooms.clear();
    this.socketToPeer.clear();
  }

  private handleConnection(socket: WebSocket): void {
    socket.on('pong', () => {
      const peer = this.socketToPeer.get(socket);
      if (peer) peer.lastSeenAt = Date.now();
    });

    socket.on('message', (data) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        this.send(socket, {
          type: 'error',
          code: 'INVALID_JSON',
          message: 'Signaling payload must be valid JSON.'
        });
        return;
      }

      const msg = validateSignalingMessage(parsed);
      if (!msg) {
        this.send(socket, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Signaling message failed schema validation.'
        });
        return;
      }

      this.handleMessage(socket, msg);
    });

    socket.on('close', () => {
      const peer = this.socketToPeer.get(socket);
      if (peer) {
        this.removePeer(peer, 'disconnect');
      }
    });

    socket.on('error', () => {
      const peer = this.socketToPeer.get(socket);
      if (peer) {
        this.removePeer(peer, 'disconnect');
      }
    });
  }

  private handleMessage(socket: WebSocket, msg: SignalingMessage): void {
    const existingPeer = this.socketToPeer.get(socket);
    if (existingPeer) {
      existingPeer.lastSeenAt = Date.now();
    }

    switch (msg.type) {
      case 'ping': {
        this.send(socket, { type: 'pong', timestamp: Date.now() });
        return;
      }
      case 'pong': {
        return;
      }
      case 'join': {
        if (existingPeer) {
          this.removePeer(existingPeer, 'left');
        }

        let room = this.rooms.get(msg.roomId);
        if (!room) {
          room = new Map();
          this.rooms.set(msg.roomId, room);
        }

        // Replace stale connection with same peerId if reconnecting
        const duplicate = room.get(msg.peerId);
        if (duplicate) {
          this.socketToPeer.delete(duplicate.socket);
          if (duplicate.socket.readyState === WebSocket.OPEN) {
            duplicate.socket.close(4001, 'Replaced by new session');
          }
          room.delete(msg.peerId);
        }

        const connectedPeer: ConnectedPeer = {
          peerId: msg.peerId,
          roomId: msg.roomId,
          displayName: msg.displayName,
          joinedAt: new Date().toISOString(),
          mediaState: msg.mediaState ?? {
            audioEnabled: true,
            videoEnabled: true,
            screenSharing: false
          },
          socket,
          lastSeenAt: Date.now()
        };

        room.set(msg.peerId, connectedPeer);
        this.socketToPeer.set(socket, connectedPeer);

        const peers = this.getRoomPeers(msg.roomId);
        const peerSummary = this.toPeerSummary(connectedPeer);

        // Send full synchronized room state to joining peer
        this.send(socket, {
          type: 'room-state',
          roomId: msg.roomId,
          meetingId: msg.roomId,
          peers
        });

        // Notify existing peers of the newcomer
        this.broadcastToRoom(
          msg.roomId,
          {
            type: 'peer-joined',
            roomId: msg.roomId,
            peer: peerSummary,
            peers
          },
          msg.peerId
        );

        this.onRoomJoined?.(msg.roomId, peerSummary);
        return;
      }
      case 'offer':
      case 'answer':
      case 'ice-candidate': {
        const room = this.rooms.get(msg.roomId);
        if (!room) {
          this.send(socket, {
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `Room "${msg.roomId}" does not exist.`
          });
          return;
        }
        const target = room.get(msg.targetPeerId);
        if (!target || target.socket.readyState !== WebSocket.OPEN) {
          this.send(socket, {
            type: 'error',
            code: 'TARGET_PEER_NOT_FOUND',
            message: `Target peer "${msg.targetPeerId}" is not connected in room "${msg.roomId}".`
          });
          return;
        }
        this.send(target.socket, msg);
        return;
      }
      case 'media-state': {
        const room = this.rooms.get(msg.roomId);
        const peer = room?.get(msg.peerId);
        if (!peer) return;
        peer.mediaState = msg.mediaState;
        this.broadcastToRoom(msg.roomId, msg, msg.peerId);
        return;
      }
      case 'transcript-chunk': {
        const senderId = existingPeer?.peerId;
        this.broadcastToRoom(msg.roomId, msg, senderId);
        this.onTranscriptChunk?.(msg.roomId, msg.segment);
        return;
      }
      default: {
        this.send(socket, {
          type: 'error',
          code: 'UNSUPPORTED_MESSAGE',
          message: `Message type "${msg.type}" cannot be sent by clients.`
        });
      }
    }
  }

  private removePeer(peer: ConnectedPeer, reason: 'disconnect' | 'stale' | 'left'): void {
    this.socketToPeer.delete(peer.socket);
    const room = this.rooms.get(peer.roomId);
    if (!room) return;
    if (room.get(peer.peerId) === peer) {
      room.delete(peer.peerId);
    }
    this.broadcastToRoom(peer.roomId, {
      type: 'peer-left',
      roomId: peer.roomId,
      peerId: peer.peerId,
      reason
    });
    if (room.size === 0) {
      this.rooms.delete(peer.roomId);
    }
  }

  private toPeerSummary(peer: ConnectedPeer): PeerSummary {
    return {
      peerId: peer.peerId,
      displayName: peer.displayName,
      joinedAt: peer.joinedAt,
      mediaState: peer.mediaState
    };
  }

  private send(socket: WebSocket, msg: SignalingMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(msg));
    }
  }
}
