import { loadSettings } from "../config";
import { validateAttachment } from "../email/attachments";
import { parseMime, PayloadTooLargeError, readStreamBounded } from "../email/parse";
import { sanitizeHtml } from "../email/sanitizeHtml";
import { findInboxByAddress } from "../repositories/inboxRepo";
import {
  findMessageByDedupHash,
  findMessageByMessageId,
  releaseMessageSlot,
  sumPendingAttachmentBytes,
  tryReserveMessageSlot,
} from "../repositories/messageRepo";
import { resolveDomainForMail } from "../repositories/domainsRepo";
import { findUser } from "../repositories/usersRepo";
import { getDb } from "../storage/d1";
import { extractOtp } from "./otpExtractService";
import { isExpired, isUniqueConstraintError } from "./inboxService";
import type { Env, Settings } from "../types/env";
import { log } from "../utils/log";

export type IngestStatus = "stored" | "duplicate" | "rejected";

export interface IngestResult {
  status: IngestStatus;
  reason?: string;
  messageId?: string;
}

/**
 * Thrown for transient failures (D1 outage, storage errors). The email()
 * handler must let this propagate: Cloudflare answers with a temporary 4xx
 * and the sender retries. It must NOT call setReject() for these.
 */
export class TransientIngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TransientIngestError";
  }
}

function parseRecipientLocal(to: string): { local: string; domain: string } | null {
  const cleaned = to.trim().toLowerCase().replace(/^<|>$/g, "");
  const m = cleaned.match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) return null;
  return { local: m[1]!, domain: m[2]! };
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256BufferHex(input: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Ingest one Cloudflare Email Routing message.
 *
 * Failure semantics (Cloudflare Email Workers, verified 2026-12-08):
 *  - Permanent problems (bad recipient, unknown/disabled domain, unknown or
 *    expired inbox, oversize, unparseable MIME, mailbox full): call
 *    setReject() once and return "rejected". The sender gets a 5xx and
 *    must not retry the same delivery.
 *  - Transient problems (D1/storage failures after validation): throw
 *    TransientIngestError so the sender gets a 4xx and retries.
 *  - Duplicates (redelivery): return "duplicate" without rejecting; the
 *    message is already stored exactly once.
 *
 * Persistence is one D1 batch (message + attachments + outbox rows), so a
 * redelivery can never store the message without its notification job.
 */
export async function ingestEmail(
  message: ForwardableEmailMessage,
  env: Env,
  settingsOverride?: Settings,
): Promise<IngestResult> {
  const settings = settingsOverride ?? (await loadSettings(env));

  if (message.rawSize > settings.maxMessageSizeBytes) {
    message.setReject("Message too large");
    return { status: "rejected", reason: "too_large" };
  }

  const recipient = parseRecipientLocal(message.to);
  if (!recipient) {
    message.setReject("Invalid recipient");
    return { status: "rejected", reason: "invalid_recipient" };
  }

  const domain = await resolveDomainForMail(env, recipient.domain).catch((err) => {
    throw new TransientIngestError(
      `domain lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  });
  if (!domain || domain.is_active !== 1 || !settings) {
    message.setReject("Unknown domain");
    return { status: "rejected", reason: "unknown_domain" };
  }

  const address = `${recipient.local}@${recipient.domain}`;
  let inbox;
  try {
    inbox = await findInboxByAddress(env, address);
  } catch (err) {
    throw new TransientIngestError(
      `inbox lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }
  if (
    !inbox ||
    isExpired(inbox.expires_at) ||
    inbox.status !== "active" ||
    inbox.user_id === null
  ) {
    message.setReject("Mailbox does not exist");
    return { status: "rejected", reason: "inbox_not_found" };
  }
  // The owner's account state gates delivery: disabled users stop receiving
  // immediately, before any cleanup runs.
  let owner;
  try {
    owner = await findUser(env, inbox.user_id);
  } catch (err) {
    throw new TransientIngestError(
      `owner lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }
  if (!owner || owner.status !== "approved") {
    message.setReject("Mailbox does not exist");
    return { status: "rejected", reason: "inbox_not_found" };
  }

  let raw: ArrayBuffer;
  try {
    raw = await readStreamBounded(message.raw, settings.maxMessageSizeBytes);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      message.setReject("Message too large");
      return { status: "rejected", reason: "too_large" };
    }
    throw new TransientIngestError(
      `raw message stream failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }

  let parsed;
  try {
    parsed = await parseMime(raw, { maxAttachmentSizeBytes: settings.maxAttachmentSizeBytes });
  } catch (err) {
    log("error", "MIME parse failed", { error: err instanceof Error ? err.message : "unknown" });
    message.setReject("Unable to parse message");
    return { status: "rejected", reason: "parse_error" };
  }
  raw = new ArrayBuffer(0);

  // Primary dedupe: Message-ID scoped to the inbox. A missing Message-ID is
  // never treated as a match (senders may omit or reuse it).
  if (parsed.messageId) {
    let dup;
    try {
      dup = await findMessageByMessageId(env, inbox.id, parsed.messageId);
    } catch (err) {
      throw new TransientIngestError(
        `dedupe lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
      );
    }
    if (dup) {
      log("info", "duplicate message skipped", { inboxId: inbox.id });
      return { status: "duplicate" };
    }
  }

  const now = new Date().toISOString();
  let reserved: boolean;
  try {
    reserved = await tryReserveMessageSlot(env, inbox.id, settings.maxMessagesPerInbox, now);
  } catch (err) {
    throw new TransientIngestError(
      `slot reservation failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }
  if (!reserved) {
    message.setReject("Mailbox full");
    return { status: "rejected", reason: "mailbox_full" };
  }

  // Fallback dedupe for messages without a Message-ID: a content fingerprint.
  // Computed after slot reservation so a duplicate still releases its slot.
  let dedupHash: string | null = null;
  if (!parsed.messageId) {
    const attachmentFingerprints = await Promise.all(
      parsed.attachments.map(async (attachment) =>
        [
          attachment.filename,
          attachment.contentType,
          attachment.size,
          await sha256BufferHex(attachment.content),
        ].join(":"),
      ),
    );
    dedupHash = await sha256Hex(
      [
        parsed.from,
        parsed.subject,
        parsed.date ?? "",
        (parsed.text || "").slice(0, 2000),
        `skipped:${parsed.skippedAttachmentCount}`,
        ...attachmentFingerprints,
      ].join("\n"),
    );
    let dup;
    try {
      dup = await findMessageByDedupHash(env, inbox.id, dedupHash);
    } catch (err) {
      await releaseMessageSlot(env, inbox.id).catch(() => undefined);
      throw new TransientIngestError(
        `dedupe lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
      );
    }
    if (dup) {
      await releaseMessageSlot(env, inbox.id).catch(() => undefined);
      log("info", "duplicate message skipped (fingerprint)", { inboxId: inbox.id });
      return { status: "duplicate" };
    }
  }

  const messageId = crypto.randomUUID();
  const textBody = (parsed.text || "").slice(0, settings.maxBodyChars);
  const htmlBody = parsed.html ? sanitizeHtml(parsed.html, settings.maxBodyChars) : null;
  const otp = extractOtp({ subject: parsed.subject, text: textBody });

  // Attachment triage: content validation, per-message total cap, and the
  // global pending-BLOB quota. Dropped attachments are counted, never
  // silently hidden: the count reaches the notification and message view.
  let skipped = parsed.skippedAttachmentCount;
  const kept: Array<{
    id: string;
    filename: string;
    contentType: string;
    size: number;
    content: ArrayBuffer;
    suspicious: number;
    warning: string | null;
  }> = [];
  let keptTotal = 0;
  for (const att of parsed.attachments) {
    const check = validateAttachment({
      filename: att.filename,
      declaredType: att.contentType,
      content: att.content,
    });
    if (keptTotal + att.size > settings.maxAttachmentsTotalBytes) {
      skipped += 1;
      continue;
    }
    kept.push({
      id: crypto.randomUUID(),
      filename: att.filename.slice(0, 255),
      contentType: check.contentType.slice(0, 127),
      size: att.size,
      content: att.content,
      suspicious: check.suspicious ? 1 : 0,
      warning: check.warning,
    });
    keptTotal += att.size;
  }
  let pendingBytes = 0;
  try {
    pendingBytes = await sumPendingAttachmentBytes(env);
  } catch (err) {
    await releaseMessageSlot(env, inbox.id).catch(() => undefined);
    throw new TransientIngestError(
      `pending quota lookup failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }
  while (kept.length > 0 && pendingBytes + keptTotal > settings.maxPendingAttachmentBytes) {
    const dropped = kept.pop()!;
    keptTotal -= dropped.size;
    skipped += 1;
  }

  const db = getDb(env);
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO messages
          (id, inbox_id, message_id_header, from_addr, to_addr, subject, date,
           text_body, html_body, otp_code, otp_kind, otp_source, size_bytes, created_at, dedup_hash, skipped_attachments)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        messageId,
        inbox.id,
        parsed.messageId,
        parsed.from || message.from || null,
        address,
        (parsed.subject || "").slice(0, 998),
        parsed.date,
        textBody,
        htmlBody,
        otp?.code ?? null,
        otp?.kind ?? null,
        otp?.source ?? null,
        message.rawSize,
        now,
        dedupHash,
        skipped,
      ),
  ];
  for (const att of kept) {
    statements.push(
      db
        .prepare(
          `INSERT INTO attachments
            (id, message_id, filename, content_type, size_bytes, r2_key,
             content_disposition, content_id, is_inline, created_at,
             data, telegram_file_id, status, suspicious, warning, attempts, error)
           VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?, NULL, 'pending', ?, ?, 0, NULL)`,
        )
        .bind(
          att.id,
          messageId,
          att.filename,
          att.contentType,
          att.size,
          `meta:${att.id}`,
          now,
          att.content,
          att.suspicious,
          att.warning,
        ),
    );
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO notification_outbox
          (id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, error, created_at, updated_at)
         VALUES (?, 'notify', ?, ?, NULL, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        inbox.id,
        messageId,
        inbox.user_id,
        JSON.stringify({ messageId, skippedAttachments: skipped }),
        now,
        now,
        now,
      ),
  );
  for (const att of kept) {
    statements.push(
      db
        .prepare(
          `INSERT INTO notification_outbox
            (id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, error, created_at, updated_at)
           VALUES (?, 'attachment', ?, ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          inbox.id,
          messageId,
          att.id,
          inbox.user_id,
          JSON.stringify({ attachmentId: att.id, messageId }),
          now,
          now,
          now,
        ),
    );
  }

  try {
    await db.batch(statements);
  } catch (err) {
    await releaseMessageSlot(env, inbox.id).catch(() => undefined);
    if (isUniqueConstraintError(err)) {
      log("info", "duplicate on insert", { inboxId: inbox.id });
      return { status: "duplicate" };
    }
    throw new TransientIngestError(
      `message persist failed: ${err instanceof Error ? err.message : "unknown"}`,
    );
  }

  log("info", "email stored", {
    inboxId: inbox.id,
    messageId,
    attachments: kept.length,
    skippedAttachments: skipped,
    hasOtp: Boolean(otp),
  });
  return { status: "stored", messageId };
}
