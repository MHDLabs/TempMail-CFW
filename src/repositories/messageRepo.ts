import { getDb } from "../storage/d1";
import type { Env } from "../types/env";

export type MessageRow = {
  id: string;
  inbox_id: string;
  message_id: string | null; // RFC Message-ID header (maps to message_id_header column)
  from_addr: string | null;
  to_addr: string | null;
  subject: string | null;
  date: string | null;
  text_body: string | null;
  html_body: string | null;
  otp_code: string | null;
  otp_kind: string | null;
  otp_source: string | null;
  size_bytes: number | null;
  created_at: string;
};

export type AttachmentMetaRow = {
  id: string;
  message_id: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  content_disposition: string | null;
  content_id: string | null;
  is_inline: number;
  created_at: string;
};

export async function findMessageByMessageId(
  env: Env,
  inboxId: string,
  messageIdHeader: string,
): Promise<{ id: string } | null> {
  const db = getDb(env);
  return db
    .prepare(
      `SELECT id FROM messages WHERE inbox_id = ? AND message_id_header = ?`,
    )
    .bind(inboxId, messageIdHeader)
    .first<{ id: string }>();
}

export async function countMessages(env: Env, inboxId: string): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare(`SELECT COUNT(*) AS c FROM messages WHERE inbox_id = ?`)
    .bind(inboxId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

/**
 * Atomically reserve one message slot. Returns false if quota full or inbox missing/expired.
 */
export async function tryReserveMessageSlot(
  env: Env,
  inboxId: string,
  maxMessages: number,
  nowIso: string,
): Promise<boolean> {
  const db = getDb(env);
  const result = await db
    .prepare(
      `UPDATE inboxes
       SET message_count = message_count + 1
       WHERE id = ? AND message_count < ? AND expires_at > ?`,
    )
    .bind(inboxId, maxMessages, nowIso)
    .run();
  const changes = (result.meta as { changes?: number } | undefined)?.changes ?? 0;
  return changes > 0;
}

export async function releaseMessageSlot(env: Env, inboxId: string): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `UPDATE inboxes SET message_count = CASE WHEN message_count > 0 THEN message_count - 1 ELSE 0 END WHERE id = ?`,
    )
    .bind(inboxId)
    .run();
}

export async function insertMessage(env: Env, row: MessageRow): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `INSERT INTO messages
        (id, inbox_id, message_id_header, from_addr, to_addr, subject, date,
         text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.inbox_id,
      row.message_id,
      row.from_addr,
      row.to_addr,
      row.subject,
      row.date,
      row.text_body,
      row.html_body,
      row.otp_code,
      row.otp_kind,
      row.otp_source,
      row.size_bytes,
      row.created_at,
    )
    .run();
}

export async function insertAttachmentMeta(env: Env, row: AttachmentMetaRow): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `INSERT INTO attachments
        (id, message_id, filename, content_type, size_bytes, r2_key,
         content_disposition, content_id, is_inline, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.message_id,
      row.filename,
      row.content_type,
      row.size_bytes,
      // legacy NOT NULL unique column — not an object-store path
      `meta:${row.id}`,
      row.content_disposition,
      row.content_id,
      row.is_inline,
      row.created_at,
    )
    .run();
}

export async function listAttachmentsForMessage(
  env: Env,
  messageId: string,
): Promise<AttachmentMetaRow[]> {
  const db = getDb(env);
  const result = await db
    .prepare(
      `SELECT id, message_id, filename, content_type, size_bytes,
              content_disposition, content_id, is_inline, created_at
       FROM attachments WHERE message_id = ? ORDER BY created_at ASC`,
    )
    .bind(messageId)
    .all<AttachmentMetaRow>();
  return result.results ?? [];
}

export async function findMessageById(env: Env, id: string): Promise<MessageRow | null> {
  const db = getDb(env);
  const row = await db
    .prepare(
      `SELECT id, inbox_id, message_id_header, from_addr, to_addr, subject, date,
              text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at
       FROM messages WHERE id = ?`,
    )
    .bind(id)
    .first<{
      id: string;
      inbox_id: string;
      message_id_header: string | null;
      from_addr: string | null;
      to_addr: string | null;
      subject: string | null;
      date: string | null;
      text_body: string | null;
      html_body: string | null;
      otp_code: string | null;
      otp_kind: string | null;
      otp_source: string | null;
      size_bytes: number | null;
      created_at: string;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    inbox_id: row.inbox_id,
    message_id: row.message_id_header,
    from_addr: row.from_addr,
    to_addr: row.to_addr,
    subject: row.subject,
    date: row.date,
    text_body: row.text_body,
    html_body: row.html_body,
    otp_code: row.otp_code,
    otp_kind: row.otp_kind,
    otp_source: row.otp_source,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
  };
}

export type MessagePageCursor = { created_at: string; id: string };

export async function listMessagesPage(
  env: Env,
  inboxId: string,
  opts: { limit: number; cursor?: MessagePageCursor | null },
): Promise<{ rows: MessageRow[]; nextCursor: MessagePageCursor | null }> {
  const db = getDb(env);
  const limit = Math.min(Math.max(opts.limit, 1), 100);
  type DbMsg = {
    id: string;
    inbox_id: string;
    message_id_header: string | null;
    from_addr: string | null;
    to_addr: string | null;
    subject: string | null;
    date: string | null;
    text_body: string | null;
    html_body: string | null;
    otp_code: string | null;
    otp_kind: string | null;
    otp_source: string | null;
    size_bytes: number | null;
    created_at: string;
  };

  let result;
  if (opts.cursor) {
    result = await db
      .prepare(
        `SELECT id, inbox_id, message_id_header, from_addr, to_addr, subject, date,
                text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at
         FROM messages
         WHERE inbox_id = ?
           AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(inboxId, opts.cursor.created_at, opts.cursor.created_at, opts.cursor.id, limit + 1)
      .all<DbMsg>();
  } else {
    result = await db
      .prepare(
        `SELECT id, inbox_id, message_id_header, from_addr, to_addr, subject, date,
                text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at
         FROM messages
         WHERE inbox_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(inboxId, limit + 1)
      .all<DbMsg>();
  }
  const raw = result.results ?? [];
  let nextCursor: MessagePageCursor | null = null;
  if (raw.length > limit) {
    const last = raw[limit - 1]!;
    nextCursor = { created_at: last.created_at, id: last.id };
    raw.length = limit;
  }
  const rows: MessageRow[] = raw.map((r) => ({
    id: r.id,
    inbox_id: r.inbox_id,
    message_id: r.message_id_header,
    from_addr: r.from_addr,
    to_addr: r.to_addr,
    subject: r.subject,
    date: r.date,
    text_body: r.text_body,
    html_body: r.html_body,
    otp_code: r.otp_code,
    otp_kind: r.otp_kind,
    otp_source: r.otp_source,
    size_bytes: r.size_bytes,
    created_at: r.created_at,
  }));
  return { rows, nextCursor };
}
