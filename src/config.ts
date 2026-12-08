import { getDb } from "./storage/d1";
import type { Env, Settings } from "./types/env";
import { SETTING_DEFAULTS, SETTING_KEYS } from "./types/env";

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

/** Environment-variable seed values for settings (fallback only). */
function envSeed(env: Env): Partial<Settings> {
  return {
    defaultLifetimeSeconds: parsePositiveInt(
      env.INBOX_TTL_SECONDS,
      SETTING_DEFAULTS.defaultLifetimeSeconds,
    ),
    minLifetimeSeconds: parsePositiveInt(
      env.MIN_LIFETIME_SECONDS,
      SETTING_DEFAULTS.minLifetimeSeconds,
    ),
    maxLifetimeSeconds: parsePositiveInt(
      env.MAX_LIFETIME_SECONDS,
      SETTING_DEFAULTS.maxLifetimeSeconds,
    ),
    maxActiveInboxesPerUser: parsePositiveInt(
      env.MAX_ACTIVE_INBOXES,
      SETTING_DEFAULTS.maxActiveInboxesPerUser,
    ),
    maxMessagesPerInbox: parsePositiveInt(
      env.MAX_MESSAGES_PER_INBOX,
      SETTING_DEFAULTS.maxMessagesPerInbox,
    ),
    maxMessageSizeBytes: parsePositiveInt(
      env.MAX_MESSAGE_SIZE_BYTES,
      SETTING_DEFAULTS.maxMessageSizeBytes,
    ),
    maxBodyChars: parsePositiveInt(env.MAX_BODY_CHARS, SETTING_DEFAULTS.maxBodyChars),
    maxNameLength: parsePositiveInt(env.MAX_NAME_LENGTH, SETTING_DEFAULTS.maxNameLength),
    maxAttachmentSizeBytes: parsePositiveInt(
      env.MAX_ATTACHMENT_SIZE_BYTES,
      SETTING_DEFAULTS.maxAttachmentSizeBytes,
    ),
    maxAttachmentsTotalBytes: parsePositiveInt(
      env.MAX_ATTACHMENTS_TOTAL_BYTES,
      SETTING_DEFAULTS.maxAttachmentsTotalBytes,
    ),
    maxPendingAttachmentBytes: parsePositiveInt(
      env.MAX_PENDING_ATTACHMENT_BYTES,
      SETTING_DEFAULTS.maxPendingAttachmentBytes,
    ),
    maxDeliveryAttempts: parsePositiveInt(
      env.MAX_DELIVERY_ATTEMPTS,
      SETTING_DEFAULTS.maxDeliveryAttempts,
    ),
  };
}

/**
 * Load effective settings: D1 `settings` rows (admin-managed) win over
 * environment seeds, which win over hardcoded defaults. Read-only: this
 * never writes, so the email path stays free of seeding side effects.
 * Throws when the DB is unreachable or the settings table is missing
 * (migration not applied) — callers treat that as a transient failure.
 */
export async function loadSettings(env: Env): Promise<Settings> {
  const seed = envSeed(env);
  const merged: Settings = { ...SETTING_DEFAULTS, ...seed };
  const db = getDb(env);
  let rows: Array<{ key: string; value: string }> = [];
  try {
    const res = await db
      .prepare("SELECT key, value FROM settings")
      .all<{ key: string; value: string }>();
    rows = res.results ?? [];
  } catch (err) {
    // A missing settings table means migrations have not run; surface it as
    // a transient/operational failure, never as silently-defaulted config.
    throw new Error(`settings unavailable: ${err instanceof Error ? err.message : "unknown"}`);
  }
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  for (const [field, key] of Object.entries(SETTING_KEYS) as Array<[keyof Settings, string]>) {
    const raw = byKey.get(key);
    if (raw === undefined) continue;
    const n = Number.parseInt(raw, 10);
    if (Number.isFinite(n) && n > 0) merged[field] = n;
  }
  // Invariant: min <= default <= max. Clamp defensively so a bad admin
  // value can never create an unsatisfiable lifetime choice.
  if (merged.minLifetimeSeconds > merged.maxLifetimeSeconds) {
    merged.minLifetimeSeconds = merged.maxLifetimeSeconds;
  }
  if (merged.defaultLifetimeSeconds < merged.minLifetimeSeconds) {
    merged.defaultLifetimeSeconds = merged.minLifetimeSeconds;
  }
  if (merged.defaultLifetimeSeconds > merged.maxLifetimeSeconds) {
    merged.defaultLifetimeSeconds = merged.maxLifetimeSeconds;
  }
  return merged;
}

/** Persist one admin-managed setting. Values are validated by the caller. */
export async function saveSetting(env: Env, key: keyof Settings, value: number): Promise<void> {
  const db = getDb(env);
  await db
    .prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(SETTING_KEYS[key], String(value), new Date().toISOString())
    .run();
}

/** Seed domains configured in the environment, as plain names. */
export function seedDomains(env: Env): string[] {
  return (env.EMAIL_DOMAINS ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

export function parseAdminId(env: Env): number | null {
  const raw = env.TELEGRAM_ADMIN_ID;
  if (!raw || !/^[0-9]+$/.test(raw.trim())) return null;
  const id = Number(raw.trim());
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function isAdmin(env: Env, telegramId: number): boolean {
  const adminId = parseAdminId(env);
  return adminId !== null && adminId === telegramId;
}

export function requireTelegramConfig(env: Env): {
  token: string;
  adminId: number;
  webhookSecret: string;
} {
  const token = env.TELEGRAM_BOT_TOKEN;
  const adminId = parseAdminId(env);
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET;
  if (!token || adminId === null || !webhookSecret) {
    throw new Error(
      "Telegram configuration incomplete: TELEGRAM_BOT_TOKEN, TELEGRAM_ADMIN_ID and TELEGRAM_WEBHOOK_SECRET are required",
    );
  }
  return { token, adminId, webhookSecret };
}
