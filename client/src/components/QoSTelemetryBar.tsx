import { Activity, Gauge, Network, RadioTower, ShieldCheck, Waves } from 'lucide-react';
import type { QoSMetrics } from '@voxtrace/shared';

interface QoSTelemetryBarProps {
  qos: QoSMetrics;
  rttHistory: number[];
}

export function QoSTelemetryBar({ qos, rttHistory }: QoSTelemetryBarProps) {
  const rttClass = qos.rttMs < 80 ? 'good' : qos.rttMs < 160 ? 'warn' : 'bad';
  const lossClass = qos.packetLossPct < 1 ? 'good' : qos.packetLossPct < 3 ? 'warn' : 'bad';
  const jitterClass = qos.jitterMs < 15 ? 'good' : qos.jitterMs < 35 ? 'warn' : 'bad';
  const scoreClass =
    qos.qualityScore >= 85 ? 'good' : qos.qualityScore >= 65 ? 'warn' : 'bad';

  const maxRtt = Math.max(60, ...rttHistory);

  return (
    <section className="qos-bar" aria-label="WebRTC Live QoS Telemetry">
      <div className="qos-metric">
        <span className="qos-label">
          <Activity size={11} /> RTT Latency
        </span>
        <span className={`qos-value mono ${rttClass}`}>{qos.rttMs.toFixed(1)} ms</span>
      </div>

      <div className="qos-metric">
        <span className="qos-label">
          <Network size={11} /> Packet Loss
        </span>
        <span className={`qos-value mono ${lossClass}`}>{qos.packetLossPct.toFixed(2)}%</span>
      </div>

      <div className="qos-metric">
        <span className="qos-label">
          <Waves size={11} /> Jitter
        </span>
        <span className={`qos-value mono ${jitterClass}`}>{qos.jitterMs.toFixed(1)} ms</span>
      </div>

      <div className="qos-metric">
        <span className="qos-label">
          <RadioTower size={11} /> Bitrate
        </span>
        <span className="qos-value mono">{qos.bitrateKbps} kbps</span>
      </div>

      <div className="qos-metric">
        <span className="qos-label">
          <ShieldCheck size={11} /> ICE State
        </span>
        <span className="qos-value mono" style={{ fontSize: 13 }}>
          {qos.iceState}
        </span>
      </div>

      <div className="qos-metric">
        <span className="qos-label">
          <Gauge size={11} /> QoS Score
        </span>
        <span className={`qos-value mono ${scoreClass}`}>
          {qos.qualityScore}/100{' '}
          <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.85 }}>
            ({qos.qualityGrade})
          </span>
        </span>
      </div>

      <div
        className="qos-sparkline"
        title={`RTT trend (${qos.source === 'webrtc-stats' ? 'Live RTCPeerConnection.getStats()' : 'Local baseline'})`}
      >
        {rttHistory.map((val, idx) => {
          const pct = Math.max(18, Math.min(100, Math.round((val / maxRtt) * 100)));
          return <span key={idx} className="spark-bar" style={{ height: `${pct}%` }} />;
        })}
      </div>
    </section>
  );
}
