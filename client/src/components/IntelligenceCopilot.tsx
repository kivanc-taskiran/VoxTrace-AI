import { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ListTodo,
  Sparkles,
  User
} from 'lucide-react';
import type { ActionStatus, MeetingInsight } from '@voxtrace/shared';

type TabKey = 'summary' | 'decisions' | 'actions' | 'risks';

interface IntelligenceCopilotProps {
  insight: MeetingInsight;
  streamingSummary: string;
  isStreaming: boolean;
  streamEventsCount: number;
  onToggleActionItem: (actionId: string, status: ActionStatus) => void;
}

export function IntelligenceCopilot({
  insight,
  streamingSummary,
  isStreaming,
  streamEventsCount,
  onToggleActionItem
}: IntelligenceCopilotProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('summary');

  const sentimentColor =
    insight.sentiment.label === 'positive'
      ? '#34d399'
      : insight.sentiment.label === 'tense'
        ? '#fb7185'
        : insight.sentiment.label === 'cautious'
          ? '#fbbf24'
          : '#94a3b8';

  return (
    <section className="panel" aria-label="Streaming AI Intelligence Copilot">
      <div className="panel-header">
        <h2 className="panel-title">
          <Sparkles size={15} color="#818cf8" />
          AI Intelligence Copilot
        </h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="badge" style={{ color: sentimentColor, border: `1px solid ${sentimentColor}44`, background: `${sentimentColor}18` }}>
            {insight.sentiment.label} ({insight.sentiment.score >= 0 ? '+' : ''}
            {insight.sentiment.score.toFixed(2)})
          </span>
          {streamEventsCount > 0 && (
            <span className="badge badge-low mono">{streamEventsCount} SSE</span>
          )}
        </div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'summary'}
          className={`tab-btn ${activeTab === 'summary' ? 'active' : ''}`}
          onClick={() => setActiveTab('summary')}
        >
          Summary
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'decisions'}
          className={`tab-btn ${activeTab === 'decisions' ? 'active' : ''}`}
          onClick={() => setActiveTab('decisions')}
        >
          Decisions <span className="count-pill">{insight.decisions.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'actions'}
          className={`tab-btn ${activeTab === 'actions' ? 'active' : ''}`}
          onClick={() => setActiveTab('actions')}
        >
          Actions <span className="count-pill">{insight.actionItems.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'risks'}
          className={`tab-btn ${activeTab === 'risks' ? 'active' : ''}`}
          onClick={() => setActiveTab('risks')}
        >
          Risks <span className="count-pill">{insight.risks.length}</span>
        </button>
      </div>

      <div className="panel-body">
        {activeTab === 'summary' && (
          <>
            <div className="kpi-grid">
              <div className="kpi-box">
                <div className="kpi-num" style={{ color: '#22d3ee' }}>
                  {insight.decisions.length}
                </div>
                <div className="kpi-label">Decisions</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-num" style={{ color: '#34d399' }}>
                  {insight.actionItems.length}
                </div>
                <div className="kpi-label">Action Items</div>
              </div>
              <div className="kpi-box">
                <div className="kpi-num" style={{ color: '#fb7185' }}>
                  {insight.risks.length}
                </div>
                <div className="kpi-label">Risks / Blockers</div>
              </div>
            </div>

            <div className="summary-card">
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: '#94a3b8',
                  marginBottom: 8,
                  display: 'flex',
                  justifyContent: 'space-between'
                }}
              >
                <span>Executive Summary</span>
                {isStreaming && <span style={{ color: '#22d3ee' }}>● streaming tokens…</span>}
              </div>
              <div>{streamingSummary}</div>
            </div>

            {insight.keyTopics.length > 0 && (
              <div>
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
                  Extracted Technical Topics
                </div>
                <div className="topics-wrap">
                  {insight.keyTopics.map((topic) => (
                    <span key={topic} className="topic-chip">
                      #{topic}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'decisions' && (
          <>
            {insight.decisions.length === 0 ? (
              <div className="empty-state">
                <CheckCircle2 size={20} style={{ marginBottom: 6, opacity: 0.6 }} />
                <div>No formal decisions extracted yet.</div>
              </div>
            ) : (
              insight.decisions.map((decision) => (
                <article key={decision.id} className="intel-card">
                  <div className="intel-card-top">
                    <p className="intel-text">{decision.summary}</p>
                    <span className={`badge badge-${decision.impact}`}>{decision.impact}</span>
                  </div>
                  {decision.rationale && (
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>
                      <strong>Rationale:</strong> {decision.rationale}
                    </div>
                  )}
                  <div className="intel-meta">
                    <span className="badge badge-owner">
                      <User size={10} /> {decision.owner}
                    </span>
                  </div>
                </article>
              ))
            )}
          </>
        )}

        {activeTab === 'actions' && (
          <>
            {insight.actionItems.length === 0 ? (
              <div className="empty-state">
                <ListTodo size={20} style={{ marginBottom: 6, opacity: 0.6 }} />
                <div>No action items assigned yet.</div>
              </div>
            ) : (
              insight.actionItems.map((action) => {
                const isDone = action.status === 'done';
                return (
                  <article key={action.id} className={`intel-card ${isDone ? 'done' : ''}`}>
                    <div className="intel-card-top">
                      <label style={{ display: 'flex', gap: 9, cursor: 'pointer', flex: 1 }}>
                        <input
                          type="checkbox"
                          className="action-checkbox"
                          checked={isDone}
                          onChange={() =>
                            onToggleActionItem(action.id, isDone ? 'open' : 'done')
                          }
                        />
                        <p className="intel-text">{action.description}</p>
                      </label>
                      <span className={`badge badge-${action.priority}`}>{action.priority}</span>
                    </div>
                    <div className="intel-meta">
                      <span className="badge badge-owner">
                        <User size={10} /> {action.owner}
                      </span>
                      <span className="badge badge-low">
                        <CalendarClock size={10} /> {action.dueDate}
                      </span>
                    </div>
                  </article>
                );
              })
            )}
          </>
        )}

        {activeTab === 'risks' && (
          <>
            {insight.risks.length === 0 ? (
              <div className="empty-state">
                <AlertTriangle size={20} style={{ marginBottom: 6, opacity: 0.6 }} />
                <div>No risks or blockers flagged yet.</div>
              </div>
            ) : (
              insight.risks.map((risk) => (
                <article key={risk.id} className="intel-card">
                  <div className="intel-card-top">
                    <p className="intel-text">{risk.title}</p>
                    <span className={`badge badge-${risk.severity}`}>{risk.severity}</span>
                  </div>
                  <div className="mitigation-box">
                    <strong>Mitigation:</strong> {risk.mitigation}
                  </div>
                  {risk.owner && (
                    <div className="intel-meta">
                      <span className="badge badge-owner">
                        <User size={10} /> Raised by {risk.owner}
                      </span>
                    </div>
                  )}
                </article>
              ))
            )}
          </>
        )}
      </div>
    </section>
  );
}
