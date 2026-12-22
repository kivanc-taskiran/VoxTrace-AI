import type {
  ActionItem,
  Decision,
  ImpactLevel,
  MeetingInsight,
  PriorityLevel,
  RiskItem,
  SentimentLabel,
  SentimentSummary,
  SeverityLevel,
  TranscriptSegment
} from './types.js';

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function cleanSpeakerName(raw: string): string {
  return raw.replace(/\s*\([^)]*\)\s*/g, '').trim() || raw.trim();
}

function normalizeClause(text: string): string {
  return text
    .replace(/^(well|so|okay|alright|actually|basically|right|yeah|yes),?\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her',
  'was', 'one', 'our', 'out', 'has', 'his', 'how', 'its', 'may', 'new', 'now',
  'old', 'see', 'two', 'way', 'who', 'did', 'get', 'let', 'put', 'say', 'she',
  'too', 'use', 'will', 'that', 'from', 'have', 'been', 'into', 'more', 'than',
  'them', 'then', 'what', 'when', 'your', 'only', 'over', 'such', 'take', 'here',
  'even', 'most', 'much', 'must', 'both', 'each', 'need', 'saw', 'still', 'last',
  'about', 'after', 'again', 'agreed', 'almost', 'already', 'also', 'always',
  'around', 'because', 'before', 'being', 'between', 'build', 'could', 'decided',
  'doing', 'during', 'every', 'first', 'going', 'great', 'having', 'hello',
  'issue', 'items', 'just', 'keep', 'know', 'later', 'looks', 'make', 'maybe',
  'meeting', 'might', 'needs', 'next', 'other', 'people', 'please', 'point',
  'pretty', 'quick', 'really', 'right', 'risks', 'should', 'since', 'small',
  'some', 'start', 'sure', 'table', 'thank', 'thanks', 'their', 'there',
  'these', 'they', 'thing', 'things', 'think', 'this', 'those', 'three', 'today',
  'tomorrow', 'under', 'until', 'using', 'very', 'want', 'week', 'weeks', 'where',
  'which', 'while', 'with', 'within', 'without', 'would', 'yesterday', 'friday',
  'monday', 'tuesday', 'wednesday', 'thursday', 'saturday', 'sunday', 'team',
  'everyone', 'update', 'good', 'work', 'working', 'approved', 'goal'
]);

const DECISION_PATTERNS: RegExp[] = [
  /\b(we\s+decided|we(?:'ve|\s+have)\s+decided|final\s+decision\s+is|decision\s+is\s+to)\b/i,
  /\b(let(?:'s|\s+us)\s+(?:go\s+with|adopt|standardize\s+on|lock\s+in|ship|move\s+forward\s+with|stick\s+with))\b/i,
  /\b(we\s+(?:agreed|agree|approved|resolved|confirmed|aligned))\b/i,
  /\b(we(?:'re|\s+are)\s+(?:standardizing\s+on|moving\s+forward\s+with|adopting|going\s+with))\b/i,
  /\b(we\s+will\s+(?:adopt|use|migrate\s+to|deploy|enforce|standardize\s+on|keep))\b/i,
  /\b(consensus\s+is|greenlit|officially\s+approved|approved\s+the)\b/i
];

const ACTION_VERBS =
  '(?:take|own|handle|prepare|create|write|update|deploy|configure|run|benchmark|set\\s+up|investigate|fix|review|publish|draft|audit|implement|build|migrate|open|share|schedule|coordinate|follow\\s+up|provision|ship|wire|finalize|deliver|complete|enable|test|monitor|validate|integrate|document|patch|verify|lead|roll\\s+out)';

const ACTION_PATTERNS: RegExp[] = [
  new RegExp(`\\b(?:i'll|i\\s+will)\\s+${ACTION_VERBS}\\b`, 'i'),
  new RegExp(`\\b(?:can\\s+you|could\\s+you|please)\\s+${ACTION_VERBS}\\b`, 'i'),
  new RegExp(
    `\\b(?:action\\s+item|todo|to-do|follow[\\s-]up|assign(?:ed)?\\s+to|needs\\s+to|will\\s+${ACTION_VERBS})\\b`,
    'i'
  ),
  /@[\p{L}\p{N}_-]+/u
];

const RISK_PATTERNS: RegExp[] = [
  /\b(risk|blocker|blocked\s+by|blocking|bottleneck|single\s+point\s+of\s+failure|spof)\b/i,
  /\b(concern(?:ed)?\s+(?:about|that)|worried\s+about|might\s+(?:slip|delay|fail|break|degrade|drop))\b/i,
  /\b(packet\s+loss|latency\s+spike|outage|downtime|regression|vulnerability|security\s+gap|compliance\s+issue|rate\s+limit|memory\s+leak|budget\s+overrun|timeout)\b/i,
  /\b(dependency\s+on|missing\s+(?:approval|audit|credentials|capacity)|not\s+ready\s+in\s+time)\b/i
];

const DUE_DATE_PATTERNS: RegExp[] = [
  /\b(by\s+(?:eod|end\s+of\s+day|end\s+of\s+week|eow|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next\s+(?:monday|tuesday|wednesday|thursday|friday|week|sprint)|q[1-4](?:\s+\d{4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{4}-\d{2}-\d{2}))\b/i,
  /\b(before\s+(?:monday|tuesday|wednesday|thursday|friday|release|launch|production|rollout|code\s+freeze|demo|tomorrow|end\s+of\s+week))\b/i,
  /\b(within\s+\d+\s+(?:hours?|days?|weeks?))\b/i,
  /\b(by\s+the\s+end\s+of\s+(?:the\s+)?(?:day|week|sprint|month|quarter))\b/i,
  /\b(tomorrow|today|this\s+afternoon|this\s+friday|this\s+sprint|next\s+sprint|next\s+week)\b/i
];

const POSITIVE_WORDS = [
  'great', 'excellent', 'solid', 'aligned', 'approved', 'greenlit', 'confident',
  'improved', 'faster', 'clean', 'stable', 'resolved', 'ready', 'shipped',
  'smooth', 'win', 'consensus', 'awesome', 'strong', 'healthy', 'zero', 'reduced'
];

const NEGATIVE_WORDS = [
  'blocker', 'blocked', 'risk', 'critical', 'outage', 'fail', 'failed', 'failure',
  'concern', 'worried', 'slip', 'delay', 'delayed', 'spike', 'loss', 'degraded',
  'broken', 'regression', 'vulnerability', 'urgent', 'incident', 'bottleneck', 'missing'
];

export interface AnalyzeOptions {
  meetingId: string;
  title?: string;
  existingActionStatuses?: Map<string, 'open' | 'done'>;
}

export class LocalIntelligenceEngine {
  public analyze(segments: TranscriptSegment[], options: AnalyzeOptions): MeetingInsight {
    const { meetingId, existingActionStatuses } = options;
    const title = options.title?.trim() || `Meeting ${meetingId}`;
    const now = new Date().toISOString();

    const participants = Array.from(
      new Set(segments.map((s) => s.speaker.trim()).filter(Boolean))
    );
    const knownFirstNames = participants.map((p) => cleanSpeakerName(p).split(/\s+/)[0]);

    const decisionsMap = new Map<string, Decision>();
    const actionsMap = new Map<string, ActionItem>();
    const risksMap = new Map<string, RiskItem>();

    for (const segment of segments) {
      const sentences = splitSentences(segment.text);
      const speakerShort = cleanSpeakerName(segment.speaker);

      for (const sentence of sentences) {
        const cleaned = normalizeClause(sentence);
        if (cleaned.length < 12) continue;

        if (this.isDecision(cleaned)) {
          const decision = this.extractDecision(meetingId, cleaned, speakerShort, segment);
          decisionsMap.set(decision.id, decision);
        }

        if (this.isActionItem(cleaned)) {
          const action = this.extractActionItem(
            meetingId,
            cleaned,
            speakerShort,
            knownFirstNames,
            participants,
            segment,
            existingActionStatuses
          );
          if (action) {
            actionsMap.set(action.id, action);
          }
        }

        if (this.isRisk(cleaned)) {
          const risk = this.extractRisk(meetingId, cleaned, speakerShort, segment);
          risksMap.set(risk.id, risk);
        }
      }
    }

    const decisions = Array.from(decisionsMap.values());
    const actionItems = Array.from(actionsMap.values());
    const risks = Array.from(risksMap.values());
    const sentiment = this.computeSentiment(segments, risks.length, decisions.length);
    const keyTopics = this.extractKeyTopics(segments);
    const executiveSummary = this.buildExecutiveSummary({
      title,
      participants,
      segments,
      decisions,
      actionItems,
      risks,
      keyTopics,
      sentiment
    });

    return {
      meetingId,
      title,
      executiveSummary,
      decisions,
      actionItems,
      risks,
      sentiment,
      keyTopics,
      engineMode: 'local',
      updatedAt: now
    };
  }

  private isDecision(sentence: string): boolean {
    return DECISION_PATTERNS.some((p) => p.test(sentence));
  }

  private isActionItem(sentence: string): boolean {
    return ACTION_PATTERNS.some((p) => p.test(sentence));
  }

  private isRisk(sentence: string): boolean {
    return RISK_PATTERNS.some((p) => p.test(sentence));
  }

  private extractDecision(
    meetingId: string,
    sentence: string,
    speaker: string,
    segment: TranscriptSegment
  ): Decision {
    const rationaleMatch = sentence.match(/\b(?:because|since|so\s+that|as\s+it)\s+([^.!?]+)/i);
    const rationale = rationaleMatch ? rationaleMatch[1].trim() : undefined;

    const summary = sentence
      .replace(/\s*,?\s*\b(?:because|since|so\s+that)\b.*$/i, '')
      .replace(/\.+$/, '')
      .trim();

    let impact: ImpactLevel = 'medium';
    if (
      /\b(architecture|production|sfu|webrtc|migration|security|sla|budget|database|infra|encryption|pipeline|standardize|region|failover|protocol)\b/i.test(
        sentence
      )
    ) {
      impact = 'high';
    } else if (/\b(ui|label|color|naming|docs|minor|formatting)\b/i.test(sentence)) {
      impact = 'low';
    }

    const id = `dec_${stableHash(`${meetingId}:${summary.toLowerCase()}`)}`;
    return {
      id,
      meetingId,
      summary: summary || sentence,
      owner: speaker,
      impact,
      rationale,
      sourceSegmentId: segment.id,
      createdAt: segment.timestamp
    };
  }

  private extractActionItem(
    meetingId: string,
    sentence: string,
    speaker: string,
    knownFirstNames: string[],
    participants: string[],
    segment: TranscriptSegment,
    existingStatuses?: Map<string, 'open' | 'done'>
  ): ActionItem | null {
    // Avoid turning pure general "we will adopt X" decisions without a concrete task owner into duplicate actions
    if (
      /\bwe\s+will\s+(?:adopt|standardize\s+on|keep)\b/i.test(sentence) &&
      !/\b(by|before|within|tomorrow|friday|monday|eod|action\s+item|assign|i'll|i\s+will)\b/i.test(
        sentence
      )
    ) {
      return null;
    }

    const owner = this.inferOwner(sentence, speaker, knownFirstNames, participants);
    const dueDate = this.inferDueDate(sentence);
    const priority = this.inferPriority(sentence, dueDate);

    const description = sentence
      .replace(/^action\s+item\s*:\s*/i, '')
      .replace(/\.+$/, '')
      .trim();

    const id = `act_${stableHash(`${meetingId}:${owner.toLowerCase()}:${description.toLowerCase()}`)}`;
    const status = existingStatuses?.get(id) ?? 'open';

    return {
      id,
      meetingId,
      description,
      owner,
      priority,
      dueDate,
      status,
      sourceSegmentId: segment.id,
      createdAt: segment.timestamp
    };
  }

  private inferOwner(
    sentence: string,
    speaker: string,
    knownFirstNames: string[],
    participants: string[]
  ): string {
    // 1. @mention
    const mentionMatch = sentence.match(/@([\p{L}\p{N}_-]+)/u);
    if (mentionMatch) {
      return this.matchParticipant(mentionMatch[1], participants);
    }

    // 2. First-person commitment ("I'll ...", "I will ...") -> current speaker
    if (/\b(?:i'll|i\s+will)\b/i.test(sentence)) {
      return speaker;
    }

    // 3. Explicit assignment ("assign to X", "X will ...", "X needs to ...", "X, can you ...")
    const assignToMatch = sentence.match(/\bassign(?:ed)?\s+to\s+([\p{L}][\p{L}\p{N}_-]*)/iu);
    if (assignToMatch) {
      return this.matchParticipant(assignToMatch[1], participants);
    }

    const directAddressMatch = sentence.match(
      /^([\p{L}][\p{L}\p{N}_-]*),?\s+(?:can\s+you|could\s+you|please|will\s+|needs\s+to)/iu
    );
    if (directAddressMatch && !/^(we|team|someone|everyone|please|can|could)$/i.test(directAddressMatch[1])) {
      return this.matchParticipant(directAddressMatch[1], participants);
    }

    const namedVerbMatch = sentence.match(
      /\b([\p{L}][\p{L}-]{1,24})\s+(?:will|to|needs\s+to)\s+(?:own|lead|take|handle|deliver|complete|finalize|implement|deploy|audit|benchmark|update|patch|configure|draft|run|verify|prepare|investigate|fix|set\s+up|create|write|share|publish)\b/iu
    );
    if (
      namedVerbMatch &&
      !/^(we|they|it|this|that|team|system|pipeline|server|client|service|everyone|someone)$/i.test(
        namedVerbMatch[1]
      )
    ) {
      return this.matchParticipant(namedVerbMatch[1], participants);
    }

    // 4. Match any known participant first name appearing in the sentence
    for (let i = 0; i < knownFirstNames.length; i++) {
      const first = knownFirstNames[i];
      if (first.length < 2) continue;
      const escaped = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      if (regex.test(sentence)) {
        return cleanSpeakerName(participants[i]);
      }
    }

    return speaker;
  }

  private matchParticipant(candidate: string, participants: string[]): string {
    const lower = candidate.toLowerCase();
    for (const p of participants) {
      const clean = cleanSpeakerName(p);
      if (clean.toLowerCase() === lower || clean.toLowerCase().startsWith(lower)) {
        return clean;
      }
    }
    return candidate.charAt(0).toUpperCase() + candidate.slice(1);
  }

  private inferDueDate(sentence: string): string {
    for (const pattern of DUE_DATE_PATTERNS) {
      const match = sentence.match(pattern);
      if (match) {
        const raw = match[1].trim();
        return raw.charAt(0).toUpperCase() + raw.slice(1);
      }
    }
    return 'This Sprint';
  }

  private inferPriority(sentence: string, dueDate: string): PriorityLevel {
    if (
      /\b(p0|critical|blocker|outage|security|vulnerability|incident|immediately|production\s+down)\b/i.test(
        sentence
      )
    ) {
      return 'critical';
    }
    if (
      /\b(p1|urgent|asap|high\s+priority|before\s+launch|before\s+release|eod|end\s+of\s+day|tomorrow|within\s+24\s+hours)\b/i.test(
        sentence
      ) ||
      /\b(eod|tomorrow|today)\b/i.test(dueDate)
    ) {
      return 'high';
    }
    if (/\b(p3|low\s+priority|nice\s+to\s+have|backlog|eventually|later)\b/i.test(sentence)) {
      return 'low';
    }
    return 'medium';
  }

  private extractRisk(
    meetingId: string,
    sentence: string,
    speaker: string,
    segment: TranscriptSegment
  ): RiskItem {
    let severity: SeverityLevel = 'medium';
    if (
      /\b(critical|blocker|blocked\s+by|outage|security\s+gap|vulnerability|single\s+point\s+of\s+failure|production\s+failure|p0)\b/i.test(
        sentence
      )
    ) {
      severity = 'critical';
    } else if (
      /\b(high\s+risk|packet\s+loss|latency\s+spike|bottleneck|might\s+slip|regression|rate\s+limit|memory\s+leak|compliance)\b/i.test(
        sentence
      )
    ) {
      severity = 'high';
    } else if (/\b(minor|low\s+risk|slight)\b/i.test(sentence)) {
      severity = 'low';
    }

    const explicitMitigation = sentence.match(
      /\b(?:mitigate\s+by|fallback\s+is|workaround\s+is|we\s+can\s+mitigate\s+this\s+by)\s+([^.!?]+)/i
    );

    const mitigation = explicitMitigation
      ? explicitMitigation[1].trim()
      : this.suggestMitigation(sentence);

    const title = sentence.replace(/\.+$/, '').trim();
    const id = `rsk_${stableHash(`${meetingId}:${title.toLowerCase()}`)}`;

    return {
      id,
      meetingId,
      title,
      severity,
      mitigation,
      owner: speaker,
      sourceSegmentId: segment.id,
      createdAt: segment.timestamp
    };
  }

  private suggestMitigation(sentence: string): string {
    if (/\b(packet\s+loss|turn|ice|jitter|webrtc|bandwidth|latency)\b/i.test(sentence)) {
      return 'Enable regional TURN/TLS fallback relays, adaptive simulcast bitrate caps, and continuous RTCP QoS alerts.';
    }
    if (/\b(security|audit|compliance|vulnerability|auth|encryption)\b/i.test(sentence)) {
      return 'Gate production rollout behind security sign-off, automated SAST/DAST checks, and scoped token rotation.';
    }
    if (/\b(rate\s+limit|llm|quota|api|timeout|sse)\b/i.test(sentence)) {
      return 'Enforce circuit-breaker failover to LocalIntelligenceEngine with exponential backoff and per-room token budgets.';
    }
    if (/\b(database|sqlite|memory|bottleneck|load|scale)\b/i.test(sentence)) {
      return 'Run load benchmarks at 2x peak concurrency, enable WAL journaling, and add backpressure monitoring.';
    }
    return 'Assign an explicit risk owner, define a measurable threshold, and review mitigation status in the next standup.';
  }

  private computeSentiment(
    segments: TranscriptSegment[],
    riskCount: number,
    decisionCount: number
  ): SentimentSummary {
    if (segments.length === 0) {
      return { score: 0, label: 'neutral', confidence: 0.5 };
    }

    const fullText = segments.map((s) => s.text.toLowerCase()).join(' ');
    let posHits = 0;
    let negHits = 0;

    for (const w of POSITIVE_WORDS) {
      const m = fullText.match(new RegExp(`\\b${w}\\b`, 'g'));
      if (m) posHits += m.length;
    }
    for (const w of NEGATIVE_WORDS) {
      const m = fullText.match(new RegExp(`\\b${w}\\b`, 'g'));
      if (m) negHits += m.length;
    }

    const totalHits = posHits + negHits;
    const rawScore =
      totalHits === 0
        ? decisionCount > 0
          ? 0.18
          : 0
        : (posHits - negHits * 0.85) / (totalHits + 2);

    const adjusted = Math.max(
      -1,
      Math.min(1, Number((rawScore + decisionCount * 0.04 - riskCount * 0.05).toFixed(2)))
    );

    let label: SentimentLabel = 'neutral';
    if (adjusted >= 0.2) {
      label = 'positive';
    } else if (adjusted <= -0.25) {
      label = 'tense';
    } else if (riskCount > 0 && adjusted < 0.05) {
      label = 'cautious';
    }

    const confidence = Number(
      Math.min(0.95, 0.58 + Math.min(segments.length, 12) * 0.03).toFixed(2)
    );

    return { score: adjusted, label, confidence };
  }

  private extractKeyTopics(segments: TranscriptSegment[]): string[] {
    const freq = new Map<string, number>();
    const domainBoost = new Set([
      'webrtc', 'turn', 'ice', 'sfu', 'sse', 'qos', 'latency', 'telemetry',
      'security', 'sqlite', 'failover', 'streaming', 'pipeline', 'architecture',
      'encryption', 'transcript', 'benchmark', 'rollout', 'canary', 'kubernetes',
      'compliance', 'database', 'simulcast', 'bitrate'
    ]);

    for (const seg of segments) {
      const words = seg.text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

      for (const word of words) {
        const weight = domainBoost.has(word) ? 2.5 : 1;
        freq.set(word, (freq.get(word) ?? 0) + weight);
      }
    }

    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([word]) =>
        word.length <= 4 && domainBoost.has(word)
          ? word.toUpperCase()
          : word.charAt(0).toUpperCase() + word.slice(1)
      );
  }

  private buildExecutiveSummary(ctx: {
    title: string;
    participants: string[];
    segments: TranscriptSegment[];
    decisions: Decision[];
    actionItems: ActionItem[];
    risks: RiskItem[];
    keyTopics: string[];
    sentiment: SentimentSummary;
  }): string {
    if (ctx.segments.length === 0) {
      return 'Awaiting live transcript input. Speak into your microphone, add a transcript note, or launch the Architecture Review Demo to stream real-time AI insights.';
    }

    const parts: string[] = [];
    const participantList =
      ctx.participants.length > 0
        ? ctx.participants.map(cleanSpeakerName).slice(0, 4).join(', ')
        : 'participants';
    const topicPhrase =
      ctx.keyTopics.length > 0 ? ctx.keyTopics.slice(0, 4).join(', ') : 'technical alignment';

    parts.push(
      `${ctx.title} engaged ${participantList} across ${ctx.segments.length} transcript turns focusing on ${topicPhrase}.`
    );

    if (ctx.decisions.length > 0) {
      const topDec = ctx.decisions[0].summary;
      parts.push(
        `The team locked in ${ctx.decisions.length} key decision${ctx.decisions.length > 1 ? 's' : ''}, anchored by: "${topDec}".`
      );
    } else {
      parts.push('No formal decisions have been finalized yet; discussion remains exploratory.');
    }

    if (ctx.actionItems.length > 0) {
      const owners = Array.from(new Set(ctx.actionItems.map((a) => a.owner))).slice(0, 3);
      const urgentCount = ctx.actionItems.filter(
        (a) => a.priority === 'critical' || a.priority === 'high'
      ).length;
      parts.push(
        `${ctx.actionItems.length} action item${ctx.actionItems.length > 1 ? 's were' : ' was'} assigned across ${owners.join(', ')}${urgentCount > 0 ? ` (${urgentCount} high/critical priority)` : ''}.`
      );
    }

    if (ctx.risks.length > 0) {
      const criticalRisks = ctx.risks.filter(
        (r) => r.severity === 'critical' || r.severity === 'high'
      ).length;
      parts.push(
        `${ctx.risks.length} risk/blocker signal${ctx.risks.length > 1 ? 's were' : ' was'} flagged${criticalRisks > 0 ? ` (${criticalRisks} high/critical severity)` : ''}, keeping overall meeting tone ${ctx.sentiment.label}.`
      );
    } else {
      parts.push(`Execution posture looks ${ctx.sentiment.label} with no active blockers detected.`);
    }

    return parts.join(' ');
  }
}

export const defaultLocalIntelligenceEngine = new LocalIntelligenceEngine();
