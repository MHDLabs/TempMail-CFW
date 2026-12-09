import { getDb } from "../storage/d1";
import type { Env, Language, UserRow } from "../types/env";

export async function findUser(env: Env, telegramId: number): Promise<UserRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare(
        "SELECT telegram_id, username, first_name, language, status, is_admin, created_at, updated_at, last_seen_at, note FROM users WHERE telegram_id = ?",
      )
      .bind(telegramId)
      .first<UserRow>()) ?? null
  );
}

export async function createUser(
  env: Env,
  input: {
    telegramId: number;
    username?: string | null;
    firstName?: string | null;
    status: UserRow["status"];
    isAdmin: boolean;
    language: Language;
  },
): Promise<UserRow> {
  const db = getDb(env);
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO users (telegram_id, username, first_name, language, status, is_admin, created_at, updated_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(
      input.telegramId,
      input.username ?? null,
      input.firstName ?? null,
      input.language,
      input.status,
      input.isAdmin ? 1 : 0,
      now,
      now,
      now,
    )
    .run();
  const row = await findUser(env, input.telegramId);
  if (!row) throw new Error("user insert had no effect");
  return row;
}

export async function upsertUserPresence(
  env: Env,
  input: {
    telegramId: number;
    username?: string | null;
    firstName?: string | null;
    isAdmin: boolean;
  },
): Promise<UserRow> {
  const existing = await findUser(env, input.telegramId);
  const now = new Date().toISOString();
  if (existing) {
    const db = getDb(env);
    await db
      .prepare(
        "UPDATE users SET username = ?, first_name = ?, last_seen_at = ?, updated_at = ?, is_admin = ? WHERE telegram_id = ?",
      )
      .bind(
        input.username ?? existing.username,
        input.firstName ?? existing.first_name,
        now,
        now,
        input.isAdmin ? 1 : 0,
        input.telegramId,
      )
      .run();
    return (await findUser(env, input.telegramId))!;
  }
  return createUser(env, {
    telegramId: input.telegramId,
    username: input.username,
    firstName: input.firstName,
    status: input.isAdmin ? "approved" : "pending",
    isAdmin: input.isAdmin,
    language: "fa",
  });
}

export async function setUserStatus(
  env: Env,
  telegramId: number,
  status: UserRow["status"],
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE users SET status = ?, updated_at = ? WHERE telegram_id = ?")
    .bind(status, new Date().toISOString(), telegramId)
    .run();
}

export async function setUserLanguage(
  env: Env,
  telegramId: number,
  language: Language,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE users SET language = ?, updated_at = ? WHERE telegram_id = ?")
    .bind(language, new Date().toISOString(), telegramId)
    .run();
}

// prettier-ignore
export async function deleteUser(env: Env, telegramId: number): Promise<void> {
  const db = getDb(env);
  const inboxIds = "SELECT id FROM inboxes WHERE user_id = ?";
  const messageIds = "SELECT id FROM messages WHERE inbox_id IN (" + inboxIds + ")";
  await db.batch([
    db
      .prepare("DELETE FROM notification_outbox WHERE chat_id = ? OR inbox_id IN (" + inboxIds + ")")
      .bind(telegramId, telegramId),
    db
      .prepare("DELETE FROM attachments WHERE message_id IN (" + messageIds + ")")
      .bind(telegramId),
    db.prepare("DELETE FROM messages WHERE inbox_id IN (" + inboxIds + ")").bind(telegramId),
    db.prepare("DELETE FROM inboxes WHERE user_id = ?").bind(telegramId),
    db.prepare("DELETE FROM user_limits WHERE telegram_id = ?").bind(telegramId),
    db.prepare("DELETE FROM ui_state WHERE telegram_id = ?").bind(telegramId),
    db.prepare("DELETE FROM callbacks WHERE owner_id = ?").bind(telegramId),
    db.prepare("DELETE FROM users WHERE telegram_id = ?").bind(telegramId),
  ]);
}

export async function listUsers(
  env: Env,
  opts: { limit: number; offset: number; status?: UserRow["status"] },
): Promise<UserRow[]> {
  const db = getDb(env);
  const base =
    "SELECT telegram_id, username, first_name, language, status, is_admin, created_at, updated_at, last_seen_at, note FROM users";
  const res = opts.status
    ? await db
        .prepare(`${base} WHERE status = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`)
        .bind(opts.status, opts.limit, opts.offset)
        .all<UserRow>()
    : await db
        .prepare(`${base} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
        .bind(opts.limit, opts.offset)
        .all<UserRow>();
  return res.results ?? [];
}

export async function countUsersByStatus(env: Env): Promise<Record<UserRow["status"], number>> {
  const db = getDb(env);
  const res = await db
    .prepare("SELECT status, COUNT(*) AS c FROM users GROUP BY status")
    .all<{ status: UserRow["status"]; c: number }>();
  const out: Record<UserRow["status"], number> = { pending: 0, approved: 0, disabled: 0 };
  for (const row of res.results ?? []) out[row.status] = row.c;
  return out;
}

export async function getUserLimitOverride(
  env: Env,
  telegramId: number,
): Promise<{ maxActiveInboxes: number | null; maxLifetimeSeconds: number | null }> {
  const db = getDb(env);
  const row = await db
    .prepare(
      "SELECT max_active_inboxes, max_lifetime_seconds FROM user_limits WHERE telegram_id = ?",
    )
    .bind(telegramId)
    .first<{ max_active_inboxes: number | null; max_lifetime_seconds: number | null }>();
  return {
    maxActiveInboxes: row?.max_active_inboxes ?? null,
    maxLifetimeSeconds: row?.max_lifetime_seconds ?? null,
  };
}

export async function setUserLimitOverride(
  env: Env,
  telegramId: number,
  input: { maxActiveInboxes: number | null; maxLifetimeSeconds: number | null },
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "INSERT INTO user_limits (telegram_id, max_active_inboxes, max_lifetime_seconds, updated_at) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(telegram_id) DO UPDATE SET max_active_inboxes = excluded.max_active_inboxes, max_lifetime_seconds = excluded.max_lifetime_seconds, updated_at = excluded.updated_at",
    )
    .bind(telegramId, input.maxActiveInboxes, input.maxLifetimeSeconds, new Date().toISOString())
    .run();
}

export async function auditLog(
  env: Env,
  actorId: number,
  action: string,
  target: string | null,
  detail: string | null,
): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "INSERT INTO audit_log (id, actor_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(crypto.randomUUID(), actorId, action, target, detail, new Date().toISOString())
    .run();
}
