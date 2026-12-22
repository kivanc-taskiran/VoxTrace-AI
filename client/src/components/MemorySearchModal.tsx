import { useState } from 'react';
import { Database, Search, X } from 'lucide-react';
import type { MeetingSummaryRow, SearchResult } from '@voxtrace/shared';

interface MemorySearchModalProps {
  open: boolean;
  onClose: () => void;
  savedMeetings: MeetingSummaryRow[];
  onSearch: (query: string) => Promise<SearchResult[]>;
  onSelectMeeting: (meetingId: string) => void;
}

export function MemorySearchModal({
  open,
  onClose,
  savedMeetings,
  onSearch,
  onSelectMeeting
}: MemorySearchModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searched, setSearched] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onSearch(query);
    setResults(res);
    setSearched(true);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Database size={16} color="#22d3ee" />
            Persistent Meeting Memory Search (SQLite FTS5)
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search decisions, action owners, blockers (e.g. "TURN", "SOC2", "Elena")...'
            />
            <button type="submit" className="btn btn-primary">
              <Search size={14} />
              Search
            </button>
          </form>

          {searched && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                {results.length} matching memory record{results.length === 1 ? '' : 's'}
              </div>
              {results.length === 0 ? (
                <div className="empty-state">No matches found for &ldquo;{query}&rdquo;.</div>
              ) : (
                results.map((r) => (
                  <article
                    key={`${r.type}-${r.id}`}
                    className="intel-card"
                    style={{ cursor: 'pointer' }}
                    onClick={() => {
                      onSelectMeeting(r.meetingId);
                      onClose();
                    }}
                  >
                    <div className="intel-card-top">
                      <span className="badge badge-medium">{r.type}</span>
                      <span className="mono" style={{ fontSize: 11, color: '#64748b' }}>
                        {r.meetingTitle}
                      </span>
                    </div>
                    <p className="intel-text">{r.text}</p>
                    {r.owner && (
                      <div className="intel-meta">
                        <span className="badge badge-owner">{r.owner}</span>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          )}

          {savedMeetings.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#94a3b8',
                  marginBottom: 8
                }}
              >
                Stored Rooms ({savedMeetings.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {savedMeetings.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="btn"
                    style={{ justifyContent: 'space-between', padding: '9px 12px' }}
                    onClick={() => {
                      onSelectMeeting(m.id);
                      onClose();
                    }}
                  >
                    <span>
                      <strong>{m.title}</strong>{' '}
                      <span className="mono" style={{ color: '#64748b' }}>
                        ({m.id})
                      </span>
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: '#94a3b8' }}>
                      {m.decisionCount} dec · {m.actionItemCount} act · {m.riskCount} risk
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
