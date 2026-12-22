import {
  LocalIntelligenceEngine,
  type EngineMode,
  type MeetingInsight,
  type SSEIntelligenceEvent,
  type TranscriptSegment
} from '@voxtrace/shared';

export interface IntelligencePipelineConfig {
  llmApiKey?: string;
  llmBaseUrl?: string;
  llmModel?: string;
  defaultStreamDelayMs?: number;
}

export interface StreamAnalysisOptions {
  meetingId: string;
  title?: string;
  existingActionStatuses?: Map<string, 'open' | 'done'>;
  streamDelayMs?: number;
  forceLocal?: boolean;
}

type Subscriber = (event: SSEIntelligenceEvent) => void;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class IntelligencePipeline {
  private readonly localEngine = new LocalIntelligenceEngine();
  private readonly llmApiKey: string | undefined;
  private readonly llmBaseUrl: string;
  private readonly llmModel: string;
  private readonly defaultStreamDelayMs: number;
  private readonly subscribers = new Map<string, Set<Subscriber>>();

  constructor(config: IntelligencePipelineConfig = {}) {
    this.llmApiKey = config.llmApiKey ?? process.env.LLM_API_KEY;
    this.llmBaseUrl = (
      config.llmBaseUrl ??
      process.env.LLM_BASE_URL ??
      'https://api.openai.com/v1'
    ).replace(/\/$/, '');
    this.llmModel = config.llmModel ?? process.env.LLM_MODEL ?? 'gpt-4o-mini';
    this.defaultStreamDelayMs = config.defaultStreamDelayMs ?? 30;
  }

  public getMode(): EngineMode {
    return this.llmApiKey && this.llmApiKey.trim().length > 0 ? 'llm' : 'local';
  }

  public subscribe(meetingId: string, listener: Subscriber): () => void {
    let set = this.subscribers.get(meetingId);
    if (!set) {
      set = new Set();
      this.subscribers.set(meetingId, set);
    }
    set.add(listener);
    return () => {
      const current = this.subscribers.get(meetingId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.subscribers.delete(meetingId);
      }
    };
  }

  public publish(meetingId: string, event: SSEIntelligenceEvent): void {
    const set = this.subscribers.get(meetingId);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  public async *streamAnalysis(
    segments: TranscriptSegment[],
    options: StreamAnalysisOptions
  ): AsyncGenerator<SSEIntelligenceEvent, MeetingInsight, void> {
    const delayMs = options.streamDelayMs ?? this.defaultStreamDelayMs;
    const useLlm = !options.forceLocal && this.getMode() === 'llm';

    yield {
      type: 'analysis-start',
      meetingId: options.meetingId,
      engineMode: useLlm ? 'llm' : 'local',
      segmentCount: segments.length,
      timestamp: new Date().toISOString()
    };

    let insight: MeetingInsight | null = null;

    if (useLlm && segments.length > 0) {
      try {
        insight = await this.runOpenAICompatibleExtraction(segments, options);
      } catch {
        // Circuit-breaker failover to deterministic local engine
        insight = null;
      }
    }

    if (!insight) {
      insight = this.localEngine.analyze(segments, {
        meetingId: options.meetingId,
        title: options.title,
        existingActionStatuses: options.existingActionStatuses
      });
    }

    for (const decision of insight.decisions) {
      await sleep(delayMs);
      yield {
        type: 'decision',
        meetingId: options.meetingId,
        decision
      };
    }

    for (const actionItem of insight.actionItems) {
      await sleep(delayMs);
      yield {
        type: 'action-item',
        meetingId: options.meetingId,
        actionItem
      };
    }

    for (const risk of insight.risks) {
      await sleep(delayMs);
      yield {
        type: 'risk',
        meetingId: options.meetingId,
        risk
      };
    }

    await sleep(delayMs);
    yield {
      type: 'sentiment',
      meetingId: options.meetingId,
      sentiment: insight.sentiment
    };

    // Stream executive summary in crisp token chunks
    const words = insight.executiveSummary.split(/\s+/).filter(Boolean);
    const chunkSize = 6;
    for (let i = 0; i < words.length; i += chunkSize) {
      await sleep(Math.min(delayMs, 25));
      const slice = words.slice(i, i + chunkSize).join(' ');
      yield {
        type: 'summary-chunk',
        meetingId: options.meetingId,
        chunk: i === 0 ? slice : ` ${slice}`,
        index: Math.floor(i / chunkSize)
      };
    }

    yield {
      type: 'insight-complete',
      meetingId: options.meetingId,
      insight
    };

    return insight;
  }

  private async runOpenAICompatibleExtraction(
    segments: TranscriptSegment[],
    options: StreamAnalysisOptions
  ): Promise<MeetingInsight> {
    const transcriptText = segments
      .map((s) => `[${s.timestamp}] ${s.speaker}: ${s.text}`)
      .join('\n');

    const systemPrompt = [
      'You are VoxTrace-AI, a real-time engineering meeting intelligence extractor.',
      'Return ONLY valid JSON matching this schema:',
      '{',
      '  "executiveSummary": string,',
      '  "keyTopics": string[],',
      '  "sentiment": { "score": number (-1..1), "label": "positive"|"neutral"|"cautious"|"tense", "confidence": number (0..1) },',
      '  "decisions": [{ "summary": string, "owner": string, "impact": "high"|"medium"|"low", "rationale": string }],',
      '  "actionItems": [{ "description": string, "owner": string, "priority": "critical"|"high"|"medium"|"low", "dueDate": string }],',
      '  "risks": [{ "title": string, "severity": "critical"|"high"|"medium"|"low", "mitigation": string, "owner": string }]',
      '}'
    ].join('\n');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18_000);

    try {
      const response = await fetch(`${this.llmBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.llmApiKey}`
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.llmModel,
          temperature: 0.1,
          stream: true,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `Meeting: ${options.title ?? options.meetingId}\n\n${transcriptText}` }
          ]
        })
      });

      if (!response.ok || !response.body) {
        throw new Error(`LLM upstream failed with status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let content = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) content += delta;
          } catch {
            // Skip partial chunk
          }
        }
      }

      const parsed = JSON.parse(content) as Partial<MeetingInsight>;
      const now = new Date().toISOString();
      const localBaseline = this.localEngine.analyze(segments, {
        meetingId: options.meetingId,
        title: options.title,
        existingActionStatuses: options.existingActionStatuses
      });

      return {
        meetingId: options.meetingId,
        title: options.title?.trim() || localBaseline.title,
        executiveSummary: parsed.executiveSummary || localBaseline.executiveSummary,
        keyTopics: Array.isArray(parsed.keyTopics) ? parsed.keyTopics : localBaseline.keyTopics,
        sentiment: parsed.sentiment ?? localBaseline.sentiment,
        decisions: Array.isArray(parsed.decisions)
          ? parsed.decisions.map((d, idx) => ({
              id: `dec_llm_${idx}_${Date.now()}`,
              meetingId: options.meetingId,
              summary: d.summary,
              owner: d.owner || 'Team',
              impact: d.impact || 'medium',
              rationale: d.rationale,
              createdAt: now
            }))
          : localBaseline.decisions,
        actionItems: Array.isArray(parsed.actionItems)
          ? parsed.actionItems.map((a, idx) => {
              const id = `act_llm_${idx}_${a.owner?.toLowerCase() ?? 'team'}`;
              return {
                id,
                meetingId: options.meetingId,
                description: a.description,
                owner: a.owner || 'Unassigned',
                priority: a.priority || 'medium',
                dueDate: a.dueDate || 'This Sprint',
                status: options.existingActionStatuses?.get(id) ?? 'open',
                createdAt: now
              };
            })
          : localBaseline.actionItems,
        risks: Array.isArray(parsed.risks)
          ? parsed.risks.map((r, idx) => ({
              id: `rsk_llm_${idx}_${Date.now()}`,
              meetingId: options.meetingId,
              title: r.title,
              severity: r.severity || 'medium',
              mitigation: r.mitigation || 'Track mitigation in engineering triage.',
              owner: r.owner,
              createdAt: now
            }))
          : localBaseline.risks,
        engineMode: 'llm',
        updatedAt: now
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}
