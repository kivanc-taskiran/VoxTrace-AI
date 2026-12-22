export type IceConnectionState =
  | 'new'
  | 'checking'
  | 'connected'
  | 'completed'
  | 'disconnected'
  | 'failed'
  | 'closed'
  | 'local-only';

export type QualityGrade = 'excellent' | 'good' | 'fair' | 'poor';

export interface QoSMetrics {
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  bitrateKbps: number;
  iceState: IceConnectionState;
  qualityScore: number;
  qualityGrade: QualityGrade;
  timestamp: number;
  source?: 'webrtc-stats' | 'local-preview';
}

export interface PeerMediaState {
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing?: boolean;
}

export interface PeerSummary {
  peerId: string;
  displayName: string;
  joinedAt: string;
  mediaState: PeerMediaState;
}

export interface RTCSessionDescriptionPayload {
  type: 'offer' | 'answer' | 'pranswer' | 'rollback';
  sdp?: string;
}

export interface RTCIceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface TranscriptSegment {
  id: string;
  meetingId: string;
  speaker: string;
  text: string;
  timestamp: string;
  confidence?: number;
}

export type SignalingMessage =
  | {
      type: 'join';
      roomId: string;
      peerId: string;
      displayName: string;
      mediaState?: PeerMediaState;
    }
  | {
      type: 'offer';
      roomId: string;
      fromPeerId: string;
      targetPeerId: string;
      sdp: RTCSessionDescriptionPayload;
    }
  | {
      type: 'answer';
      roomId: string;
      fromPeerId: string;
      targetPeerId: string;
      sdp: RTCSessionDescriptionPayload;
    }
  | {
      type: 'ice-candidate';
      roomId: string;
      fromPeerId: string;
      targetPeerId: string;
      candidate: RTCIceCandidatePayload;
    }
  | {
      type: 'peer-joined';
      roomId: string;
      peer: PeerSummary;
      peers: PeerSummary[];
    }
  | {
      type: 'peer-left';
      roomId: string;
      peerId: string;
      reason?: 'disconnect' | 'stale' | 'left';
    }
  | {
      type: 'room-state';
      roomId: string;
      meetingId: string;
      peers: PeerSummary[];
    }
  | {
      type: 'media-state';
      roomId: string;
      peerId: string;
      mediaState: PeerMediaState;
    }
  | {
      type: 'transcript-chunk';
      roomId: string;
      segment: TranscriptSegment;
    }
  | {
      type: 'ping';
      timestamp: number;
    }
  | {
      type: 'pong';
      timestamp: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };

export type PriorityLevel = 'critical' | 'high' | 'medium' | 'low';
export type ImpactLevel = 'high' | 'medium' | 'low';
export type SeverityLevel = 'critical' | 'high' | 'medium' | 'low';
export type ActionStatus = 'open' | 'done';
export type SentimentLabel = 'positive' | 'neutral' | 'cautious' | 'tense';
export type EngineMode = 'llm' | 'local';

export interface ActionItem {
  id: string;
  meetingId: string;
  description: string;
  owner: string;
  priority: PriorityLevel;
  dueDate: string;
  status: ActionStatus;
  sourceSegmentId?: string;
  createdAt: string;
}

export interface Decision {
  id: string;
  meetingId: string;
  summary: string;
  owner: string;
  impact: ImpactLevel;
  rationale?: string;
  sourceSegmentId?: string;
  createdAt: string;
}

export interface RiskItem {
  id: string;
  meetingId: string;
  title: string;
  severity: SeverityLevel;
  mitigation: string;
  owner?: string;
  sourceSegmentId?: string;
  createdAt: string;
}

export interface SentimentSummary {
  score: number; // -1.0 to 1.0
  label: SentimentLabel;
  confidence: number; // 0.0 to 1.0
}

export interface MeetingInsight {
  meetingId: string;
  title: string;
  executiveSummary: string;
  decisions: Decision[];
  actionItems: ActionItem[];
  risks: RiskItem[];
  sentiment: SentimentSummary;
  keyTopics: string[];
  engineMode: EngineMode;
  updatedAt: string;
}

export interface MeetingRecord {
  id: string;
  roomId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  participants: string[];
  transcripts: TranscriptSegment[];
  insight: MeetingInsight;
}

export interface MeetingSummaryRow {
  id: string;
  roomId: string;
  title: string;
  participants: string[];
  transcriptCount: number;
  decisionCount: number;
  actionItemCount: number;
  riskCount: number;
  sentimentLabel: SentimentLabel;
  updatedAt: string;
}

export type SSEIntelligenceEvent =
  | {
      type: 'analysis-start';
      meetingId: string;
      engineMode: EngineMode;
      segmentCount: number;
      timestamp: string;
    }
  | {
      type: 'transcript-ingested';
      meetingId: string;
      segment: TranscriptSegment;
    }
  | {
      type: 'decision';
      meetingId: string;
      decision: Decision;
    }
  | {
      type: 'action-item';
      meetingId: string;
      actionItem: ActionItem;
    }
  | {
      type: 'risk';
      meetingId: string;
      risk: RiskItem;
    }
  | {
      type: 'sentiment';
      meetingId: string;
      sentiment: SentimentSummary;
    }
  | {
      type: 'summary-chunk';
      meetingId: string;
      chunk: string;
      index: number;
    }
  | {
      type: 'insight-complete';
      meetingId: string;
      insight: MeetingInsight;
    }
  | {
      type: 'heartbeat';
      timestamp: string;
    }
  | {
      type: 'error';
      meetingId: string;
      message: string;
    };

export interface SearchResult {
  type: 'decision' | 'action-item' | 'risk' | 'transcript';
  meetingId: string;
  meetingTitle: string;
  id: string;
  text: string;
  owner?: string;
  metadata?: Record<string, string>;
  createdAt: string;
}

export interface RoomStats {
  roomId: string;
  peerCount: number;
  peers: PeerSummary[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateSignalingMessage(raw: unknown): SignalingMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return null;
  }

  switch (raw.type) {
    case 'join': {
      if (
        typeof raw.roomId === 'string' &&
        raw.roomId.trim().length > 0 &&
        typeof raw.peerId === 'string' &&
        raw.peerId.trim().length > 0 &&
        typeof raw.displayName === 'string' &&
        raw.displayName.trim().length > 0
      ) {
        const mediaState: PeerMediaState = isRecord(raw.mediaState)
          ? {
              audioEnabled: Boolean(raw.mediaState.audioEnabled),
              videoEnabled: Boolean(raw.mediaState.videoEnabled),
              screenSharing: Boolean(raw.mediaState.screenSharing)
            }
          : { audioEnabled: true, videoEnabled: true, screenSharing: false };
        return {
          type: 'join',
          roomId: raw.roomId.trim(),
          peerId: raw.peerId.trim(),
          displayName: raw.displayName.trim(),
          mediaState
        };
      }
      return null;
    }
    case 'offer':
    case 'answer': {
      if (
        typeof raw.roomId === 'string' &&
        typeof raw.fromPeerId === 'string' &&
        typeof raw.targetPeerId === 'string' &&
        isRecord(raw.sdp) &&
        typeof raw.sdp.type === 'string'
      ) {
        return {
          type: raw.type,
          roomId: raw.roomId,
          fromPeerId: raw.fromPeerId,
          targetPeerId: raw.targetPeerId,
          sdp: {
            type: raw.sdp.type as RTCSessionDescriptionPayload['type'],
            sdp: typeof raw.sdp.sdp === 'string' ? raw.sdp.sdp : undefined
          }
        };
      }
      return null;
    }
    case 'ice-candidate': {
      if (
        typeof raw.roomId === 'string' &&
        typeof raw.fromPeerId === 'string' &&
        typeof raw.targetPeerId === 'string' &&
        isRecord(raw.candidate) &&
        typeof raw.candidate.candidate === 'string'
      ) {
        return {
          type: 'ice-candidate',
          roomId: raw.roomId,
          fromPeerId: raw.fromPeerId,
          targetPeerId: raw.targetPeerId,
          candidate: {
            candidate: raw.candidate.candidate,
            sdpMid:
              typeof raw.candidate.sdpMid === 'string' || raw.candidate.sdpMid === null
                ? raw.candidate.sdpMid
                : undefined,
            sdpMLineIndex:
              typeof raw.candidate.sdpMLineIndex === 'number' ||
              raw.candidate.sdpMLineIndex === null
                ? raw.candidate.sdpMLineIndex
                : undefined,
            usernameFragment:
              typeof raw.candidate.usernameFragment === 'string' ||
              raw.candidate.usernameFragment === null
                ? raw.candidate.usernameFragment
                : undefined
          }
        };
      }
      return null;
    }
    case 'media-state': {
      if (
        typeof raw.roomId === 'string' &&
        typeof raw.peerId === 'string' &&
        isRecord(raw.mediaState)
      ) {
        return {
          type: 'media-state',
          roomId: raw.roomId,
          peerId: raw.peerId,
          mediaState: {
            audioEnabled: Boolean(raw.mediaState.audioEnabled),
            videoEnabled: Boolean(raw.mediaState.videoEnabled),
            screenSharing: Boolean(raw.mediaState.screenSharing)
          }
        };
      }
      return null;
    }
    case 'transcript-chunk': {
      if (
        typeof raw.roomId === 'string' &&
        isRecord(raw.segment) &&
        typeof raw.segment.id === 'string' &&
        typeof raw.segment.speaker === 'string' &&
        typeof raw.segment.text === 'string' &&
        raw.segment.text.trim().length > 0
      ) {
        return {
          type: 'transcript-chunk',
          roomId: raw.roomId,
          segment: {
            id: raw.segment.id,
            meetingId:
              typeof raw.segment.meetingId === 'string' && raw.segment.meetingId
                ? raw.segment.meetingId
                : raw.roomId,
            speaker: raw.segment.speaker.trim(),
            text: raw.segment.text.trim(),
            timestamp:
              typeof raw.segment.timestamp === 'string'
                ? raw.segment.timestamp
                : new Date().toISOString(),
            confidence:
              typeof raw.segment.confidence === 'number' ? raw.segment.confidence : 0.96
          }
        };
      }
      return null;
    }
    case 'ping': {
      return {
        type: 'ping',
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : Date.now()
      };
    }
    case 'pong': {
      return {
        type: 'pong',
        timestamp: typeof raw.timestamp === 'number' ? raw.timestamp : Date.now()
      };
    }
    default:
      return null;
  }
}
