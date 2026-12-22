export interface DemoTranscriptTurn {
  speaker: string;
  text: string;
  delayMs: number;
}

export const ARCHITECTURE_REVIEW_DEMO_TITLE =
  'Q3 Real-Time Media & AI Pipeline Architecture Review';

export const ARCHITECTURE_REVIEW_DEMO_SCRIPT: DemoTranscriptTurn[] = [
  {
    speaker: 'Kıvanç (Staff Eng)',
    text: 'Welcome everyone to our Q3 WebRTC and AI pipeline architecture review. Our goal today is to finalize the EU-central SFU rollout, lock in SSE streaming latency budgets, and clear production blockers before launch.',
    delayMs: 550
  },
  {
    speaker: 'Elena (SRE Lead)',
    text: 'Looking at last week telemetry, we saw a 3.4% packet loss spike on mobile cellular peers behind symmetric NATs. There is a high risk that p95 voice quality degrades unless we deploy TURN over TLS fallback in Frankfurt.',
    delayMs: 950
  },
  {
    speaker: 'Kıvanç (Staff Eng)',
    text: 'Agreed. We decided to standardize on regional TURN/TLS relays with adaptive simulcast bitrate caps because it keeps p95 RTT under 65ms during cellular handoffs.',
    delayMs: 950
  },
  {
    speaker: 'Elena (SRE Lead)',
    text: "I'll provision the Frankfurt and Dublin TURN clusters and wire automated QoS packet loss alerts by Thursday.",
    delayMs: 900
  },
  {
    speaker: 'Marcus (ML Infra)',
    text: 'On the AI extraction pipeline, streaming insights over Server-Sent Events reduced time-to-first-decision to 180ms. However, there is a critical blocker if the upstream LLM provider hits a rate limit during peak Monday standups.',
    delayMs: 1000
  },
  {
    speaker: 'Kıvanç (Staff Eng)',
    text: "Let's go with a dual-mode SSE intelligence pipeline that automatically fails over to our deterministic local extraction engine so that live rooms never lose decision and risk capture.",
    delayMs: 950
  },
  {
    speaker: 'Marcus (ML Infra)',
    text: 'Marcus will implement the circuit-breaker failover benchmark and publish p99 SSE latency telemetry by Friday.',
    delayMs: 850
  },
  {
    speaker: 'Priya (Product)',
    text: 'Enterprise design partners are very confident about the Markdown minutes export and cross-meeting search. One concern is that the SOC2 encryption key rotation audit is still pending, which is a security blocker before GA.',
    delayMs: 1000
  },
  {
    speaker: 'Kıvanç (Staff Eng)',
    text: 'We approved gating the GA release on the SOC2 key rotation sign-off and enforcing SQLite WAL persistence for meeting memory durability.',
    delayMs: 900
  },
  {
    speaker: 'Priya (Product)',
    text: 'Priya will coordinate the external security audit review and deliver the compliance checklist by EOD tomorrow.',
    delayMs: 850
  },
  {
    speaker: 'Kıvanç (Staff Eng)',
    text: "I'll finalize the WebRTC DataChannel transcript sync integration and open the canary rollout PR before Monday. Great alignment everyone, this architecture is solid and ready for canary.",
    delayMs: 900
  }
];
