# VoxTrace-AI

[![CI](https://github.com/kivanc-taskiran/VoxTrace-AI/actions/workflows/ci.yml/badge.svg)](https://github.com/kivanc-taskiran/VoxTrace-AI/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000)](https://react.dev/)
[![Node.js 24](https://img.shields.io/badge/Node.js-24%20(node:sqlite)-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](./LICENSE)

**VoxTrace-AI** is an open-source **WebRTC Real-Time Conferencing, Live QoS Telemetry, and Streaming Server-Sent Events (SSE) AI Intelligence Platform**.

It pairs peer-to-peer WebRTC media & DataChannel conferencing with real-time `RTCPeerConnection.getStats()` network observability and a dual-mode streaming AI extraction pipeline that captures **Decisions**, **Action Items** (with owners, priorities, and due dates), **Risks & Blockers** (with mitigation plans), **Sentiment**, and **Executive Summaries** into a persistent **SQLite FTS5** meeting memory store.

Zero API keys are required to run the full experience—VoxTrace-AI ships with a deterministic `LocalIntelligenceEngine` out of the box and seamlessly upgrades to OpenAI-compatible LLM streaming whenever `LLM_API_KEY` is configured.

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Client (React 19 + Vite + WebRTC)"]
        Stage["WebRTC Stage\nRTCPeerConnection + RTCDataChannel\nMedia + Animated Avatar Fallback"]
        QoS["Live QoS Telemetry\ngetStats(): RTT, Loss, Jitter, Bitrate, ICE"]
        Transcript["Live Transcript Panel\nManual · Web Speech API · Demo Stream"]
        Copilot["Streaming AI Copilot\nDecisions · Actions · Risks · Summary"]
    end

    subgraph Server["Server (Node.js 24 + Express + ws)"]
        WS["WebRTC Signaling Server (/ws)\nMulti-room Registry · SDP/ICE Routing\nAutomatic Stale-Peer Pruning"]
        SSE["Dual-Mode Streaming AI Pipeline\nPOST /analyze/stream · GET /events"]
        LLM["OpenAI-Compatible LLM\n(when LLM_API_KEY set)"]
        Local["LocalIntelligenceEngine\n(Zero-Config + Failover)"]
        Store["MeetingStore (node:sqlite)\nWAL Mode + FTS5 Search + .md Export"]
    end

    Stage <-->|"SDP Offer/Answer, ICE, Room Sync"| WS
    Stage <-->|"P2P Audio/Video + Transcript DataChannel"| Stage
    Stage --> QoS
    Transcript -->|"POST /api/meetings/:id/analyze/stream"| SSE
    WS -->|"transcript-chunk hook"| Store
    SSE -->|"LLM_API_KEY present"| LLM
    SSE -->|"Default / Circuit-Breaker Failover"| Local
    SSE -->|"SSE Frames (decision, action-item, risk, summary-chunk)"| Copilot
    SSE --> Store
    Copilot <-->|"PATCH actions · GET /search · GET /export"| Store
```

---

## Key Features

- **Real-Time WebRTC Conferencing & Signaling (`server/src/signaling.ts`)**
  - Multi-room peer registry with synchronized `room-state`, `peer-joined`, `peer-left`, targeted SDP `offer`/`answer`, and `ice-candidate` routing.
  - Peer-to-peer `RTCDataChannel` (`voxtrace-sync`) transcript synchronization plus automatic animated audio/avatar fallback when no webcam or microphone is attached.
  - Heartbeat tracking and deterministic stale-peer cleanup to prevent zombie room state.
- **Live WebRTC QoS Telemetry Bar (`client/src/components/QoSTelemetryBar.tsx`)**
  - Polls real `RTCPeerConnection.getStats()` metrics (RTT ms, Packet Loss %, Jitter ms, Bitrate kbps, ICE connection state) and computes a 0–100 MOS-like quality grade with a rolling latency sparkline.
- **Dual-Mode Streaming SSE AI Pipeline (`server/src/intelligence.ts` & `shared/src/intelligence-engine.ts`)**
  - Streams structured extraction events (`analysis-start`, `decision`, `action-item`, `risk`, `sentiment`, `summary-chunk`, `insight-complete`) over **Server-Sent Events (SSE)**.
  - Supports any OpenAI-compatible streaming chat completions endpoint (`LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`) with automatic circuit-breaker failover to the deterministic `LocalIntelligenceEngine`.
  - Extracts speaker-attributed **Decisions** (impact + rationale), **Action Items** (owner, inferred priority, due date/timeframe, interactive completion toggle), **Risks & Blockers** (severity + mitigation), **Sentiment**, **Key Topics**, and **Executive Summary**.
- **One-Click Live Architecture Review Demo**
  - Click **Run Live Architecture Review Demo** in the UI to stream an 11-turn multi-speaker engineering meeting sentence-by-sentence through the real SSE pipeline.
- **Persistent Meeting Memory & Markdown Minutes (`server/src/store.ts`)**
  - Built on Node.js 24's native `node:sqlite` (zero native C++ build dependencies) with WAL journaling and **SQLite FTS5** cross-meeting full-text search.
  - One-click formatted Markdown meeting minutes download (`GET /api/meetings/:id/export`).
- **Graceful Offline Local Fallback**
  - Shares `@voxtrace/shared` between server and client so the UI remains fully interactive in-browser even when the backend server is offline, clearly indicating active connection mode.

---

## Monorepo Layout

```text
VoxTrace-AI/
├── shared/          # @voxtrace/shared — Strict schemas, QoS scoring, LocalIntelligenceEngine, Markdown formatter
├── server/          # @voxtrace/server — Express REST/SSE API, ws WebRTC signaling, node:sqlite FTS5 store
├── client/          # @voxtrace/client — React 19 + TypeScript + Vite dark-mode conference & AI copilot UI
├── tests/           # Vitest suite — Intelligence, SQLite store, WebSocket signaling, HTTP/SSE API tests
├── Dockerfile       # Multi-stage Node 24 production build
├── docker-compose.yml
└── .github/workflows/ci.yml
```

---

## Quick Start

### Prerequisites
- **Node.js 22.5+** (recommended: **Node.js 24 LTS**)

### Local Development

```bash
git clone https://github.com/kivanc-taskiran/VoxTrace-AI.git
cd VoxTrace-AI
npm install
npm run dev
```

- **Frontend UI:** `http://localhost:5173`
- **API & WebSocket Signaling Server:** `http://localhost:8787` (`ws://localhost:8787/ws`)

### Production Build & Run

```bash
npm run typecheck
npm test
npm run build
npm start
```

### Docker Compose

```bash
docker compose up --build
```

Open `http://localhost:8787` to access the bundled production client + API + WebRTC signaling server.

### Enabling Optional LLM Streaming

Copy `.env.example` to `.env` and configure:

```env
LLM_API_KEY=your-api-key
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

Leave `LLM_API_KEY` unset to run the zero-config deterministic `LocalIntelligenceEngine`.

---

## API Reference

| Method & Endpoint | Description |
| --- | --- |
| `WS /ws` | WebRTC signaling channel (`join`, `offer`, `answer`, `ice-candidate`, `media-state`, `transcript-chunk`, `ping`) |
| `GET /api/health` | Service health, active AI engine mode (`local` \| `llm`), active rooms/peers, uptime |
| `GET /api/rooms` | Live WebRTC room list and connected peer summaries |
| `GET /api/meetings` | List stored meetings with decision/action/risk counts |
| `POST /api/meetings` | Create or ensure a meeting room record |
| `GET /api/meetings/:id` | Retrieve full meeting record (transcripts + extracted insights) |
| `POST /api/meetings/:id/transcripts` | Persist a speaker-attributed transcript segment & notify SSE listeners |
| `POST /api/meetings/:id/analyze/stream` | Ingest segments and stream structured AI intelligence over **SSE** (`text/event-stream`) |
| `GET /api/meetings/:id/events` | Subscribe to live meeting updates & heartbeats over **SSE** |
| `PATCH /api/meetings/:id/actions/:actionId` | Toggle an action item status (`open` \| `done`) |
| `GET /api/search?q=...` | Cross-meeting SQLite FTS5 full-text search across decisions, actions, risks, and transcripts |
| `GET /api/meetings/:id/export` | Download formatted Markdown meeting minutes (`text/markdown`) |

---

## Author & License

Created by **Kıvanç Mete Taşkıran** ([github.com/kivanc-taskiran](https://github.com/kivanc-taskiran) · `kivancmetetaskiran@gmail.com`).

Licensed under the [MIT License](./LICENSE).
