import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SSEIntelligenceEvent } from '@voxtrace/shared';
import { createApp, type VoxTraceServerInstance } from '../server/src/app.js';

function parseSSEFrames(raw: string): SSEIntelligenceEvent[] {
  const events: SSEIntelligenceEvent[] = [];
  const frames = raw.split('\n\n');
  for (const frame of frames) {
    const dataLine = frame
      .split('\n')
      .find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    events.push(JSON.parse(dataLine.slice(5).trim()) as SSEIntelligenceEvent);
  }
  return events;
}

describe('VoxTrace HTTP & SSE API', () => {
  let instance: VoxTraceServerInstance;
  let baseUrl: string;

  beforeEach(async () => {
    instance = createApp({
      dbPath: ':memory:',
      defaultStreamDelayMs: 0,
      llmApiKey: ''
    });
    await new Promise<void>((resolve) => instance.server.listen(0, '127.0.0.1', resolve));
    const addr = instance.server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await instance.close();
  });

  it('serves health check and meeting creation/retrieval', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; engineMode: string };
    expect(health.status).toBe('ok');
    expect(health.engineMode).toBe('local');

    const createRes = await fetch(`${baseUrl}/api/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q3-review', title: 'Q3 Engineering Sync' })
    });
    expect(createRes.status).toBe(201);

    const getRes = await fetch(`${baseUrl}/api/meetings/q3-review`);
    expect(getRes.status).toBe(200);
    const record = (await getRes.json()) as { id: string; title: string };
    expect(record.title).toBe('Q3 Engineering Sync');
  });

  it('streams structured SSE intelligence events and persists them for search and Markdown export', async () => {
    // Open a live subscriber on GET /api/meetings/:id/events
    const abortCtrl = new AbortController();
    const eventsRes = await fetch(`${baseUrl}/api/meetings/live-room/events`, {
      signal: abortCtrl.signal
    });
    expect(eventsRes.status).toBe(200);
    expect(eventsRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = eventsRes.body!.getReader();
    const decoder = new TextDecoder();
    // Read initial heartbeat
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain('event: heartbeat');

    // Trigger streaming SSE analysis
    const streamRes = await fetch(`${baseUrl}/api/meetings/live-room/analyze/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Live Media Rollout',
        streamDelayMs: 0,
        segments: [
          {
            id: 's1',
            speaker: 'Kıvanç',
            text: 'We decided to deploy regional TURN/TLS relays because it keeps RTT under 65ms.'
          },
          {
            id: 's2',
            speaker: 'Elena',
            text: "I'll provision Frankfurt TURN clusters and wire QoS alerts by Thursday."
          },
          {
            id: 's3',
            speaker: 'Priya',
            text: 'There is a critical security blocker on the SOC2 key rotation audit before GA.'
          }
        ]
      })
    });

    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get('content-type')).toContain('text/event-stream');

    const sseBody = await streamRes.text();
    const events = parseSSEFrames(sseBody);

    expect(events.some((e) => e.type === 'analysis-start')).toBe(true);
    expect(events.some((e) => e.type === 'decision')).toBe(true);
    expect(events.some((e) => e.type === 'action-item')).toBe(true);
    expect(events.some((e) => e.type === 'risk')).toBe(true);
    expect(events.some((e) => e.type === 'sentiment')).toBe(true);
    expect(events.some((e) => e.type === 'summary-chunk')).toBe(true);

    const complete = events.find((e) => e.type === 'insight-complete');
    expect(complete).toBeDefined();

    // Verify live GET /events subscriber received streamed events
    const subChunk = await reader.read();
    const subText = decoder.decode(subChunk.value);
    expect(subText.length).toBeGreaterThan(0);
    abortCtrl.abort();

    // Toggle action item status via PATCH
    const actionEvent = events.find((e) => e.type === 'action-item');
    expect(actionEvent && actionEvent.type === 'action-item').toBe(true);
    if (actionEvent && actionEvent.type === 'action-item') {
      const patchRes = await fetch(
        `${baseUrl}/api/meetings/live-room/actions/${actionEvent.actionItem.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'done' })
        }
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()) as { actionItem: { status: string } };
      expect(patched.actionItem.status).toBe('done');
    }

    // Full-text search endpoint
    const searchRes = await fetch(`${baseUrl}/api/search?q=Frankfurt`);
    expect(searchRes.status).toBe(200);
    const searchData = (await searchRes.json()) as { count: number; results: unknown[] };
    expect(searchData.count).toBeGreaterThanOrEqual(1);

    // Markdown export endpoint
    const exportRes = await fetch(`${baseUrl}/api/meetings/live-room/export`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('content-type')).toContain('text/markdown');
    const markdown = await exportRes.text();
    expect(markdown).toContain('# Live Media Rollout');
    expect(markdown).toContain('- [x]');
    expect(markdown).toContain('SOC2');
  });

  it('validates transcript input, lists rooms, and returns 404 on unknown meetings/actions', async () => {
    const badTranscript = await fetch(`${baseUrl}/api/meetings/err-room/transcripts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ speaker: 'Alice', text: '   ' })
    });
    expect(badTranscript.status).toBe(400);

    const goodTranscript = await fetch(`${baseUrl}/api/meetings/ok-room/transcripts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speaker: 'Kıvanç',
        text: 'We agreed to enable adaptive bitrate caps.'
      })
    });
    expect(goodTranscript.status).toBe(201);

    const roomsRes = await fetch(`${baseUrl}/api/rooms`);
    expect(roomsRes.status).toBe(200);
    const roomsData = (await roomsRes.json()) as { rooms: unknown[] };
    expect(Array.isArray(roomsData.rooms)).toBe(true);

    const missingMeeting = await fetch(`${baseUrl}/api/meetings/does-not-exist`);
    expect(missingMeeting.status).toBe(404);

    const missingExport = await fetch(`${baseUrl}/api/meetings/does-not-exist/export`);
    expect(missingExport.status).toBe(404);

    const missingAction = await fetch(`${baseUrl}/api/meetings/ok-room/actions/no-such-id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' })
    });
    expect(missingAction.status).toBe(404);
  });
});
