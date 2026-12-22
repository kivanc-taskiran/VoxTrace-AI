import type { IceConnectionState, QoSMetrics, QualityGrade } from './types.js';

export function computeQoSScore(input: {
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  bitrateKbps: number;
  iceState: IceConnectionState;
}): { qualityScore: number; qualityGrade: QualityGrade } {
  if (input.iceState === 'failed' || input.iceState === 'disconnected') {
    return { qualityScore: 15, qualityGrade: 'poor' };
  }

  let score = 100;

  // RTT penalty (ideal < 50ms)
  if (input.rttMs > 40) {
    score -= Math.min(35, (input.rttMs - 40) * 0.14);
  }

  // Packet loss penalty (ideal < 0.5%)
  if (input.packetLossPct > 0.2) {
    score -= Math.min(40, input.packetLossPct * 7.5);
  }

  // Jitter penalty (ideal < 15ms)
  if (input.jitterMs > 12) {
    score -= Math.min(20, (input.jitterMs - 12) * 0.55);
  }

  // Low bitrate penalty when connected
  if (
    (input.iceState === 'connected' || input.iceState === 'completed') &&
    input.bitrateKbps > 0 &&
    input.bitrateKbps < 250
  ) {
    score -= Math.min(12, (250 - input.bitrateKbps) * 0.05);
  }

  const qualityScore = Math.max(0, Math.min(100, Math.round(score)));
  let qualityGrade: QualityGrade = 'excellent';
  if (qualityScore < 50) {
    qualityGrade = 'poor';
  } else if (qualityScore < 72) {
    qualityGrade = 'fair';
  } else if (qualityScore < 88) {
    qualityGrade = 'good';
  }

  return { qualityScore, qualityGrade };
}

export function buildQoSMetrics(input: {
  rttMs: number;
  packetLossPct: number;
  jitterMs: number;
  bitrateKbps: number;
  iceState: IceConnectionState;
  source?: 'webrtc-stats' | 'local-preview';
}): QoSMetrics {
  const { qualityScore, qualityGrade } = computeQoSScore(input);
  return {
    rttMs: Number(input.rttMs.toFixed(1)),
    packetLossPct: Number(input.packetLossPct.toFixed(2)),
    jitterMs: Number(input.jitterMs.toFixed(1)),
    bitrateKbps: Math.round(input.bitrateKbps),
    iceState: input.iceState,
    qualityScore,
    qualityGrade,
    timestamp: Date.now(),
    source: input.source ?? 'webrtc-stats'
  };
}
