import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalIntelligenceEngine, type TranscriptSegment } from '@voxtrace/shared';
import { MeetingStore } from '../server/src/store.js';

describe('MeetingStore (node:sqlite)', () => {
  let store: MeetingStore;
  const engine = new LocalIntelligenceEngine();

  beforeEach(() => {
    store = new MeetingStore(':memory:');
  });

  afterEach(() => {
    store.close();
  });

  it('persists meetings, transcripts, insights, and preserves toggled action status', () => {
    store.ensureMeeting('room-alpha', 'room-alpha', 'Alpha Architecture Sync');

    const segs: TranscriptSegment[] = [
      {
        id: 't1',
        meetingId: 'room-alpha',
        speaker: 'Kıvanç',
        text: 'We decided to adopt SQLite WAL mode because it ensures durable concurrent reads.',
        timestamp: '2026-05-01T10:00:00.000Z'
      },
      {
        id: 't2',
        meetingId: 'room-alpha',
        speaker: 'Elena',
        text: "I'll run the 2x concurrency benchmark by Friday.",
        timestamp: '2026-05-01T10:01:00.000Z'
      },
      {
        id: 't3',
        meetingId: 'room-alpha',
        speaker: 'Marcus',
        text: 'There is a high risk of memory leak if stale WebRTC peers are not cleaned up.',
        timestamp: '2026-05-01T10:02:00.000Z'
      }
    ];

    for (const s of segs) {
      store.addTranscriptSegment('room-alpha', s);
    }

    const insight = engine.analyze(segs, {
      meetingId: 'room-alpha',
      title: 'Alpha Architecture Sync'
    });
    const saved = store.saveInsight('room-alpha', insight);

    expect(saved.transcripts).toHaveLength(3);
    expect(saved.insight.decisions).toHaveLength(1);
    expect(saved.insight.actionItems).toHaveLength(1);
    expect(saved.insight.risks).toHaveLength(1);

    const actionId = saved.insight.actionItems[0].id;
    const toggled = store.toggleActionItemStatus('room-alpha', actionId, 'done');
    expect(toggled?.status).toBe('done');

    // Re-saving insight preserves the completed status
    const resaved = store.saveInsight('room-alpha', insight);
    expect(resaved.insight.actionItems[0].status).toBe('done');

    const summaries = store.listMeetings();
    expect(summaries).toHaveLength(1);
    expect(summaries[0].decisionCount).toBe(1);
    expect(summaries[0].actionItemCount).toBe(1);
    expect(summaries[0].riskCount).toBe(1);
  });

  it('supports cross-meeting full-text search across decisions, actions, risks, and transcripts', () => {
    const segsA: TranscriptSegment[] = [
      {
        id: 'a1',
        meetingId: 'm-1',
        speaker: 'Elena',
        text: 'We decided to deploy Frankfurt TURN relays. Elena will configure packet loss alerts by Thursday.',
        timestamp: '2026-05-01T09:00:00.000Z'
      }
    ];
    const segsB: TranscriptSegment[] = [
      {
        id: 'b1',
        meetingId: 'm-2',
        speaker: 'Priya',
        text: 'There is a critical security blocker waiting on SOC2 encryption key rotation audit.',
        timestamp: '2026-05-02T09:00:00.000Z'
      }
    ];

    for (const s of segsA) store.addTranscriptSegment('m-1', s, 'Media Networking');
    store.saveInsight('m-1', engine.analyze(segsA, { meetingId: 'm-1', title: 'Media Networking' }));

    for (const s of segsB) store.addTranscriptSegment('m-2', s, 'Security Readiness');
    store.saveInsight(
      'm-2',
      engine.analyze(segsB, { meetingId: 'm-2', title: 'Security Readiness' })
    );

    const turnHits = store.search('Frankfurt');
    expect(turnHits.length).toBeGreaterThanOrEqual(2);
    expect(turnHits.every((h) => h.meetingId === 'm-1')).toBe(true);

    const socHits = store.search('SOC2');
    expect(socHits.length).toBeGreaterThanOrEqual(1);
    expect(socHits.some((h) => h.type === 'risk' && h.meetingId === 'm-2')).toBe(true);

    // Special characters must not throw FTS syntax errors
    expect(() => store.search('TURN/TLS (p95) "test"*')).not.toThrow();
  });

  it('exports structured Markdown meeting minutes', () => {
    const segs: TranscriptSegment[] = [
      {
        id: 'e1',
        meetingId: 'm-export',
        speaker: 'Kıvanç',
        text: 'We approved the dual-mode SSE pipeline. I will ship the canary PR by Monday.',
        timestamp: '2026-05-03T11:00:00.000Z'
      }
    ];
    store.addTranscriptSegment('m-export', segs[0], 'Canary Launch');
    store.saveInsight(
      'm-export',
      engine.analyze(segs, { meetingId: 'm-export', title: 'Canary Launch' })
    );

    const md = store.exportMarkdown('m-export');
    expect(md).not.toBeNull();
    expect(md).toContain('# Canary Launch');
    expect(md).toContain('## Executive Summary');
    expect(md).toContain('## Decisions (1)');
    expect(md).toContain('## Action Items (1)');
    expect(md).toContain('- [ ]');
    expect(md).toContain('## Timestamped Transcript (1 turns)');
  });
});
