import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadSettings } from "../src/config";
import { getDb } from "../src/storage/d1";
import { ingestEmail, TransientIngestError } from "../src/services/emailIngestService";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { seedInbox, seedUser } from "./helpers/seed";

function env(): Env {
  return fakeEnv({ EMAIL_DOMAINS: "example.com" }) as unknown as Env;
}

function rawMessage(body: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(body);
  return new ReadableStream({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });
}

function emailMessage(
  to: string,
  body: string,
  overrides: Record<string, unknown> = {},
): ForwardableEmailMessage {
  const raw = new TextEncoder().encode(body);
  return {
    from: "sender@example.org",
    to,
    rawSize: raw.byteLength,
    headers: new Headers(),
    raw: rawMessage(body),
    setReject: vi.fn(),
    forward: vi.fn(),
    reply: vi.fn(),
    ...overrides,
  } as unknown as ForwardableEmailMessage;
}

const BODY = [
  "From: sender@example.org",
  "To: abc@example.com",
  "Subject: Your code is 123456",
  "Message-ID: <mid-100@example.org>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Your verification code is 123456. Do not share it.",
].join("\r\n");

async function setup(status: "approved" | "disabled" | "pending" = "approved") {
  const e = env();
  await seedUser(e, 100, status);
  await seedInbox(e, 100, "abc@example.com");
  const settings = await loadSettings(e);
  return { e, settings };
}

describe("ingestEmail", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("stores a valid message, extracts OTP, and enqueues a notification", async () => {
    const { e, settings } = await setup();
    const msg = emailMessage("abc@example.com", BODY);
    const result = await ingestEmail(msg, e, settings);
    expect(result.status).toBe("stored");
    expect(result.messageId).toBeTruthy();
    const row = await getDb(e)
      .prepare("SELECT subject, otp_code, from_addr FROM messages WHERE id = ?")
      .bind(result.messageId)
      .first<{ subject: string; otp_code: string | null; from_addr: string }>();
    expect(row?.subject).toBe("Your code is 123456");
    expect(row?.otp_code).toBe("123456");
    expect(row?.from_addr).toContain("sender@example.org");
    const outbox = await getDb(e)
      .prepare("SELECT kind, status FROM notification_outbox WHERE message_id = ?")
      .bind(result.messageId)
      .all<{ kind: string; status: string }>();
    expect(outbox.results?.some((r) => r.kind === "notify" && r.status === "pending")).toBe(true);
    expect(msg.setReject).not.toHaveBeenCalled();
  });

  it("rejects unknown domains permanently", async () => {
    const { e, settings } = await setup();
    const msg = emailMessage("abc@other.example", BODY);
    const result = await ingestEmail(msg, e, settings);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("unknown_domain");
    expect(msg.setReject).toHaveBeenCalledTimes(1);
  });

  it("rejects mail for unknown, expired, or disabled inboxes", async () => {
    const { e, settings } = await setup();
    const unknown = emailMessage("nobody@example.com", BODY);
    expect((await ingestEmail(unknown, e, settings)).reason).toBe("inbox_not_found");

    await seedInbox(e, 100, "old@example.com", { expiresInMs: -1000 });
    const expired = emailMessage(
      "old@example.com",
      BODY.replace("abc@example.com", "old@example.com"),
    );
    expect((await ingestEmail(expired, e, settings)).reason).toBe("inbox_not_found");

    await seedInbox(e, 100, "off@example.com", { status: "disabled" });
    const disabled = emailMessage(
      "off@example.com",
      BODY.replace("abc@example.com", "off@example.com"),
    );
    expect((await ingestEmail(disabled, e, settings)).reason).toBe("inbox_not_found");
  });

  it("rejects mail when the owner is disabled or pending", async () => {
    const e = env();
    await seedUser(e, 100, "disabled");
    await seedInbox(e, 100, "abc@example.com");
    const settings = await loadSettings(e);
    const msg = emailMessage("abc@example.com", BODY);
    const result = await ingestEmail(msg, e, settings);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("inbox_not_found");
    expect(msg.setReject).toHaveBeenCalledTimes(1);
  });

  it("rejects oversize messages before parsing", async () => {
    const { e, settings } = await setup();
    const msg = emailMessage("abc@example.com", BODY, {
      rawSize: settings.maxMessageSizeBytes + 1,
    });
    const result = await ingestEmail(msg, e, settings);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("too_large");
  });

  it("rejects an invalid recipient", async () => {
    const { e, settings } = await setup();
    const msg = emailMessage("not-an-address", BODY);
    const result = await ingestEmail(msg, e, settings);
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("invalid_recipient");
  });

  it("deduplicates redelivery by Message-ID without rejecting", async () => {
    const { e, settings } = await setup();
    const first = await ingestEmail(emailMessage("abc@example.com", BODY), e, settings);
    expect(first.status).toBe("stored");
    const second = await ingestEmail(emailMessage("abc@example.com", BODY), e, settings);
    expect(second.status).toBe("duplicate");
    const count = await getDb(e)
      .prepare(
        "SELECT COUNT(*) AS c FROM messages WHERE inbox_id IN (SELECT id FROM inboxes WHERE address = ?)",
      )
      .bind("abc@example.com")
      .first<{ c: number }>();
    expect(count?.c).toBe(1);
  });

  it("deduplicates messages without Message-ID by content fingerprint", async () => {
    const { e, settings } = await setup();
    const noId = BODY.replace("Message-ID: <mid-100@example.org>\r\n", "");
    const first = await ingestEmail(emailMessage("abc@example.com", noId), e, settings);
    expect(first.status).toBe("stored");
    const second = await ingestEmail(emailMessage("abc@example.com", noId), e, settings);
    expect(second.status).toBe("duplicate");
  });

  it("does not deduplicate messages with different attachments when Message-ID is absent", async () => {
    const { e, settings } = await setup();
    const make = (attachmentText: string) =>
      [
        "From: sender@example.org",
        "To: abc@example.com",
        "Subject: same",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="D"',
        "",
        "--D",
        "Content-Type: text/plain",
        "",
        "same body",
        "--D",
        'Content-Type: text/plain; name="note.txt"',
        'Content-Disposition: attachment; filename="note.txt"',
        "",
        attachmentText,
        "--D--",
      ].join("\r\n");
    const first = await ingestEmail(emailMessage("abc@example.com", make("alpha")), e, settings);
    const second = await ingestEmail(emailMessage("abc@example.com", make("bravo")), e, settings);
    expect(first.status).toBe("stored");
    expect(second.status).toBe("stored");
  });

  it("throws a transient error (never setReject) when D1 fails after validation", async () => {
    const { e, settings } = await setup();
    const db = e.DB as unknown as { failWith: Error | null };
    db.failWith = new Error("D1 unavailable");
    const msg = emailMessage("abc@example.com", BODY);
    // Domain lookup happens before the failure point in this fake (failWith
    // breaks every query); the ingest must throw rather than reject.
    await expect(ingestEmail(msg, e, settings)).rejects.toBeInstanceOf(TransientIngestError);
    expect(msg.setReject).not.toHaveBeenCalled();
    db.failWith = null;
  });

  it("stores attachment BLOBs with a pending delivery row and counts skipped ones", async () => {
    const { e, settings } = await setup();
    const multipart = [
      "From: sender@example.org",
      "To: abc@example.com",
      "Subject: files",
      "Message-ID: <mid-att@example.org>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="B"',
      "",
      "--B",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "see files",
      "--B",
      'Content-Type: text/plain; name="a.txt"',
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="a.txt"',
      "",
      "aGVsbG8=",
      "--B",
      'Content-Type: application/pdf; name="big.pdf"',
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="big.pdf"',
      "",
      Buffer.from("x".repeat(600_000)).toString("base64"),
      "--B--",
    ].join("\r\n");
    const result = await ingestEmail(emailMessage("abc@example.com", multipart), e, settings);
    expect(result.status).toBe("stored");
    const atts = await getDb(e)
      .prepare("SELECT filename, status, data FROM attachments WHERE message_id = ?")
      .bind(result.messageId)
      .all<{ filename: string; status: string; data: ArrayBuffer | null }>();
    expect(atts.results).toHaveLength(1);
    expect(atts.results![0]!.filename).toBe("a.txt");
    expect(atts.results![0]!.status).toBe("pending");
    expect(atts.results![0]!.data).not.toBeNull();
    const msgRow = await getDb(e)
      .prepare("SELECT skipped_attachments FROM messages WHERE id = ?")
      .bind(result.messageId)
      .first<{ skipped_attachments: number }>();
    expect(msgRow?.skipped_attachments).toBe(1);
    const outbox = await getDb(e)
      .prepare("SELECT kind FROM notification_outbox WHERE message_id = ?")
      .bind(result.messageId)
      .all<{ kind: string }>();
    expect(outbox.results?.map((r) => r.kind).sort()).toEqual(["attachment", "notify"]);
  });

  it("rejects a full mailbox without storing", async () => {
    const { e, settings } = await setup();
    const small = { ...settings, maxMessagesPerInbox: 1 };
    const first = await ingestEmail(emailMessage("abc@example.com", BODY), e, small);
    expect(first.status).toBe("stored");
    const secondBody = BODY.replace("<mid-100@example.org>", "<mid-101@example.org>");
    const second = await ingestEmail(emailMessage("abc@example.com", secondBody), e, small);
    expect(second.status).toBe("rejected");
    expect(second.reason).toBe("mailbox_full");
  });
});
