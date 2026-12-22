import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { SignalingMessage, TranscriptSegment } from '@voxtrace/shared';
import { SignalingServer } from '../server/src/signaling.js';

function createClient(url: string): Promise<{
  ws: WebSocket;
  nextMessage: (predicate?: (msg: SignalingMessage) => boolean) => Promise<SignalingMessage>;
  send: (msg: unknown) => void;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue: SignalingMessage[] = [];
    const waiters: Array<{
      predicate?: (msg: SignalingMessage) => boolean;
      resolve: (msg: SignalingMessage) => void;
    }> = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as SignalingMessage;
      const idx = waiters.findIndex((w) => !w.predicate || w.predicate(msg));
      if (idx >= 0) {
        const [waiter] = waiters.splice(idx, 1);
        waiter.resolve(msg);
      } else {
        queue.push(msg);
      }
    });

    ws.on('open', () => {
      resolve({
        ws,
        send: (payload: unknown) =>
          ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload)),
        nextMessage: (predicate?: (msg: SignalingMessage) => boolean) => {
          const queuedIdx = queue.findIndex((m) => !predicate || predicate(m));
          if (queuedIdx >= 0) {
            const [item] = queue.splice(queuedIdx, 1);
            return Promise.resolve(item);
          }
          return new Promise<SignalingMessage>((res, rej) => {
            const timeout = setTimeout(
              () => rej(new Error('Timed out waiting for signaling message')),
              4000
            );
            waiters.push({
              predicate,
              resolve: (m) => {
                clearTimeout(timeout);
                res(m);
              }
            });
          });
        }
      });
    });

    ws.on('error', reject);
  });
}

describe('SignalingServer', () => {
  let httpServer: http.Server;
  let signaling: SignalingServer;
  let wsUrl: string;
  const receivedTranscripts: Array<{ roomId: string; segment: TranscriptSegment }> = [];

  beforeEach(async () => {
    receivedTranscripts.length = 0;
    httpServer = http.createServer();
    signaling = new SignalingServer({
      server: httpServer,
      path: '/ws',
      staleTimeoutMs: 120,
      cleanupIntervalMs: 5000,
      onTranscriptChunk: (roomId, segment) => {
        receivedTranscripts.push({ roomId, segment });
      }
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind port');
    wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
  });

  afterEach(async () => {
    await signaling.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('synchronizes room-state, forwards SDP offer/answer & ICE candidates, and broadcasts transcripts', async () => {
    const alice = await createClient(wsUrl);
    const bob = await createClient(wsUrl);

    alice.send({
      type: 'join',
      roomId: 'eng-room',
      peerId: 'alice',
      displayName: 'Alice'
    });
    const aliceState = await alice.nextMessage((m) => m.type === 'room-state');
    expect(aliceState.type).toBe('room-state');
    if (aliceState.type === 'room-state') {
      expect(aliceState.peers).toHaveLength(1);
    }

    bob.send({
      type: 'join',
      roomId: 'eng-room',
      peerId: 'bob',
      displayName: 'Bob'
    });

    const [bobState, peerJoined] = await Promise.all([
      bob.nextMessage((m) => m.type === 'room-state'),
      alice.nextMessage((m) => m.type === 'peer-joined')
    ]);

    expect(bobState.type === 'room-state' && bobState.peers.length).toBe(2);
    expect(peerJoined.type === 'peer-joined' && peerJoined.peer.peerId).toBe('bob');

    // SDP Offer Alice -> Bob
    alice.send({
      type: 'offer',
      roomId: 'eng-room',
      fromPeerId: 'alice',
      targetPeerId: 'bob',
      sdp: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF' }
    });
    const offerMsg = await bob.nextMessage((m) => m.type === 'offer');
    expect(offerMsg.type === 'offer' && offerMsg.fromPeerId).toBe('alice');

    // SDP Answer Bob -> Alice
    bob.send({
      type: 'answer',
      roomId: 'eng-room',
      fromPeerId: 'bob',
      targetPeerId: 'alice',
      sdp: { type: 'answer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF' }
    });
    const answerMsg = await alice.nextMessage((m) => m.type === 'answer');
    expect(answerMsg.type === 'answer' && answerMsg.fromPeerId).toBe('bob');

    // ICE Candidate Alice -> Bob
    alice.send({
      type: 'ice-candidate',
      roomId: 'eng-room',
      fromPeerId: 'alice',
      targetPeerId: 'bob',
      candidate: { candidate: 'candidate:1 1 UDP 2122252543 192.168.1.5 54400 typ host' }
    });
    const iceMsg = await bob.nextMessage((m) => m.type === 'ice-candidate');
    expect(iceMsg.type === 'ice-candidate' && iceMsg.candidate.candidate).toContain('typ host');

    // Transcript chunk broadcast + server hook
    alice.send({
      type: 'transcript-chunk',
      roomId: 'eng-room',
      segment: {
        id: 'seg-ws-1',
        meetingId: 'eng-room',
        speaker: 'Alice',
        text: 'We decided to enable simulcast.',
        timestamp: new Date().toISOString()
      }
    });
    const chunkMsg = await bob.nextMessage((m) => m.type === 'transcript-chunk');
    expect(chunkMsg.type === 'transcript-chunk' && chunkMsg.segment.id).toBe('seg-ws-1');
    expect(receivedTranscripts).toHaveLength(1);

    // Clean disconnect notifies remaining peer
    bob.ws.close();
    const leftMsg = await alice.nextMessage((m) => m.type === 'peer-left');
    expect(leftMsg.type === 'peer-left' && leftMsg.peerId).toBe('bob');

    alice.ws.close();
  });

  it('returns structured errors on invalid JSON and prunes stale peers automatically', async () => {
    const client = await createClient(wsUrl);
    client.send('{bad-json');
    const errMsg = await client.nextMessage((m) => m.type === 'error');
    expect(errMsg.type === 'error' && errMsg.code).toBe('INVALID_JSON');

    client.send({
      type: 'join',
      roomId: 'stale-room',
      peerId: 'stale-peer',
      displayName: 'Ghost'
    });
    await client.nextMessage((m) => m.type === 'room-state');
    expect(signaling.getRoomPeers('stale-room')).toHaveLength(1);

    // Simulate time past staleTimeoutMs (120ms)
    const pruned = signaling.pruneStalePeers(Date.now() + 500);
    expect(pruned).toContain('stale-peer');
    expect(signaling.getRoomPeers('stale-room')).toHaveLength(0);

    client.ws.close();
  });

  it('handles ping/pong keep-alives, media-state sync, and missing target peer errors', async () => {
    const alice = await createClient(wsUrl);
    const bob = await createClient(wsUrl);

    alice.send({ type: 'ping', timestamp: 12345 });
    const pong = await alice.nextMessage((m) => m.type === 'pong');
    expect(pong.type).toBe('pong');

    alice.send({ type: 'join', roomId: 'media-room', peerId: 'a1', displayName: 'Alice' });
    await alice.nextMessage((m) => m.type === 'room-state');

    bob.send({ type: 'join', roomId: 'media-room', peerId: 'b1', displayName: 'Bob' });
    await Promise.all([
      bob.nextMessage((m) => m.type === 'room-state'),
      alice.nextMessage((m) => m.type === 'peer-joined')
    ]);

    alice.send({
      type: 'media-state',
      roomId: 'media-room',
      peerId: 'a1',
      mediaState: { audioEnabled: false, videoEnabled: true, screenSharing: false }
    });
    const mediaMsg = await bob.nextMessage((m) => m.type === 'media-state');
    expect(mediaMsg.type === 'media-state' && mediaMsg.mediaState.audioEnabled).toBe(false);

    alice.send({
      type: 'offer',
      roomId: 'media-room',
      fromPeerId: 'a1',
      targetPeerId: 'non-existent',
      sdp: { type: 'offer', sdp: 'v=0' }
    });
    const missingErr = await alice.nextMessage((m) => m.type === 'error');
    expect(missingErr.type === 'error' && missingErr.code).toBe('TARGET_PEER_NOT_FOUND');

    alice.ws.close();
    bob.ws.close();
  });
});
