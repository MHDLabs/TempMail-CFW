import { getDb } from "../storage/d1";
import type { AttachmentRow, Env, MessageRow } from "../types/env";

const MESSAGE_COLS =
  "id, inbox_id, message_id_header, from_addr, to_addr, subject, date, text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at, dedup_hash, skipped_attachments";

const ATTACHMENT_COLS =
  "id, message_id, filename, content_type, size_bytes, content_disposition, content_id, is_inline, created_at, data, telegram_file_id, status, suspicious, warning, attempts, error";

export async function findMessageByMessageId(
  env: Env,
  inboxId: string,
  messageIdHeader: string,
): Promise<{ id: string } | null> {
  const db = getDb(env);
  return db
    .prepare("SELECT id FROM messages WHERE inbox_id = ? AND message_id_header = ?")
    .bind(inboxId, messageIdHeader)
    .first<{ id: string }>();
}

export async function findMessageByDedupHash(
  env: Env,
  inboxId: string,
  dedupHash: string,
): Promise<{ id: string } | null> {
  const db = getDb(env);
  return db
    .prepare("SELECT id FROM messages WHERE inbox_id = ? AND dedup_hash = ?")
    .bind(inboxId, dedupHash)
    .first<{ id: string }>();
}

export async function countMessages(env: Env, inboxId: string): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare("SELECT COUNT(*) AS c FROM messages WHERE inbox_id = ?")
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
       WHERE id = ? AND message_count < ? AND expires_at > ? AND status = 'active'`,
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
      "UPDATE inboxes SET message_count = CASE WHEN message_count > 0 THEN message_count - 1 ELSE 0 END WHERE id = ?",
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
         text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at, dedup_hash, skipped_attachments)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.inbox_id,
      row.message_id_header,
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
      row.dedup_hash,
      row.skipped_attachments ?? 0,
    )
    .run();
}

export type NewAttachment = Omit<
  AttachmentRow,
  "data" | "telegram_file_id" | "status" | "suspicious" | "warning" | "attempts" | "error"
> & {
  data: ArrayBuffer | null;
  status: AttachmentRow["status"];
  suspicious: number;
  warning: string | null;
};

export async function insertAttachment(env: Env, row: NewAttachment): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `INSERT INTO attachments
        (id, message_id, filename, content_type, size_bytes, r2_key,
         content_disposition, content_id, is_inline, created_at,
         data, telegram_file_id, status, suspicious, warning, attempts, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, NULL)`,
    )
    .bind(
      row.id,
      row.message_id,
      row.filename,
      row.content_type,
      row.size_bytes,
      // Legacy NOT NULL UNIQUE column; not an object-store path.
      `meta:${row.id}`,
      row.content_disposition,
      row.content_id,
      row.is_inline,
      row.created_at,
      row.data,
      row.status,
      row.suspicious,
      row.warning,
    )
    .run();
}

export async function listAttachmentsForMessage(
  env: Env,
  messageId: string,
): Promise<AttachmentRow[]> {
  const db = getDb(env);
  const result = await db
    .prepare(
      `SELECT ${ATTACHMENT_COLS} FROM attachments WHERE message_id = ? ORDER BY created_at ASC, id ASC`,
    )
    .bind(messageId)
    .all<AttachmentRow>();
  return result.results ?? [];
}

export async function findAttachmentById(env: Env, id: string): Promise<AttachmentRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(`SELECT ${ATTACHMENT_COLS} FROM attachments WHERE id = ?`)
      .bind(id)
      .first<AttachmentRow>()) ?? null
  );
}

export async function markAttachmentDelivered(env: Env, id: string, fileId: string): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "UPDATE attachments SET telegram_file_id = ?, status = 'delivered', data = NULL, error = NULL WHERE id = ?",
    )
    .bind(fileId, id)
    .run();
}

export async function markAttachmentFailed(
  env: Env,
  id: string,
  error: string,
  attempts: number,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE attachments SET status = 'failed', error = ?, attempts = ? WHERE id = ?")
    .bind(error.slice(0, 500), attempts, id)
    .run();
}

// prettier-ignore
export async function markAttachmentSkipped(
  env: Env,
  id: string,
  reason: string,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE attachments SET status = 'skipped', error = ? WHERE id = ? AND status = 'pending'")
    .bind(reason.slice(0, 500), id)
    .run();
}

export async function resetAttachmentForRetry(env: Env, id: string): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE attachments SET status = 'pending', error = NULL, attempts = 0 WHERE id = ?")
    .bind(id)
    .run();
}

export async function findMessageById(env: Env, id: string): Promise<MessageRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(`SELECT ${MESSAGE_COLS} FROM messages WHERE id = ?`)
      .bind(id)
      .first<MessageRow>()) ?? null
  );
}

/** Neighbors in newest-first order: `newer` is the previous list item. */
export async function findNeighbors(
  env: Env,
  inboxId: string,
  message: MessageRow,
): Promise<{ newer: MessageRow | null; older: MessageRow | null }> {
  const db = getDb(env);
  const newer = await db
    .prepare(
      `SELECT ${MESSAGE_COLS} FROM messages WHERE inbox_id = ?
       AND (created_at > ? OR (created_at = ? AND id > ?))
       ORDER BY created_at ASC, id ASC LIMIT 1`,
    )
    .bind(inboxId, message.created_at, message.created_at, message.id)
    .first<MessageRow>();
  const older = await db
    .prepare(
      `SELECT ${MESSAGE_COLS} FROM messages WHERE inbox_id = ?
       AND (created_at < ? OR (created_at = ? AND id < ?))
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .bind(inboxId, message.created_at, message.created_at, message.id)
    .first<MessageRow>();
  return { newer: newer ?? null, older: older ?? null };
}

export type MessagePageCursor = { created_at: string; id: string };

export async function listMessagesPage(
  env: Env,
  inboxId: string,
  opts: { limit: number; cursor?: MessagePageCursor | null },
): Promise<{ rows: MessageRow[]; nextCursor: MessagePageCursor | null }> {
  const db = getDb(env);
  const limit = Math.min(Math.max(opts.limit, 1), 100);
  let result;
  if (opts.cursor) {
    result = await db
      .prepare(
        `SELECT ${MESSAGE_COLS}
         FROM messages
         WHERE inbox_id = ?
           AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(inboxId, opts.cursor.created_at, opts.cursor.created_at, opts.cursor.id, limit + 1)
      .all<MessageRow>();
  } else {
    result = await db
      .prepare(
        `SELECT ${MESSAGE_COLS}
         FROM messages
         WHERE inbox_id = ?
         ORDER BY created_at DESC, id DESC
         LIMIT ?`,
      )
      .bind(inboxId, limit + 1)
      .all<MessageRow>();
  }
  const raw = result.results ?? [];
  let nextCursor: MessagePageCursor | null = null;
  if (raw.length > limit) {
    const last = raw[limit - 1]!;
    nextCursor = { created_at: last.created_at, id: last.id };
    raw.length = limit;
  }
  return { rows: raw, nextCursor };
}

/** Simple predictable search across one user's inboxes, newest first. */
export async function searchMessages(
  env: Env,
  inboxIds: string[],
  likePattern: string,
  limit: number,
): Promise<MessageRow[]> {
  if (inboxIds.length === 0) return [];
  const db = getDb(env);
  const placeholders = inboxIds.map(() => "?").join(",");
  const result = await db
    .prepare(
      `SELECT ${MESSAGE_COLS} FROM messages
       WHERE inbox_id IN (${placeholders})
         AND (subject LIKE ? ESCAPE '\\' OR from_addr LIKE ? ESCAPE '\\' OR text_body LIKE ? ESCAPE '\\')
       ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .bind(...inboxIds, likePattern, likePattern, likePattern, limit)
    .all<MessageRow>();
  return result.results ?? [];
}

export async function countAllMessages(env: Env): Promise<number> {
  const db = getDb(env);
  const row = await db.prepare("SELECT COUNT(*) AS c FROM messages").first<{ c: number }>();
  return row?.c ?? 0;
}

export async function sumPendingAttachmentBytes(env: Env): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT COALESCE(SUM(size_bytes), 0) AS s FROM attachments WHERE status = 'pending' AND data IS NOT NULL",
    )
    .first<{ s: number }>();
  return row?.s ?? 0;
}

export async function countPendingAttachments(env: Env): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare("SELECT COUNT(*) AS c FROM attachments WHERE status = 'pending'")
    .first<{ c: number }>();
  return row?.c ?? 0;
}
