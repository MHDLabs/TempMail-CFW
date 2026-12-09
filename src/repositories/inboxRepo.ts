import { getDb } from "../storage/d1";
import type { DomainRow, Env, InboxRow } from "../types/env";

const INBOX_COLS =
  "id, domain_id, local_part, address, token_hash, created_at, expires_at, message_count, user_id, status, display_name";

export async function ensureDomain(env: Env, domainName: string): Promise<DomainRow> {
  const db = getDb(env);
  const existing = await db
    .prepare("SELECT id, name, created_at, is_active, updated_at FROM domains WHERE name = ?")
    .bind(domainName)
    .first<DomainRow>();
  if (existing) return existing;

  const id = crypto.randomUUID();
  const created_at = new Date().toISOString();
  try {
    await db
      .prepare("INSERT INTO domains (id, name, created_at, is_active) VALUES (?, ?, ?, 1)")
      .bind(id, domainName, created_at)
      .run();
  } catch {
    // Race: another request inserted the same domain.
    const again = await db
      .prepare("SELECT id, name, created_at, is_active, updated_at FROM domains WHERE name = ?")
      .bind(domainName)
      .first<DomainRow>();
    if (again) return again;
    throw new Error("Failed to ensure domain");
  }
  return { id, name: domainName, created_at, is_active: 1, updated_at: null };
}

export async function findInboxByLocalPart(
  env: Env,
  domainId: string,
  localPart: string,
): Promise<InboxRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(`SELECT ${INBOX_COLS} FROM inboxes WHERE domain_id = ? AND local_part = ?`)
      .bind(domainId, localPart)
      .first<InboxRow>()) ?? null
  );
}

export async function findInboxByAddress(env: Env, address: string): Promise<InboxRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(`SELECT ${INBOX_COLS} FROM inboxes WHERE address = ?`)
      .bind(address)
      .first<InboxRow>()) ?? null
  );
}

export async function findInboxById(env: Env, id: string): Promise<InboxRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(`SELECT ${INBOX_COLS} FROM inboxes WHERE id = ?`)
      .bind(id)
      .first<InboxRow>()) ?? null
  );
}

/** Ownership-checked read: returns null unless the inbox belongs to the user. */
export async function findOwnedInbox(
  env: Env,
  userId: number,
  inboxId: string,
): Promise<InboxRow | null> {
  const row = await findInboxById(env, inboxId);
  if (!row || row.user_id !== userId) return null;
  return row;
}

export async function insertInbox(env: Env, row: InboxRow): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      `INSERT INTO inboxes
        (id, domain_id, local_part, address, token_hash, created_at, expires_at, message_count, user_id, status, display_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.domain_id,
      row.local_part,
      row.address,
      row.token_hash,
      row.created_at,
      row.expires_at,
      row.message_count,
      row.user_id,
      row.status,
      row.display_name,
    )
    .run();
}

export async function countActiveInboxes(
  env: Env,
  userId: number,
  nowIso: string,
): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT COUNT(*) AS c FROM inboxes WHERE user_id = ? AND status = 'active' AND expires_at > ?",
    )
    .bind(userId, nowIso)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

export async function searchOwnedInboxes(
  env: Env,
  userId: number,
  query: string,
  opts: { limit: number; offset: number },
): Promise<{ rows: InboxRow[]; total: number }> {
  const db = getDb(env);
  const pattern = `%${query.toLowerCase()}%`;
  const where = "user_id = ? AND (lower(COALESCE(display_name, '')) LIKE ? OR lower(address) LIKE ?)";
  const [rows, count] = await Promise.all([
    db
      .prepare(`SELECT ${INBOX_COLS} FROM inboxes WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(userId, pattern, pattern, opts.limit, opts.offset)
      .all<InboxRow>(),
    db
      .prepare(`SELECT COUNT(*) AS c FROM inboxes WHERE ${where}`)
      .bind(userId, pattern, pattern)
      .first<{ c: number }>(),
  ]);
  return { rows: rows.results ?? [], total: count?.c ?? 0 };
}
export async function listOwnedInboxes(
  env: Env,
  userId: number,
  opts: { limit: number; offset: number },
): Promise<InboxRow[]> {");
  const pattern = `%${escaped}%`;
  const where =
    "user_id = ? AND (lower(COALESCE(display_name, '')) LIKE ? ESCAPE '\\\\' OR lower(address) LIKE ? ESCAPE '\\\\')";
  const [rows, count] = await Promise.all([
    db
      .prepare(`SELECT ${INBOX_COLS} FROM inboxes WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(userId, pattern, pattern, opts.limit, opts.offset)
      .all<InboxRow>(),
    db
      .prepare(`SELECT COUNT(*) AS c FROM inboxes WHERE ${where}`)
      .bind(userId, pattern, pattern)
      .first<{ c: number }>(),
  ]);
  return { rows: rows.results ?? [], total: count?.c ?? 0 };
}

export async function listOwnedInboxes(
  env: Env,
  userId: number,
  opts: { limit: number; offset: number },
): Promise<InboxRow[]> {
  const db = getDb(env);
  const res = await db
    .prepare(
      `SELECT ${INBOX_COLS} FROM inboxes WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    )
    .bind(userId, opts.limit, opts.offset)
    .all<InboxRow>();
  return res.results ?? [];
}

export async function updateInboxExpiry(
  env: Env,
  inboxId: string,
  expiresAt: string,
): Promise<void> {
  const db = getDb(env);
  await db.prepare("UPDATE inboxes SET expires_at = ? WHERE id = ?").bind(expiresAt, inboxId).run();
}

export async function setInboxStatus(
  env: Env,
  inboxId: string,
  status: "active" | "disabled",
): Promise<void> {
  const db = getDb(env);
  await db.prepare("UPDATE inboxes SET status = ? WHERE id = ?").bind(status, inboxId).run();
}

/** Delete an inbox and everything attached to it (messages, attachments, outbox rows). Idempotent. */
export async function purgeInbox(env: Env, inboxId: string): Promise<void> {
  const db = getDb(env);
  await db.prepare("DELETE FROM notification_outbox WHERE inbox_id = ?").bind(inboxId).run();
  await db
    .prepare(
      "DELETE FROM attachments WHERE message_id IN (SELECT id FROM messages WHERE inbox_id = ?)",
    )
    .bind(inboxId)
    .run();
  await db.prepare("DELETE FROM messages WHERE inbox_id = ?").bind(inboxId).run();
  await db.prepare("DELETE FROM inboxes WHERE id = ?").bind(inboxId).run();
}

export async function listExpiredInboxIds(
  env: Env,
  nowIso: string,
  limit: number,
): Promise<string[]> {
  const db = getDb(env);
  const res = await db
    .prepare("SELECT id FROM inboxes WHERE expires_at <= ? ORDER BY expires_at ASC LIMIT ?")
    .bind(nowIso, limit)
    .all<{ id: string }>();
  return (res.results ?? []).map((r) => r.id);
}

export async function listInboxIdsForDisabledUsers(env: Env, limit: number): Promise<string[]> {
  const db = getDb(env);
  const res = await db
    .prepare(
      `SELECT i.id AS id FROM inboxes i
       JOIN users u ON u.telegram_id = i.user_id
       WHERE u.status = 'disabled' LIMIT ?`,
    )
    .bind(limit)
    .all<{ id: string }>();
  return (res.results ?? []).map((r) => r.id);
}

export async function countInboxes(
  env: Env,
  nowIso: string,
): Promise<{ active: number; total: number }> {
  const db = getDb(env);
  const active = await db
    .prepare("SELECT COUNT(*) AS c FROM inboxes WHERE status = 'active' AND expires_at > ?")
    .bind(nowIso)
    .first<{ c: number }>();
  const total = await db.prepare("SELECT COUNT(*) AS c FROM inboxes").first<{ c: number }>();
  return { active: active?.c ?? 0, total: total?.c ?? 0 };
}
