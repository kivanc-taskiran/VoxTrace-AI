import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type Response } from 'express';
import type { ActionStatus, SSEIntelligenceEvent, TranscriptSegment } from '@voxtrace/shared';
import { IntelligencePipeline } from './intelligence.js';
import { SignalingServer } from './signaling.js';
import { MeetingStore } from './store.js';

export interface CreateAppOptions {
  dbPath?: string;
  staticDir?: string;
  defaultStreamDelayMs?: number;
  staleTimeoutMs?: number;
  cleanupIntervalMs?: number;
  llmApiKey?: string;
}

export interface VoxTraceServerInstance {
  app: Express;
  server: http.Server;
  store: MeetingStore;
  signaling: SignalingServer;
  intelligence: IntelligencePipeline;
  close: () => Promise<void>;
}

function writeSSE(res: Response, event: SSEIntelligenceEvent): void {
  if (res.writableEnded) return;
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function createApp(options: CreateAppOptions = {}): VoxTraceServerInstance {
  const startedAt = Date.now();
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  const store = new MeetingStore(options.dbPath ?? ':memory:');
  const intelligence = new IntelligencePipeline({
    llmApiKey: options.llmApiKey,
    defaultStreamDelayMs: options.defaultStreamDelayMs ?? 30
  });

  const server = http.createServer(app);
  const openSseResponses = new Set<Response>();
  const signaling = new SignalingServer({
    server,
    path: '/ws',
    staleTimeoutMs: options.staleTimeoutMs,
    cleanupIntervalMs: options.cleanupIntervalMs,
    onRoomJoined: (roomId, peer) => {
      store.ensureMeeting(roomId, roomId);
      store.addParticipant(roomId, peer.displayName);
    },
    onTranscriptChunk: (roomId, segment) => {
      const saved = store.addTranscriptSegment(roomId, segment);
      intelligence.publish(roomId, {
        type: 'transcript-ingested',
        meetingId: roomId,
        segment: saved
      });
    }
  });

  // Health & engine capabilities
  app.get('/api/health', (_req, res) => {
    const rooms = signaling.getRooms();
    const meetings = store.listMeetings();
    res.json({
      status: 'ok',
      service: 'voxtrace-ai',
      engineMode: intelligence.getMode(),
      uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
      activeRooms: rooms.length,
      activePeers: rooms.reduce((sum, r) => sum + r.peerCount, 0),
      totalMeetings: meetings.length
    });
  });

  // Active WebRTC rooms
  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: signaling.getRooms() });
  });

  // List stored meetings
  app.get('/api/meetings', (_req, res) => {
    res.json({ meetings: store.listMeetings() });
  });

  // Create or ensure a meeting
  app.post('/api/meetings', (req, res) => {
    const body = (req.body ?? {}) as { id?: string; roomId?: string; title?: string };
    const id =
      body.id?.trim() ||
      body.roomId?.trim() ||
      `room-${Math.random().toString(36).slice(2, 8)}`;
    const roomId = body.roomId?.trim() || id;
    const title = body.title?.trim() || `Meeting ${roomId}`;
    const record = store.ensureMeeting(id, roomId, title);
    res.status(201).json(record);
  });

  // Get full meeting record
  app.get('/api/meetings/:id', (req, res) => {
    const record = store.getMeeting(req.params.id);
    if (!record) {
      res.status(404).json({ error: `Meeting "${req.params.id}" not found.` });
      return;
    }
    res.json(record);
  });

  // Append a transcript segment
  app.post('/api/meetings/:id/transcripts', (req, res) => {
    const meetingId = req.params.id;
    const body = (req.body ?? {}) as {
      id?: string;
      speaker?: string;
      text?: string;
      timestamp?: string;
      confidence?: number;
      title?: string;
    };

    if (!body.speaker || !body.text || !body.text.trim()) {
      res.status(400).json({ error: 'Both "speaker" and non-empty "text" are required.' });
      return;
    }

    const segment: TranscriptSegment = {
      id: body.id?.trim() || `seg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      meetingId,
      speaker: body.speaker.trim(),
      text: body.text.trim(),
      timestamp: body.timestamp ?? new Date().toISOString(),
      confidence: typeof body.confidence === 'number' ? body.confidence : 0.96
    };

    const saved = store.addTranscriptSegment(meetingId, segment, body.title);
    intelligence.publish(meetingId, {
      type: 'transcript-ingested',
      meetingId,
      segment: saved
    });

    res.status(201).json({ segment: saved });
  });

  // Streaming SSE AI Analysis endpoint
  app.post('/api/meetings/:id/analyze/stream', async (req, res) => {
    const meetingId = req.params.id;
    const body = (req.body ?? {}) as {
      title?: string;
      roomId?: string;
      segments?: Array<Partial<TranscriptSegment>>;
      streamDelayMs?: number;
      forceLocal?: boolean;
    };

    const meeting = store.ensureMeeting(meetingId, body.roomId ?? meetingId, body.title);

    if (Array.isArray(body.segments) && body.segments.length > 0) {
      for (const rawSeg of body.segments) {
        if (!rawSeg.speaker || !rawSeg.text || !rawSeg.text.trim()) continue;
        const segment: TranscriptSegment = {
          id: rawSeg.id?.trim() || `seg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          meetingId,
          speaker: rawSeg.speaker.trim(),
          text: rawSeg.text.trim(),
          timestamp: rawSeg.timestamp ?? new Date().toISOString(),
          confidence: typeof rawSeg.confidence === 'number' ? rawSeg.confidence : 0.96
        };
        const saved = store.addTranscriptSegment(meetingId, segment, body.title);
        intelligence.publish(meetingId, {
          type: 'transcript-ingested',
          meetingId,
          segment: saved
        });
      }
    }

    const updatedMeeting = store.getMeeting(meetingId) ?? meeting;
    const existingActionStatuses = store.getActionStatuses(meetingId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    try {
      const gen = intelligence.streamAnalysis(updatedMeeting.transcripts, {
        meetingId,
        title: body.title ?? updatedMeeting.title,
        existingActionStatuses,
        streamDelayMs: typeof body.streamDelayMs === 'number' ? body.streamDelayMs : undefined,
        forceLocal: body.forceLocal
      });

      while (true) {
        const step = await gen.next();
        if (step.done) {
          store.saveInsight(meetingId, step.value);
          break;
        }
        const event = step.value;
        if (event.type === 'insight-complete') {
          store.saveInsight(meetingId, event.insight);
          const refreshed = store.getMeeting(meetingId);
          const syncedEvent: SSEIntelligenceEvent = refreshed
            ? { type: 'insight-complete', meetingId, insight: refreshed.insight }
            : event;
          writeSSE(res, syncedEvent);
          intelligence.publish(meetingId, syncedEvent);
        } else {
          writeSSE(res, event);
          intelligence.publish(meetingId, event);
        }
      }
    } catch (err) {
      const errorEvent: SSEIntelligenceEvent = {
        type: 'error',
        meetingId,
        message: err instanceof Error ? err.message : 'Streaming analysis failed'
      };
      writeSSE(res, errorEvent);
    } finally {
      res.end();
    }
  });

  // Live SSE Event Stream subscription for a meeting
  app.get('/api/meetings/:id/events', (req, res) => {
    const meetingId = req.params.id;
    store.ensureMeeting(meetingId, meetingId);

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    openSseResponses.add(res);

    writeSSE(res, {
      type: 'heartbeat',
      timestamp: new Date().toISOString()
    });

    const unsubscribe = intelligence.subscribe(meetingId, (event) => {
      writeSSE(res, event);
    });

    const heartbeat = setInterval(() => {
      writeSSE(res, {
        type: 'heartbeat',
        timestamp: new Date().toISOString()
      });
    }, 20_000);
    heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      openSseResponses.delete(res);
      res.end();
    });
  });

  // Toggle action item status
  app.patch('/api/meetings/:id/actions/:actionId', (req, res) => {
    const { id, actionId } = req.params;
    const body = (req.body ?? {}) as { status?: string };
    const status: ActionStatus = body.status === 'done' ? 'done' : 'open';
    const updated = store.toggleActionItemStatus(id, actionId, status);
    if (!updated) {
      res.status(404).json({ error: `Action item "${actionId}" not found in meeting "${id}".` });
      return;
    }
    const record = store.getMeeting(id);
    if (record) {
      intelligence.publish(id, {
        type: 'insight-complete',
        meetingId: id,
        insight: record.insight
      });
    }
    res.json({ actionItem: updated });
  });

  // Export meeting minutes as Markdown
  app.get('/api/meetings/:id/export', (req, res) => {
    const markdown = store.exportMarkdown(req.params.id);
    if (!markdown) {
      res.status(404).json({ error: `Meeting "${req.params.id}" not found.` });
      return;
    }
    const safeId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="voxtrace-${safeId}.md"`);
    res.send(markdown);
  });

  // Cross-meeting Full-Text Search
  app.get('/api/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(100, limitRaw)) : 25;
    const results = store.search(q, limit);
    res.json({ query: q, count: results.length, results });
  });

  // Serve built client static files in production
  if (options.staticDir && fs.existsSync(options.staticDir)) {
    app.use(express.static(options.staticDir));
    app.get(/^(?!\/api\/|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(options.staticDir!, 'index.html'));
    });
  }

  const close = async (): Promise<void> => {
    for (const sseRes of openSseResponses) {
      if (!sseRes.writableEnded) {
        sseRes.end();
      }
    }
    openSseResponses.clear();
    await signaling.close();
    await new Promise<void>((resolve) => {
      if (!server.listening) {
        resolve();
        return;
      }
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
    store.close();
  };

  return { app, server, store, signaling, intelligence, close };
}
