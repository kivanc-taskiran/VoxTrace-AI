import { describe, expect, it } from 'vitest';
import {
  ARCHITECTURE_REVIEW_DEMO_SCRIPT,
  ARCHITECTURE_REVIEW_DEMO_TITLE,
  LocalIntelligenceEngine,
  buildQoSMetrics,
  validateSignalingMessage,
  type TranscriptSegment
} from '@voxtrace/shared';

function makeSegments(
  items: Array<{ speaker: string; text: string }>
): TranscriptSegment[] {
  return items.map((item, idx) => ({
    id: `seg_${idx + 1}`,
    meetingId: 'mtg-intel-1',
    speaker: item.speaker,
    text: item.text,
    timestamp: new Date(Date.UTC(2026, 4, 1, 10, idx, 0)).toISOString()
  }));
}

describe('LocalIntelligenceEngine', () => {
  const engine = new LocalIntelligenceEngine();

  it('extracts decisions with impact level and rationale', () => {
    const segments = makeSegments([
      {
        speaker: 'Kıvanç (Staff Eng)',
        text: 'We decided to standardize on regional TURN/TLS relays because it reduces cellular packet loss by 80%.'
      },
      {
        speaker: 'Priya',
        text: "Let's go with minor button naming updates in the settings panel."
      }
    ]);

    const insight = engine.analyze(segments, {
      meetingId: 'mtg-intel-1',
      title: 'Networking Review'
    });

    expect(insight.decisions.length).toBe(2);
    expect(insight.decisions[0].owner).toBe('Kıvanç');
    expect(insight.decisions[0].impact).toBe('high');
    expect(insight.decisions[0].rationale).toContain('reduces cellular packet loss');
    expect(insight.decisions[1].impact).toBe('low');
  });

  it('extracts action items with speaker/assignee ownership, priority, and due dates', () => {
    const segments = makeSegments([
      {
        speaker: 'Kıvanç (Staff Eng)',
        text: "I'll deploy the Frankfurt TURN cluster and configure automated alerts by Thursday."
      },
      {
        speaker: 'Elena',
        text: 'Marcus will investigate the critical security vulnerability before release.'
      },
      {
        speaker: 'Marcus',
        text: 'Action item: @Priya prepare the compliance checklist by EOD tomorrow.'
      }
    ]);

    const insight = engine.analyze(segments, { meetingId: 'mtg-intel-1' });
    expect(insight.actionItems.length).toBe(3);

    const kivancTask = insight.actionItems.find((a) => a.owner === 'Kıvanç');
    expect(kivancTask).toBeDefined();
    expect(kivancTask?.dueDate.toLowerCase()).toContain('thursday');

    const marcusTask = insight.actionItems.find((a) => a.owner === 'Marcus');
    expect(marcusTask).toBeDefined();
    expect(marcusTask?.priority).toBe('critical');
    expect(marcusTask?.dueDate.toLowerCase()).toContain('before release');

    const priyaTask = insight.actionItems.find((a) => a.owner === 'Priya');
    expect(priyaTask).toBeDefined();
    expect(priyaTask?.priority).toBe('high');
    expect(priyaTask?.dueDate.toLowerCase()).toContain('eod');
  });

  it('extracts risks with severity and contextual mitigations', () => {
    const segments = makeSegments([
      {
        speaker: 'Elena',
        text: 'There is a critical blocker if the upstream LLM provider hits a rate limit during peak standups.'
      },
      {
        speaker: 'Kıvanç',
        text: 'We saw a 3.4% packet loss spike on mobile peers behind symmetric NATs.'
      }
    ]);

    const insight = engine.analyze(segments, { meetingId: 'mtg-intel-1' });
    expect(insight.risks.length).toBe(2);
    expect(insight.risks[0].severity).toBe('critical');
    expect(insight.risks[0].mitigation.toLowerCase()).toContain('localintelligenceengine');
    expect(insight.risks[1].severity).toBe('high');
    expect(insight.risks[1].mitigation.toLowerCase()).toContain('turn');
  });

  it('computes accurate sentiment, topics, and executive summary on full demo script', () => {
    const demoSegments = makeSegments(
      ARCHITECTURE_REVIEW_DEMO_SCRIPT.map((t) => ({ speaker: t.speaker, text: t.text }))
    );

    const insight = engine.analyze(demoSegments, {
      meetingId: 'mtg-demo',
      title: ARCHITECTURE_REVIEW_DEMO_TITLE
    });

    expect(insight.decisions.length).toBeGreaterThanOrEqual(3);
    expect(insight.actionItems.length).toBeGreaterThanOrEqual(4);
    expect(insight.risks.length).toBeGreaterThanOrEqual(3);
    expect(insight.keyTopics.length).toBeGreaterThanOrEqual(3);
    expect(insight.sentiment.score).toBeGreaterThanOrEqual(-1);
    expect(insight.sentiment.score).toBeLessThanOrEqual(1);
    expect(insight.executiveSummary).toContain(ARCHITECTURE_REVIEW_DEMO_TITLE);
    expect(insight.engineMode).toBe('local');
  });

  it('preserves stable IDs and existing action statuses across incremental runs', () => {
    const firstBatch = makeSegments([
      {
        speaker: 'Elena',
        text: "I'll provision the Frankfurt TURN cluster by Thursday."
      }
    ]);
    const pass1 = engine.analyze(firstBatch, { meetingId: 'mtg-inc' });
    const actionId = pass1.actionItems[0].id;

    const statuses = new Map<string, 'open' | 'done'>([[actionId, 'done']]);
    const secondBatch = [
      ...firstBatch,
      {
        id: 'seg_2',
        meetingId: 'mtg-inc',
        speaker: 'Kıvanç',
        text: 'We approved gating GA on SOC2 sign-off.',
        timestamp: new Date().toISOString()
      }
    ];
    const pass2 = engine.analyze(secondBatch, {
      meetingId: 'mtg-inc',
      existingActionStatuses: statuses
    });

    const retained = pass2.actionItems.find((a) => a.id === actionId);
    expect(retained).toBeDefined();
    expect(retained?.status).toBe('done');
  });

  it('computes QoS quality scores and grades accurately', () => {
    const excellent = buildQoSMetrics({
      rttMs: 24,
      packetLossPct: 0.1,
      jitterMs: 4,
      bitrateKbps: 1500,
      iceState: 'connected'
    });
    expect(excellent.qualityGrade).toBe('excellent');
    expect(excellent.qualityScore).toBeGreaterThanOrEqual(90);

    const degraded = buildQoSMetrics({
      rttMs: 320,
      packetLossPct: 5.5,
      jitterMs: 50,
      bitrateKbps: 180,
      iceState: 'connected'
    });
    expect(degraded.qualityGrade).toBe('poor');
    expect(degraded.qualityScore).toBeLessThan(50);

    const failed = buildQoSMetrics({
      rttMs: 20,
      packetLossPct: 0,
      jitterMs: 2,
      bitrateKbps: 0,
      iceState: 'failed'
    });
    expect(failed.qualityGrade).toBe('poor');
    expect(failed.qualityScore).toBe(15);
  });

  it('validates signaling message schemas strictly', () => {
    const validJoin = validateSignalingMessage({
      type: 'join',
      roomId: 'room-1',
      peerId: 'p1',
      displayName: 'Kıvanç'
    });
    expect(validJoin).not.toBeNull();
    expect(validJoin?.type).toBe('join');

    expect(validateSignalingMessage({ type: 'join', roomId: '' })).toBeNull();
    expect(validateSignalingMessage({ type: 'unknown', foo: 'bar' })).toBeNull();
    expect(validateSignalingMessage('not-an-object')).toBeNull();
  });
});
