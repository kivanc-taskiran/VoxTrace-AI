import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Radio,
  Search,
  Sparkles,
  Wifi,
  WifiOff
} from 'lucide-react';
import type { EngineMode } from '@voxtrace/shared';

interface HeaderBarProps {
  roomId: string;
  onRoomIdChange: (nextRoomId: string) => void;
  serverOnline: boolean;
  engineMode: EngineMode;
  isStreaming: boolean;
  onOpenSearch: () => void;
  onExportMarkdown: () => void;
}

export function HeaderBar({
  roomId,
  onRoomIdChange,
  serverOnline,
  engineMode,
  isStreaming,
  onOpenSearch,
  onExportMarkdown
}: HeaderBarProps) {
  const [draftRoom, setDraftRoom] = useState(roomId);
  const [copied, setCopied] = useState(false);

  const handleCopyInvite = async () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <header className="header-bar">
      <div className="brand-group">
        <div className="brand-logo" aria-hidden="true">
          <Radio size={20} />
        </div>
        <div>
          <h1 className="brand-title">
            VoxTrace-AI
            <span
              className={`status-pill ${
                isStreaming ? 'streaming' : serverOnline ? 'online' : 'offline'
              }`}
            >
              <span className="pulse-dot" />
              {isStreaming
                ? 'SSE Streaming'
                : serverOnline
                  ? `Live · ${engineMode === 'llm' ? 'LLM Stream' : 'Local Engine'}`
                  : 'Offline Local Mode'}
            </span>
          </h1>
          <p className="brand-subtitle">
            WebRTC Conferencing · Live QoS Telemetry · Streaming SSE Decision, Action &amp; Risk Intelligence
          </p>
        </div>
      </div>

      <div className="header-controls">
        <form
          className="room-chip"
          onSubmit={(e) => {
            e.preventDefault();
            const cleaned = draftRoom.trim();
            if (cleaned) onRoomIdChange(cleaned);
          }}
        >
          {serverOnline ? <Wifi size={13} color="#34d399" /> : <WifiOff size={13} color="#fbbf24" />}
          <span style={{ color: '#64748b' }}>room/</span>
          <input
            aria-label="Room ID"
            value={draftRoom}
            onChange={(e) => setDraftRoom(e.target.value)}
            onBlur={() => {
              const cleaned = draftRoom.trim();
              if (cleaned && cleaned !== roomId) onRoomIdChange(cleaned);
            }}
          />
        </form>

        <button type="button" className="btn" onClick={handleCopyInvite} title="Copy room invite link">
          {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
          {copied ? 'Link Copied' : 'Invite Link'}
        </button>

        <button type="button" className="btn" onClick={onOpenSearch}>
          <Search size={14} />
          Memory Search
        </button>

        <button type="button" className="btn btn-primary" onClick={onExportMarkdown}>
          <Download size={14} />
          Export .md
        </button>
      </div>
    </header>
  );
}
