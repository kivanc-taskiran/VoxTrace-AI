import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  formatMeetingMarkdown,
  type ActionItem,
  type ActionStatus,
  type Decision,
  type EngineMode,
  type MeetingInsight,
  type MeetingRecord,
  type MeetingSummaryRow,
  type RiskItem,
  type SearchResult,
  type SentimentSummary,
  type TranscriptSegment
} from '@voxtrace/shared';

interface MeetingRow {
  id: string;
  room_id: string;
  title: string;
  participants_json: string;
  executive_summary: string;
  sentiment_json: string;
  key_topics_json: string;
  engine_mode: string;
  created_at: string;
  updated_at: string;
}

interface TranscriptRow {
  id: string;
  meeting_id: string;
  speaker: string;
  text: string;
  timestamp: string;
  confidence: number | null;
}

interface DecisionRow {
  id: string;
  meeting_id: string;
  summary: string;
  owner: string;
  impact: string;
  rationale: string | null;
  source_segment_id: string | null;
  created_at: string;
}

interface ActionRow {
  id: string;
  meeting_id: string;
  description: string;
  owner: string;
  priority: string;
  due_date: string;
  status: string;
  source_segment_id: string | null;
  created_at: string;
}

interface RiskRow {
  id: string;
  meeting_id: string;
  title: string;
  severity: string;
  mitigation: string;
  owner: string | null;
  source_segment_id: string | null;
  created_at: string;
}

export class MeetingStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string = ':memory:') {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (dir && dir !== '.') {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema(dbPath !== ':memory:');
  }

  private initSchema(enableWal: boolean): void {
    if (enableWal) {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meetings (
        id TEXT PRIMARY KEY,
        room_id TEXT NOT NULL,
        title TEXT NOT NULL,
        participants_json TEXT NOT NULL DEFAULT '[]',
        executive_summary TEXT NOT NULL DEFAULT '',
        sentiment_json TEXT NOT NULL DEFAULT '{"score":0,"label":"neutral","confidence":0.5}',
        key_topics_json TEXT NOT NULL DEFAULT '[]',
        engine_mode TEXT NOT NULL DEFAULT 'local',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS transcripts (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL,
        speaker TEXT NOT NULL,
        text TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        confidence REAL DEFAULT 0.95,
        FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS decisions (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL,
        summary TEXT NOT NULL,
        owner TEXT NOT NULL,
        impact TEXT NOT NULL,
        rationale TEXT,
        source_segment_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS action_items (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL,
        description TEXT NOT NULL,
        owner TEXT NOT NULL,
        priority TEXT NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        source_segment_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS risks (
        id TEXT PRIMARY KEY,
        meeting_id TEXT NOT NULL,
        title TEXT NOT NULL,
        severity TEXT NOT NULL,
        mitigation TEXT NOT NULL,
        owner TEXT,
        source_segment_id TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (meeting_id) REFERENCES meetings(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_transcripts_meeting ON transcripts(meeting_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_decisions_meeting ON decisions(meeting_id);
      CREATE INDEX IF NOT EXISTS idx_actions_meeting ON action_items(meeting_id);
      CREATE INDEX IF NOT EXISTS idx_risks_meeting ON risks(meeting_id);

      CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
        entity_type UNINDEXED,
        entity_id UNINDEXED,
        meeting_id UNINDEXED,
        meeting_title,
        content,
        owner,
        metadata_json UNINDEXED,
        created_at UNINDEXED
      );
    `);
  }

  public ensureMeeting(id: string, roomId?: string, title?: string): MeetingRecord {
    const existing = this.getMeeting(id);
    if (existing) {
      if (title && title.trim() && title !== existing.title) {
        const now = new Date().toISOString();
        this.db
          .prepare('UPDATE meetings SET title = ?, updated_at = ? WHERE id = ?')
          .run(title.trim(), now, id);
        return this.getMeeting(id)!;
      }
      return existing;
    }

    const now = new Date().toISOString();
    const resolvedRoom = roomId?.trim() || id;
    const resolvedTitle = title?.trim() || `Room ${resolvedRoom}`;
    const defaultSummary =
      'Awaiting live transcript input. Speak into your microphone, add a note, or run the Architecture Review Demo to stream AI insights.';

    this.db
      .prepare(
        `INSERT INTO meetings (
          id, room_id, title, participants_json, executive_summary,
          sentiment_json, key_topics_json, engine_mode, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        resolvedRoom,
        resolvedTitle,
        '[]',
        defaultSummary,
        JSON.stringify({ score: 0, label: 'neutral', confidence: 0.5 }),
        '[]',
        'local',
        now,
        now
      );

    return this.getMeeting(id)!;
  }

  public addParticipant(meetingId: string, displayName: string): void {
    const row = this.db
      .prepare('SELECT participants_json FROM meetings WHERE id = ?')
      .get(meetingId) as { participants_json: string } | undefined;
    if (!row) return;
    const participants: string[] = JSON.parse(row.participants_json);
    if (!participants.includes(displayName)) {
      participants.push(displayName);
      this.db
        .prepare('UPDATE meetings SET participants_json = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(participants), new Date().toISOString(), meetingId);
    }
  }

  public addTranscriptSegment(
    meetingId: string,
    segment: TranscriptSegment,
    title?: string
  ): TranscriptSegment {
    this.ensureMeeting(meetingId, meetingId, title);
    const normalized: TranscriptSegment = {
      ...segment,
      meetingId
    };

    this.db
      .prepare(
        `INSERT OR REPLACE INTO transcripts (id, meeting_id, speaker, text, timestamp, confidence)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        normalized.id,
        meetingId,
        normalized.speaker,
        normalized.text,
        normalized.timestamp,
        normalized.confidence ?? 0.95
      );

    this.addParticipant(meetingId, normalized.speaker);
    this.reindexMeetingSearch(meetingId);
    return normalized;
  }

  public getActionStatuses(meetingId: string): Map<string, ActionStatus> {
    const rows = this.db
      .prepare('SELECT id, status FROM action_items WHERE meeting_id = ?')
      .all(meetingId) as unknown as Array<{ id: string; status: string }>;
    const map = new Map<string, ActionStatus>();
    for (const r of rows) {
      map.set(r.id, r.status === 'done' ? 'done' : 'open');
    }
    return map;
  }

  public saveInsight(meetingId: string, insight: MeetingInsight): MeetingRecord {
    this.ensureMeeting(meetingId, meetingId, insight.title);
    const existingStatuses = this.getActionStatuses(meetingId);

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `UPDATE meetings
           SET title = ?, executive_summary = ?, sentiment_json = ?,
               key_topics_json = ?, engine_mode = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          insight.title,
          insight.executiveSummary,
          JSON.stringify(insight.sentiment),
          JSON.stringify(insight.keyTopics),
          insight.engineMode,
          insight.updatedAt,
          meetingId
        );

      this.db.prepare('DELETE FROM decisions WHERE meeting_id = ?').run(meetingId);
      const insertDec = this.db.prepare(
        `INSERT INTO decisions (id, meeting_id, summary, owner, impact, rationale, source_segment_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const d of insight.decisions) {
        insertDec.run(
          d.id,
          meetingId,
          d.summary,
          d.owner,
          d.impact,
          d.rationale ?? null,
          d.sourceSegmentId ?? null,
          d.createdAt
        );
      }

      this.db.prepare('DELETE FROM action_items WHERE meeting_id = ?').run(meetingId);
      const insertAct = this.db.prepare(
        `INSERT INTO action_items (id, meeting_id, description, owner, priority, due_date, status, source_segment_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const a of insight.actionItems) {
        const preservedStatus = existingStatuses.get(a.id) ?? a.status;
        insertAct.run(
          a.id,
          meetingId,
          a.description,
          a.owner,
          a.priority,
          a.dueDate,
          preservedStatus,
          a.sourceSegmentId ?? null,
          a.createdAt
        );
      }

      this.db.prepare('DELETE FROM risks WHERE meeting_id = ?').run(meetingId);
      const insertRisk = this.db.prepare(
        `INSERT INTO risks (id, meeting_id, title, severity, mitigation, owner, source_segment_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const r of insight.risks) {
        insertRisk.run(
          r.id,
          meetingId,
          r.title,
          r.severity,
          r.mitigation,
          r.owner ?? null,
          r.sourceSegmentId ?? null,
          r.createdAt
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.reindexMeetingSearch(meetingId);
    return this.getMeeting(meetingId)!;
  }

  public toggleActionItemStatus(
    meetingId: string,
    actionId: string,
    status: ActionStatus
  ): ActionItem | null {
    const res = this.db
      .prepare('UPDATE action_items SET status = ? WHERE id = ? AND meeting_id = ?')
      .run(status, actionId, meetingId);
    if (res.changes === 0) return null;

    this.db
      .prepare('UPDATE meetings SET updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), meetingId);

    const row = this.db
      .prepare('SELECT * FROM action_items WHERE id = ? AND meeting_id = ?')
      .get(actionId, meetingId) as unknown as ActionRow | undefined;

    if (!row) return null;
    this.reindexMeetingSearch(meetingId);
    return this.mapActionRow(row);
  }

  public getMeeting(id: string): MeetingRecord | null {
    const row = this.db
      .prepare('SELECT * FROM meetings WHERE id = ?')
      .get(id) as unknown as MeetingRow | undefined;
    if (!row) return null;

    const transcriptRows = this.db
      .prepare('SELECT * FROM transcripts WHERE meeting_id = ? ORDER BY timestamp ASC, rowid ASC')
      .all(id) as unknown as TranscriptRow[];

    const decisionRows = this.db
      .prepare('SELECT * FROM decisions WHERE meeting_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(id) as unknown as DecisionRow[];

    const actionRows = this.db
      .prepare('SELECT * FROM action_items WHERE meeting_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(id) as unknown as ActionRow[];

    const riskRows = this.db
      .prepare('SELECT * FROM risks WHERE meeting_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(id) as unknown as RiskRow[];

    const participants: string[] = JSON.parse(row.participants_json);
    const sentiment: SentimentSummary = JSON.parse(row.sentiment_json);
    const keyTopics: string[] = JSON.parse(row.key_topics_json);

    const transcripts: TranscriptSegment[] = transcriptRows.map((t) => ({
      id: t.id,
      meetingId: t.meeting_id,
      speaker: t.speaker,
      text: t.text,
      timestamp: t.timestamp,
      confidence: t.confidence ?? undefined
    }));

    const decisions: Decision[] = decisionRows.map((d) => ({
      id: d.id,
      meetingId: d.meeting_id,
      summary: d.summary,
      owner: d.owner,
      impact: d.impact as Decision['impact'],
      rationale: d.rationale ?? undefined,
      sourceSegmentId: d.source_segment_id ?? undefined,
      createdAt: d.created_at
    }));

    const actionItems: ActionItem[] = actionRows.map((a) => this.mapActionRow(a));

    const risks: RiskItem[] = riskRows.map((r) => ({
      id: r.id,
      meetingId: r.meeting_id,
      title: r.title,
      severity: r.severity as RiskItem['severity'],
      mitigation: r.mitigation,
      owner: r.owner ?? undefined,
      sourceSegmentId: r.source_segment_id ?? undefined,
      createdAt: r.created_at
    }));

    const insight: MeetingInsight = {
      meetingId: row.id,
      title: row.title,
      executiveSummary: row.executive_summary,
      decisions,
      actionItems,
      risks,
      sentiment,
      keyTopics,
      engineMode: (row.engine_mode === 'llm' ? 'llm' : 'local') as EngineMode,
      updatedAt: row.updated_at
    };

    return {
      id: row.id,
      roomId: row.room_id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      participants,
      transcripts,
      insight
    };
  }

  public listMeetings(): MeetingSummaryRow[] {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.room_id, m.title, m.participants_json, m.sentiment_json, m.updated_at,
          (SELECT COUNT(*) FROM transcripts t WHERE t.meeting_id = m.id) AS transcript_count,
          (SELECT COUNT(*) FROM decisions d WHERE d.meeting_id = m.id) AS decision_count,
          (SELECT COUNT(*) FROM action_items a WHERE a.meeting_id = m.id) AS action_count,
          (SELECT COUNT(*) FROM risks r WHERE r.meeting_id = m.id) AS risk_count
         FROM meetings m
         ORDER BY m.updated_at DESC`
      )
      .all() as unknown as Array<{
        id: string;
        room_id: string;
        title: string;
        participants_json: string;
        sentiment_json: string;
        updated_at: string;
        transcript_count: number;
        decision_count: number;
        action_count: number;
        risk_count: number;
      }>;

    return rows.map((r) => {
      const sentiment: SentimentSummary = JSON.parse(r.sentiment_json);
      return {
        id: r.id,
        roomId: r.room_id,
        title: r.title,
        participants: JSON.parse(r.participants_json),
        transcriptCount: Number(r.transcript_count),
        decisionCount: Number(r.decision_count),
        actionItemCount: Number(r.action_count),
        riskCount: Number(r.risk_count),
        sentimentLabel: sentiment.label,
        updatedAt: r.updated_at
      };
    });
  }

  public search(query: string, limit: number = 25): SearchResult[] {
    const trimmed = query.trim();
    if (!trimmed) return [];

    // Build safe FTS5 prefix query from alphanumeric/Unicode terms
    const tokens = trimmed
      .replace(/["'*^():-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 0);

    if (tokens.length === 0) return [];

    const ftsQuery = tokens.map((t) => `"${t}"*`).join(' AND ');

    let rows: Array<{
      entity_type: string;
      entity_id: string;
      meeting_id: string;
      meeting_title: string;
      content: string;
      owner: string;
      metadata_json: string;
      created_at: string;
    }> = [];

    try {
      rows = this.db
        .prepare(
          `SELECT entity_type, entity_id, meeting_id, meeting_title, content, owner, metadata_json, created_at
           FROM search_fts
           WHERE search_fts MATCH ?
           ORDER BY bm25(search_fts)
           LIMIT ?`
        )
        .all(ftsQuery, limit) as unknown as typeof rows;
    } catch {
      // Fallback to case-insensitive LIKE if FTS5 rejects a query edge case
      const likePattern = `%${trimmed}%`;
      rows = this.db
        .prepare(
          `SELECT entity_type, entity_id, meeting_id, meeting_title, content, owner, metadata_json, created_at
           FROM search_fts
           WHERE content LIKE ? OR owner LIKE ? OR meeting_title LIKE ?
           LIMIT ?`
        )
        .all(likePattern, likePattern, likePattern, limit) as unknown as typeof rows;
    }

    return rows.map((r) => ({
      type: r.entity_type as SearchResult['type'],
      id: r.entity_id,
      meetingId: r.meeting_id,
      meetingTitle: r.meeting_title,
      text: r.content,
      owner: r.owner || undefined,
      metadata: r.metadata_json ? JSON.parse(r.metadata_json) : undefined,
      createdAt: r.created_at
    }));
  }

  public exportMarkdown(meetingId: string): string | null {
    const record = this.getMeeting(meetingId);
    if (!record) return null;
    return formatMeetingMarkdown(record);
  }

  public close(): void {
    this.db.close();
  }

  private mapActionRow(row: ActionRow): ActionItem {
    return {
      id: row.id,
      meetingId: row.meeting_id,
      description: row.description,
      owner: row.owner,
      priority: row.priority as ActionItem['priority'],
      dueDate: row.due_date,
      status: row.status === 'done' ? 'done' : 'open',
      sourceSegmentId: row.source_segment_id ?? undefined,
      createdAt: row.created_at
    };
  }

  private reindexMeetingSearch(meetingId: string): void {
    const record = this.getMeeting(meetingId);
    if (!record) return;

    this.db.prepare('DELETE FROM search_fts WHERE meeting_id = ?').run(meetingId);
    const insert = this.db.prepare(
      `INSERT INTO search_fts (entity_type, entity_id, meeting_id, meeting_title, content, owner, metadata_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const d of record.insight.decisions) {
      insert.run(
        'decision',
        d.id,
        meetingId,
        record.title,
        d.rationale ? `${d.summary} (${d.rationale})` : d.summary,
        d.owner,
        JSON.stringify({ impact: d.impact }),
        d.createdAt
      );
    }

    for (const a of record.insight.actionItems) {
      insert.run(
        'action-item',
        a.id,
        meetingId,
        record.title,
        a.description,
        a.owner,
        JSON.stringify({ priority: a.priority, dueDate: a.dueDate, status: a.status }),
        a.createdAt
      );
    }

    for (const r of record.insight.risks) {
      insert.run(
        'risk',
        r.id,
        meetingId,
        record.title,
        `${r.title} — Mitigation: ${r.mitigation}`,
        r.owner ?? '',
        JSON.stringify({ severity: r.severity }),
        r.createdAt
      );
    }

    for (const t of record.transcripts) {
      insert.run(
        'transcript',
        t.id,
        meetingId,
        record.title,
        t.text,
        t.speaker,
        JSON.stringify({}),
        t.timestamp
      );
    }
  }
}
