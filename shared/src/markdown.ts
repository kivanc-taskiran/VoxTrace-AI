import type { MeetingRecord } from './types.js';

export function formatMeetingMarkdown(record: MeetingRecord): string {
  const { insight, transcripts, participants } = record;
  const lines: string[] = [];

  lines.push(`# ${record.title}`);
  lines.push('');
  lines.push(`- **Meeting ID:** \`${record.id}\``);
  lines.push(`- **Room ID:** \`${record.roomId}\``);
  lines.push(`- **Generated:** ${record.updatedAt}`);
  lines.push(
    `- **Participants:** ${participants.length > 0 ? participants.join(', ') : 'None recorded'}`
  );
  lines.push(
    `- **Intelligence Engine:** ${insight.engineMode === 'llm' ? 'OpenAI-Compatible LLM Stream' : 'VoxTrace Local Intelligence Engine'}`
  );
  lines.push(
    `- **Sentiment:** ${insight.sentiment.label.toUpperCase()} (score: ${insight.sentiment.score.toFixed(2)}, confidence: ${Math.round(insight.sentiment.confidence * 100)}%)`
  );
  if (insight.keyTopics.length > 0) {
    lines.push(`- **Key Topics:** ${insight.keyTopics.join(' · ')}`);
  }
  lines.push('');

  lines.push('## Executive Summary');
  lines.push('');
  lines.push(insight.executiveSummary);
  lines.push('');

  lines.push(`## Decisions (${insight.decisions.length})`);
  lines.push('');
  if (insight.decisions.length === 0) {
    lines.push('_No formal decisions captured._');
  } else {
    lines.push('| Decision | Owner | Impact | Rationale |');
    lines.push('| --- | --- | --- | --- |');
    for (const d of insight.decisions) {
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(
        `| ${esc(d.summary)} | ${esc(d.owner)} | **${d.impact.toUpperCase()}** | ${esc(d.rationale ?? '—')} |`
      );
    }
  }
  lines.push('');

  lines.push(`## Action Items (${insight.actionItems.length})`);
  lines.push('');
  if (insight.actionItems.length === 0) {
    lines.push('_No action items captured._');
  } else {
    for (const a of insight.actionItems) {
      const box = a.status === 'done' ? '[x]' : '[ ]';
      lines.push(
        `- ${box} **[${a.priority.toUpperCase()}]** ${a.description} — _Owner:_ **${a.owner}** · _Due:_ ${a.dueDate}`
      );
    }
  }
  lines.push('');

  lines.push(`## Risks & Blockers (${insight.risks.length})`);
  lines.push('');
  if (insight.risks.length === 0) {
    lines.push('_No risks or blockers identified._');
  } else {
    lines.push('| Severity | Risk / Blocker | Mitigation Plan |');
    lines.push('| --- | --- | --- |');
    for (const r of insight.risks) {
      const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
      lines.push(`| **${r.severity.toUpperCase()}** | ${esc(r.title)} | ${esc(r.mitigation)} |`);
    }
  }
  lines.push('');

  lines.push(`## Timestamped Transcript (${transcripts.length} turns)`);
  lines.push('');
  if (transcripts.length === 0) {
    lines.push('_No transcript entries recorded._');
  } else {
    for (const t of transcripts) {
      lines.push(`- **[${t.timestamp}] ${t.speaker}:** ${t.text}`);
    }
  }
  lines.push('');
  lines.push('---');
  lines.push('_Exported by VoxTrace-AI — Real-Time WebRTC & Streaming AI Meeting Intelligence_');

  return lines.join('\n');
}
