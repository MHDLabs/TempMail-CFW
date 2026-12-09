import { findInboxById } from "../repositories/inboxRepo";
import {
  findAttachmentById,
  findMessageById,
  listAttachmentsForMessage,
  markAttachmentDelivered,
  markAttachmentFailed,
  markAttachmentSkipped,
} from "../repositories/messageRepo";
import {
  claimDueOutbox,
  hasPendingNotify,
  markOutboxDone,
  markOutboxFailed,
  markOutboxRetry,
  tryClaimRow,
} from "../repositories/outboxRepo";
import { findUser } from "../repositories/usersRepo";
import { isExpired } from "./inboxService";
import { buildNewMailScreen } from "../telegram/screens";
import { sendScreen } from "../telegram/presenter";
import { TelegramPermanentError, TelegramRetryableError, type TelegramApi } from "../telegram/api";
import { escapeHtml } from "../utils/validation";
import { formatBytes, t, type Language } from "../i18n/index";
import type { Env, Settings } from "../types/env";
import { log } from "../utils/log";

/**
 * Durable outbox delivery (at-least-once).
 *
 * A crash after Telegram accepts a send but before D1 records success can
 * duplicate a notification on retry; D1 and Telegram share no transaction.
 * Rows are leased so concurrent workers never deliver the same row twice
 * in the normal case. Permanent Telegram errors fail fast; transient
 * errors retry with exponential backoff + jitter and honor `retry_after`.
 */
export function backoffDelaySeconds(attempts: number, retryAfterSeconds = 0): number {
  const jitter = Math.floor(Math.random() * 10);
  const backoff = Math.min(900, 10 * 2 ** Math.max(0, attempts));
  return Math.max(backoff + jitter, retryAfterSeconds);
}

export interface ProcessOutboxOptions {
  limit?: number;
  leaseSeconds?: number;
  chatId?: number;
  nowMs?: number;
}

export interface ProcessOutboxStats {
  claimed: number;
  done: number;
  retried: number;
  failed: number;
}

// prettier-ignore
export async function processOutbox(
  env: Env,
  api: TelegramApi,
  settings: Settings,
  opts: ProcessOutboxOptions = {},
): Promise<ProcessOutboxStats> {
  const limit = opts.limit ?? 10;
  const leaseSeconds = opts.leaseSeconds ?? 60;
  const nowMs = opts.nowMs;
  const nowIso = new Date(nowMs ?? Date.now()).toISOString();
  const stats: ProcessOutboxStats = { claimed: 0, done: 0, retried: 0, failed: 0 };

  const candidates = await claimDueOutbox(env, nowIso, limit, opts.chatId);
  for (const row of candidates) {
    const rowNowMs = nowMs ?? Date.now();
    const rowNowIso = new Date(rowNowMs).toISOString();
    const leasedUntil = new Date(rowNowMs + leaseSeconds * 1000).toISOString();
    const leaseToken = crypto.randomUUID();
    const claimed = await tryClaimRow(env, row.id, leasedUntil, rowNowIso, leaseToken);
    if (!claimed) continue;
    stats.claimed += 1;
    try {
      if (row.kind === "notify") {
        await deliverNotify(env, api, row);
      } else {
        await deliverAttachment(env, api, settings, row, rowNowMs);
      }
      await markOutboxDone(env, row.id, new Date().toISOString(), leaseToken);
      stats.done += 1;
    } catch (err) {
      const outcome = await handleDeliveryError(env, row, err, settings, rowNowMs, leaseToken);
      if (outcome === "retried") stats.retried += 1;
      else stats.failed += 1;
    }
  }
  return stats;
}

// prettier-ignore
async function handleDeliveryError(
  env: Env,
  row: { id: string; attempts: number; kind: string; attachment_id: string | null },
  err: unknown,
  settings: Settings,
  nowMs: number,
  leaseToken: string,
): Promise<"retried" | "failed"> {
  const errorText = err instanceof Error ? err.message : "unknown delivery error";
  const attempts = row.attempts + 1;
  const nowIso = new Date().toISOString();
  if (err instanceof TelegramPermanentError) {
    await markOutboxFailed(env, row.id, attempts, errorText, nowIso, leaseToken);
    if (row.kind === "attachment" && row.attachment_id) {
      await markAttachmentFailed(env, row.attachment_id, errorText, attempts);
    }
    log("warn", "outbox delivery failed permanently", { rowId: row.id, error: errorText });
    return "failed";
  }
  if (attempts >= settings.maxDeliveryAttempts) {
    await markOutboxFailed(env, row.id, attempts, errorText, nowIso, leaseToken);
    if (row.kind === "attachment" && row.attachment_id) {
      await markAttachmentFailed(env, row.attachment_id, errorText, attempts);
    }
    log("warn", "outbox delivery attempts exhausted", { rowId: row.id });
    return "failed";
  }
  const retryAfter = err instanceof TelegramRetryableError ? err.retryAfterSeconds : 0;
  const delay = backoffDelaySeconds(attempts, retryAfter);
  await markOutboxRetry(
    env,
    row.id,
    attempts,
    new Date(nowMs + delay * 1000).toISOString(),
    errorText,
    nowIso,
    leaseToken,
  );
  return "retried";
}

async function deliverNotify(
  env: Env,
  api: TelegramApi,
  row: { message_id: string | null; inbox_id: string | null; chat_id: number; payload: string },
): Promise<void> {
  if (!row.message_id || !row.inbox_id) return; // nothing to notify about
  const user = await findUser(env, row.chat_id);
  if (!user || user.status !== "approved") return; // disabled/removed: drop silently
  const inbox = await findInboxById(env, row.inbox_id);
  if (
    !inbox ||
    inbox.user_id !== row.chat_id ||
    isExpired(inbox.expires_at) ||
    inbox.status !== "active"
  ) {
    return;
  }
  const message = await findMessageById(env, row.message_id);
  if (!message || message.inbox_id !== row.inbox_id) return;
  const attachments = await listAttachmentsForMessage(env, message.id);
  let skipped = 0;
  try {
    skipped = (JSON.parse(row.payload) as { skippedAttachments?: number }).skippedAttachments ?? 0;
  } catch {
    skipped = 0;
  }
  const lang: Language = user.language === "en" ? "en" : "fa";
  const screen = await buildNewMailScreen(
    env,
    lang,
    user.telegram_id,
    inbox,
    message,
    attachments,
    skipped,
  );
  await sendScreen(api, row.chat_id, screen);
}

// prettier-ignore
async function deliverAttachment(
  env: Env,
  api: TelegramApi,
  settings: Settings,
  row: { message_id: string | null; attachment_id: string | null; chat_id: number },
  nowMs: number,
): Promise<void> {
  if (!row.attachment_id) return;
  // Keep ordering: the text notification goes first.
  if (row.message_id && (await hasPendingNotify(env, row.message_id))) {
    throw new TelegramRetryableError("notify row still pending", 30);
  }
  const attachment = await findAttachmentById(env, row.attachment_id);
  if (!attachment) return;
  if (
    attachment.status === "delivered" ||
    attachment.status === "skipped" ||
    attachment.status === "expired"
  ) {
    return;
  }
  const user = await findUser(env, row.chat_id);
  if (!user || user.status !== "approved") {
    await markAttachmentSkipped(env, attachment.id, "recipient is unavailable");
    return;
  }
  const message = row.message_id ? await findMessageById(env, row.message_id) : null;
  if (!message) {
    await markAttachmentSkipped(env, attachment.id, "source message is unavailable");
    return;
  }
  const inbox = await findInboxById(env, message.inbox_id);
  if (!inbox || inbox.user_id !== row.chat_id || isExpired(inbox.expires_at)) {
    await markAttachmentSkipped(env, attachment.id, "inbox is unavailable");
    return;
  }
  if (inbox.status !== "active") {
    await markAttachmentSkipped(env, attachment.id, "inbox is disabled");
    return;
  }

  const lang: Language = user.language === "en" ? "en" : "fa";
  const caption = attachmentCaption(
    lang,
    attachment.filename ?? "attachment",
    attachment.size_bytes,
    attachment.suspicious === 1,
  );

  let result;
  if (attachment.telegram_file_id) {
    result = await api.sendDocument({
      chatId: row.chat_id,
      file: { kind: "file_id", fileId: attachment.telegram_file_id },
      caption,
    });
  } else if (attachment.data) {
    if (attachment.data.byteLength > settings.maxAttachmentSizeBytes) {
      await markAttachmentFailed(
        env,
        attachment.id,
        "attachment over size limit at delivery",
        attachment.attempts,
      );
      throw new TelegramPermanentError("attachment over size limit", 400);
    }
    result = await api.sendDocument({
      chatId: row.chat_id,
      file: {
        kind: "upload",
        filename: attachment.filename ?? "attachment",
        content: attachment.data,
        contentType: attachment.content_type ?? "application/octet-stream",
      },
      caption,
    });
  } else {
    // BLOB expired before delivery: nothing to send.
    await markAttachmentFailed(env, attachment.id, "attachment bytes expired", attachment.attempts);
    throw new TelegramPermanentError("attachment bytes unavailable", 400);
  }

  const fileId = result.document?.file_id;
  if (!fileId) {
    throw new TelegramRetryableError("sendDocument returned no file_id");
  }
  await markAttachmentDelivered(env, attachment.id, fileId);
  void nowMs;
}

function attachmentCaption(
  lang: Language,
  filename: string,
  sizeBytes: number,
  suspicious: boolean,
): string {
  const safeName = escapeHtml(filename);
  const size = formatBytes(sizeBytes, lang);
  const warn = suspicious ? `\n${escapeHtml(t(lang, "attachmentSuspicious"))}` : "";
  return `${safeName} (${size})${warn}`;
}
