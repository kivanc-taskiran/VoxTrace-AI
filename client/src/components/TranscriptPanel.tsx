import { useEffect, useRef, useState } from 'react';
import {
  MessageSquareText,
  Mic,
  MicOff,
  Play,
  Send,
  Square
} from 'lucide-react';
import type { TranscriptSegment } from '@voxtrace/shared';

interface TranscriptPanelProps {
  defaultSpeaker: string;
  transcripts: TranscriptSegment[];
  demoRunning: boolean;
  demoProgress: { current: number; total: number };
  onSubmitUtterance: (speaker: string, text: string) => Promise<void>;
  onRunDemo: () => void;
  onStopDemo: () => void;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return iso;
  }
}

export function TranscriptPanel({
  defaultSpeaker,
  transcripts,
  demoRunning,
  demoProgress,
  onSubmitUtterance,
  onRunDemo,
  onStopDemo
}: TranscriptPanelProps) {
  const [speaker, setSpeaker] = useState(defaultSpeaker);
  const [text, setText] = useState('');
  const [dictating, setDictating] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const speechAvailable = Boolean(getSpeechRecognitionCtor());

  useEffect(() => {
    setSpeaker(defaultSpeaker);
  }, [defaultSpeaker]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts.length]);

  const toggleDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      setDictating(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-US';
    rec.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      if (last?.isFinal) {
        const spoken = last[0]?.transcript?.trim();
        if (spoken) {
          void onSubmitUtterance(speaker || defaultSpeaker, spoken);
        }
      }
    };
    rec.onerror = () => setDictating(false);
    rec.onend = () => setDictating(false);
    rec.start();
    recognitionRef.current = rec;
    setDictating(true);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;
    setText('');
    await onSubmitUtterance(speaker.trim() || defaultSpeaker, cleaned);
  };

  return (
    <section className="panel" aria-label="Live Speaker Transcript">
      <div className="panel-header">
        <h2 className="panel-title">
          <MessageSquareText size={15} color="#22d3ee" />
          Live Transcript Stream
        </h2>
        <span className="badge badge-low mono">{transcripts.length} turns</span>
      </div>

      <div className="panel-body">
        <div className="demo-banner">
          <div>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Live SSE Intelligence Simulation</div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              {demoRunning
                ? `Streaming turn ${demoProgress.current}/${demoProgress.total} through SSE pipeline...`
                : 'Stream a realistic multi-speaker engineering architecture review.'}
            </div>
          </div>
          {demoRunning ? (
            <button type="button" className="btn btn-danger" onClick={onStopDemo}>
              <Square size={13} />
              Stop Demo
            </button>
          ) : (
            <button type="button" className="btn btn-demo" onClick={onRunDemo}>
              <Play size={13} />
              Run Live Architecture Review Demo
            </button>
          )}
        </div>

        <div className="transcript-list">
          {transcripts.length === 0 ? (
            <div className="empty-state">
              No transcript turns yet. Click <strong>Run Live Architecture Review Demo</strong>,
              enable browser speech dictation, or type an engineering discussion note below.
            </div>
          ) : (
            transcripts.map((seg) => (
              <article key={seg.id} className="transcript-item">
                <div className="transcript-meta">
                  <span className="speaker-badge">{seg.speaker}</span>
                  <span className="mono" style={{ color: '#64748b' }}>
                    {formatClock(seg.timestamp)}
                  </span>
                </div>
                <p className="transcript-text">{seg.text}</p>
              </article>
            ))
          )}
          <div ref={endRef} />
        </div>
      </div>

      <form className="composer-form" onSubmit={handleSubmit}>
        <div className="composer-row">
          <input
            className="input"
            style={{ width: 135 }}
            value={speaker}
            onChange={(e) => setSpeaker(e.target.value)}
            placeholder="Speaker"
            aria-label="Speaker name"
          />
          <input
            className="input"
            style={{ flex: 1 }}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='e.g. "We decided to deploy TURN/TLS. Elena will configure alerts by Friday."'
            aria-label="Transcript utterance"
          />
          {speechAvailable && (
            <button
              type="button"
              className={`btn btn-icon ${dictating ? 'active' : ''}`}
              onClick={toggleDictation}
              title={dictating ? 'Stop Web Speech dictation' : 'Start Web Speech dictation'}
            >
              {dictating ? <Mic size={14} /> : <MicOff size={14} />}
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={!text.trim()}>
            <Send size={13} />
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
