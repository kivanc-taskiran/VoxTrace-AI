import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ARCHITECTURE_REVIEW_DEMO_SCRIPT,
  ARCHITECTURE_REVIEW_DEMO_TITLE,
  LocalIntelligenceEngine,
  formatMeetingMarkdown,
  type ActionStatus,
  type EngineMode,
  type MeetingInsight,
  type MeetingRecord,
  type MeetingSummaryRow,
  type SSEIntelligenceEvent,
  type SearchResult,
  type TranscriptSegment
} from '@voxtrace/shared';

const localEngine = new LocalIntelligenceEngine();

function emptyInsight(meetingId: string, title: string): MeetingInsight {
  return {
    meetingId,
    title,
    executiveSummary:
      'Awaiting live transcript input. Speak into your microphone, add a transcript note, or launch the Architecture Review Demo to stream real-time AI insights.',
    decisions: [],
    actionItems: [],
    risks: [],
    sentiment: { score: 0, label: 'neutral', confidence: 0.5 },
    keyTopics: [],
    engineMode: 'local',
    updatedAt: new Date().toISOString()
  };
}

export function useIntelligenceStream(meetingId: string, initialTitle: string) {
  const [title, setTitle] = useState(initialTitle);
  const [serverOnline, setServerOnline] = useState(false);
  const [serverEngineMode, setServerEngineMode] = useState<EngineMode>('local');
  const [transcripts, setTranscripts] = useState<TranscriptSegment[]>([]);
  const [insight, setInsight] = useState<MeetingInsight>(() =>
    emptyInsight(meetingId, initialTitle)
  );
  const [streamingSummary, setStreamingSummary] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamEventsCount, setStreamEventsCount] = useState(0);
  const [demoRunning, setDemoRunning] = useState(false);
  const [demoProgress, setDemoProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: ARCHITECTURE_REVIEW_DEMO_SCRIPT.length
  });
  const [savedMeetings, setSavedMeetings] = useState<MeetingSummaryRow[]>([]);

  const transcriptsRef = useRef<TranscriptSegment[]>([]);
  transcriptsRef.current = transcripts;
  const actionStatusesRef = useRef<Map<string, ActionStatus>>(new Map());
  const demoAbortRef = useRef<boolean>(false);

  const applySSEEvent = useCallback((event: SSEIntelligenceEvent) => {
    setStreamEventsCount((c) => c + 1);
    switch (event.type) {
      case 'analysis-start': {
        setIsStreaming(true);
        setStreamingSummary('');
        break;
      }
      case 'transcript-ingested': {
        setTranscripts((prev) =>
          prev.some((s) => s.id === event.segment.id) ? prev : [...prev, event.segment]
        );
        break;
      }
      case 'decision': {
        setInsight((prev) => {
          const filtered = prev.decisions.filter((d) => d.id !== event.decision.id);
          return { ...prev, decisions: [...filtered, event.decision] };
        });
        break;
      }
      case 'action-item': {
        setInsight((prev) => {
          const filtered = prev.actionItems.filter((a) => a.id !== event.actionItem.id);
          return { ...prev, actionItems: [...filtered, event.actionItem] };
        });
        break;
      }
      case 'risk': {
        setInsight((prev) => {
          const filtered = prev.risks.filter((r) => r.id !== event.risk.id);
          return { ...prev, risks: [...filtered, event.risk] };
        });
        break;
      }
      case 'sentiment': {
        setInsight((prev) => ({ ...prev, sentiment: event.sentiment }));
        break;
      }
      case 'summary-chunk': {
        setStreamingSummary((prev) => (event.index === 0 ? event.chunk : prev + event.chunk));
        break;
      }
      case 'insight-complete': {
        setInsight(event.insight);
        setStreamingSummary(event.insight.executiveSummary);
        for (const a of event.insight.actionItems) {
          actionStatusesRef.current.set(a.id, a.status);
        }
        setIsStreaming(false);
        break;
      }
      case 'error': {
        setIsStreaming(false);
        break;
      }
      default:
        break;
    }
  }, []);

  const refreshMeetingsList = useCallback(async () => {
    try {
      const res = await fetch('/api/meetings');
      if (!res.ok) return;
      const data = (await res.json()) as { meetings: MeetingSummaryRow[] };
      setSavedMeetings(data.meetings);
    } catch {
      // Offline mode
    }
  }, []);

  // Probe server health & load existing meeting record
  useEffect(() => {
    let cancelled = false;

    async function init() {
      try {
        const healthRes = await fetch('/api/health');
        if (!healthRes.ok) throw new Error('offline');
        const health = (await healthRes.json()) as { engineMode?: EngineMode };
        if (cancelled) return;
        setServerOnline(true);
        setServerEngineMode(health.engineMode === 'llm' ? 'llm' : 'local');

        const meetingRes = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}`);
        if (meetingRes.ok && !cancelled) {
          const record = (await meetingRes.json()) as MeetingRecord;
          setTitle(record.title);
          setTranscripts(record.transcripts);
          setInsight(record.insight);
          setStreamingSummary(record.insight.executiveSummary);
          actionStatusesRef.current = new Map(
            record.insight.actionItems.map((a) => [a.id, a.status])
          );
        } else if (!cancelled) {
          setTranscripts([]);
          setInsight(emptyInsight(meetingId, initialTitle));
          setStreamingSummary('');
        }
        await refreshMeetingsList();
      } catch {
        if (cancelled) return;
        setServerOnline(false);
        setTranscripts([]);
        setInsight(emptyInsight(meetingId, initialTitle));
        setStreamingSummary('');
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [initialTitle, meetingId, refreshMeetingsList]);

  // Subscribe to live room SSE stream when server is online
  useEffect(() => {
    if (!serverOnline) return;
    const es = new EventSource(`/api/meetings/${encodeURIComponent(meetingId)}/events`);
    const eventTypes: Array<SSEIntelligenceEvent['type']> = [
      'analysis-start',
      'transcript-ingested',
      'decision',
      'action-item',
      'risk',
      'sentiment',
      'summary-chunk',
      'insight-complete'
    ];

    const handlers = eventTypes.map((type) => {
      const fn = (evt: MessageEvent) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as SSEIntelligenceEvent;
          applySSEEvent(parsed);
        } catch {
          // Ignore invalid SSE frame
        }
      };
      es.addEventListener(type, fn);
      return { type, fn };
    });

    es.onerror = () => {
      // Keep graceful state if server restarts
    };

    return () => {
      for (const h of handlers) {
        es.removeEventListener(h.type, h.fn);
      }
      es.close();
    };
  }, [applySSEEvent, meetingId, serverOnline]);

  const runOfflineLocalAnalysis = useCallback(
    async (allSegments: TranscriptSegment[], activeTitle: string) => {
      setIsStreaming(true);
      setStreamingSummary('');
      const computed = localEngine.analyze(allSegments, {
        meetingId,
        title: activeTitle,
        existingActionStatuses: actionStatusesRef.current
      });

      const words = computed.executiveSummary.split(/\s+/);
      let acc = '';
      for (let i = 0; i < words.length; i += 8) {
        const piece = words.slice(i, i + 8).join(' ');
        acc = i === 0 ? piece : `${acc} ${piece}`;
        setStreamingSummary(acc);
        await new Promise((r) => setTimeout(r, 20));
      }

      setInsight(computed);
      setIsStreaming(false);
    },
    [meetingId]
  );

  const streamAnalyzeSegments = useCallback(
    async (newSegments: TranscriptSegment[], overrideTitle?: string) => {
      const activeTitle = overrideTitle ?? title;
      const merged = [...transcriptsRef.current];
      for (const seg of newSegments) {
        if (!merged.some((existing) => existing.id === seg.id)) {
          merged.push(seg);
        }
      }
      transcriptsRef.current = merged;
      setTranscripts(merged);

      if (!serverOnline) {
        await runOfflineLocalAnalysis(merged, activeTitle);
        return;
      }

      setIsStreaming(true);
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/analyze/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: activeTitle,
            roomId: meetingId,
            segments: newSegments,
            streamDelayMs: 22
          })
        });

        if (!res.ok || !res.body) {
          throw new Error('SSE stream failed');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((line) => line.startsWith('data:'));
            if (!dataLine) continue;
            try {
              const event = JSON.parse(dataLine.slice(5).trim()) as SSEIntelligenceEvent;
              applySSEEvent(event);
            } catch {
              // Skip partial frame
            }
          }
        }
        await refreshMeetingsList();
      } catch {
        setServerOnline(false);
        await runOfflineLocalAnalysis(merged, activeTitle);
      } finally {
        setIsStreaming(false);
      }
    },
    [applySSEEvent, meetingId, refreshMeetingsList, runOfflineLocalAnalysis, serverOnline, title]
  );

  const addTranscriptAndAnalyze = useCallback(
    async (speaker: string, text: string): Promise<TranscriptSegment> => {
      const segment: TranscriptSegment = {
        id: `seg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        meetingId,
        speaker: speaker.trim() || 'Participant',
        text: text.trim(),
        timestamp: new Date().toISOString(),
        confidence: 0.97
      };
      await streamAnalyzeSegments([segment]);
      return segment;
    },
    [meetingId, streamAnalyzeSegments]
  );

  const ingestRemoteSegment = useCallback(
    async (segment: TranscriptSegment) => {
      if (transcriptsRef.current.some((s) => s.id === segment.id)) return;
      await streamAnalyzeSegments([segment]);
    },
    [streamAnalyzeSegments]
  );

  const toggleActionItem = useCallback(
    async (actionId: string, nextStatus: ActionStatus) => {
      actionStatusesRef.current.set(actionId, nextStatus);
      setInsight((prev) => ({
        ...prev,
        actionItems: prev.actionItems.map((a) =>
          a.id === actionId ? { ...a, status: nextStatus } : a
        )
      }));

      if (serverOnline) {
        try {
          await fetch(
            `/api/meetings/${encodeURIComponent(meetingId)}/actions/${encodeURIComponent(actionId)}`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: nextStatus })
            }
          );
        } catch {
          // Local state already updated optimistically
        }
      }
    },
    [meetingId, serverOnline]
  );

  const runArchitectureDemo = useCallback(
    async (onSegmentBroadcast?: (seg: TranscriptSegment) => void) => {
      if (demoRunning) return;
      demoAbortRef.current = false;
      setDemoRunning(true);
      setTitle(ARCHITECTURE_REVIEW_DEMO_TITLE);
      setDemoProgress({ current: 0, total: ARCHITECTURE_REVIEW_DEMO_SCRIPT.length });

      for (let i = 0; i < ARCHITECTURE_REVIEW_DEMO_SCRIPT.length; i++) {
        if (demoAbortRef.current) break;
        const turn = ARCHITECTURE_REVIEW_DEMO_SCRIPT[i];
        const seg: TranscriptSegment = {
          id: `demo_${meetingId}_${i + 1}`,
          meetingId,
          speaker: turn.speaker,
          text: turn.text,
          timestamp: new Date().toISOString(),
          confidence: 0.99
        };
        onSegmentBroadcast?.(seg);
        setDemoProgress({ current: i + 1, total: ARCHITECTURE_REVIEW_DEMO_SCRIPT.length });
        await streamAnalyzeSegments([seg], ARCHITECTURE_REVIEW_DEMO_TITLE);
        if (i < ARCHITECTURE_REVIEW_DEMO_SCRIPT.length - 1 && !demoAbortRef.current) {
          await new Promise((r) => setTimeout(r, turn.delayMs));
        }
      }

      setDemoRunning(false);
    },
    [demoRunning, meetingId, streamAnalyzeSegments]
  );

  const stopDemo = useCallback(() => {
    demoAbortRef.current = true;
    setDemoRunning(false);
  }, []);

  const searchMemory = useCallback(
    async (query: string): Promise<SearchResult[]> => {
      const q = query.trim();
      if (!q) return [];
      if (serverOnline) {
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
          if (res.ok) {
            const data = (await res.json()) as { results: SearchResult[] };
            return data.results;
          }
        } catch {
          // Fall through to local search
        }
      }

      const lower = q.toLowerCase();
      const results: SearchResult[] = [];
      for (const d of insight.decisions) {
        if (d.summary.toLowerCase().includes(lower) || d.owner.toLowerCase().includes(lower)) {
          results.push({
            type: 'decision',
            meetingId,
            meetingTitle: title,
            id: d.id,
            text: d.summary,
            owner: d.owner,
            metadata: { impact: d.impact },
            createdAt: d.createdAt
          });
        }
      }
      for (const a of insight.actionItems) {
        if (
          a.description.toLowerCase().includes(lower) ||
          a.owner.toLowerCase().includes(lower)
        ) {
          results.push({
            type: 'action-item',
            meetingId,
            meetingTitle: title,
            id: a.id,
            text: a.description,
            owner: a.owner,
            metadata: { priority: a.priority, dueDate: a.dueDate, status: a.status },
            createdAt: a.createdAt
          });
        }
      }
      for (const r of insight.risks) {
        if (
          r.title.toLowerCase().includes(lower) ||
          r.mitigation.toLowerCase().includes(lower)
        ) {
          results.push({
            type: 'risk',
            meetingId,
            meetingTitle: title,
            id: r.id,
            text: `${r.title} — ${r.mitigation}`,
            owner: r.owner,
            metadata: { severity: r.severity },
            createdAt: r.createdAt
          });
        }
      }
      for (const t of transcripts) {
        if (t.text.toLowerCase().includes(lower) || t.speaker.toLowerCase().includes(lower)) {
          results.push({
            type: 'transcript',
            meetingId,
            meetingTitle: title,
            id: t.id,
            text: t.text,
            owner: t.speaker,
            createdAt: t.timestamp
          });
        }
      }
      return results;
    },
    [insight, meetingId, serverOnline, title, transcripts]
  );

  const exportMarkdownMinutes = useCallback(async () => {
    let markdown = '';
    if (serverOnline) {
      try {
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/export`);
        if (res.ok) {
          markdown = await res.text();
        }
      } catch {
        // Fallback to local formatter
      }
    }

    if (!markdown) {
      const participants = Array.from(new Set(transcripts.map((t) => t.speaker)));
      const record: MeetingRecord = {
        id: meetingId,
        roomId: meetingId,
        title,
        createdAt: transcripts[0]?.timestamp ?? new Date().toISOString(),
        updatedAt: insight.updatedAt,
        participants,
        transcripts,
        insight
      };
      markdown = formatMeetingMarkdown(record);
    }

    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voxtrace-${meetingId}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [insight, meetingId, serverOnline, title, transcripts]);

  return {
    title,
    setTitle,
    serverOnline,
    serverEngineMode,
    transcripts,
    insight,
    streamingSummary: streamingSummary || insight.executiveSummary,
    isStreaming,
    streamEventsCount,
    demoRunning,
    demoProgress,
    savedMeetings,
    addTranscriptAndAnalyze,
    ingestRemoteSegment,
    toggleActionItem,
    runArchitectureDemo,
    stopDemo,
    searchMemory,
    exportMarkdownMinutes
  };
}
