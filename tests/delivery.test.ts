import { describe, expect, it } from "vitest";
import { loadSettings } from "../src/config";
import { getDb } from "../src/storage/d1";
import { backoffDelaySeconds, processOutbox } from "../src/services/deliveryService";
import {
  enqueueOutbox,
  findOutboxById,
  markOutboxDone,
  tryClaimRow,
} from "../src/repositories/outboxRepo";
import { insertAttachment, insertMessage } from "../src/repositories/messageRepo";
import { TelegramPermanentError, TelegramRetryableError } from "../src/telegram/api";
import type { AttachmentRow, Env, MessageRow } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { FakeTelegramApi } from "./helpers/fakeTelegram";
import { seedInbox, seedUser } from "./helpers/seed";

function env(): Env {
  return fakeEnv({ EMAIL_DOMAINS: "example.com" }) as unknown as Env;
}

const NOW = "2026-12-08T10:00:00.000Z";

async function setup() {
  const e = env();
  await seedUser(e, 100);
  const inboxId = await seedInbox(e, 100, "abc@example.com", { expiresInMs: 86_400_000 });
  const settings = await loadSettings(e);
  const message: MessageRow = {
    id: "msg-1",
    inbox_id: inboxId,
    message_id_header: "<m1@x>",
    from_addr: "sender@example.org",
    to_addr: "abc@example.com",
    subject: "Hello",
    date: null,
    text_body: "body",
    html_body: null,
    otp_code: null,
    otp_kind: null,
    otp_source: null,
    size_bytes: 100,
    created_at: NOW,
    dedup_hash: null,
    skipped_attachments: 0,
  };
  await insertMessage(e, message);
  return { e, settings, inboxId, message };
}

async function enqueue(
  e: Env,
  kind: "notify" | "attachment",
  ids: { messageId: string; inboxId: string; attachmentId?: string },
  createdAt = NOW,
): Promise<string> {
  const id = `ob-${kind}-${ids.attachmentId ?? "n"}`;
  await enqueueOutbox(e, {
    id,
    kind,
    inbox_id: ids.inboxId,
    message_id: ids.messageId,
    attachment_id: ids.attachmentId ?? null,
    chat_id: 100,
    payload: JSON.stringify({ skippedAttachments: 0 }),
    next_attempt_at: NOW,
    created_at: createdAt,
  });
  return id;
}

describe("backoffDelaySeconds", () => {
  it("grows exponentially, caps at 900s, and honours retry_after", () => {
    expect(backoffDelaySeconds(0)).toBeGreaterThanOrEqual(10);
    expect(backoffDelaySeconds(0)).toBeLessThan(20);
    expect(backoffDelaySeconds(5)).toBeGreaterThanOrEqual(320);
    expect(backoffDelaySeconds(99)).toBeLessThanOrEqual(910);
    expect(backoffDelaySeconds(0, 120)).toBeGreaterThanOrEqual(120);
  });
});

describe("processOutbox notify delivery", () => {
  it("delivers a notification and marks the row done", async () => {
    const { e, settings, inboxId, message } = await setup();
    const api = new FakeTelegramApi();
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats).toMatchObject({ claimed: 1, done: 1, retried: 0, failed: 0 });
    expect(api.count("sendRichMessage") + api.count("sendMessage")).toBe(1);
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });

  it("drops notifications silently for disabled users and expired inboxes", async () => {
    const { e, settings, inboxId, message } = await setup();
    const api = new FakeTelegramApi();
    await getDb(e)
      .prepare("UPDATE users SET status = 'disabled' WHERE telegram_id = ?")
      .bind(100)
      .run();
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats.done).toBe(1);
    expect(api.calls).toHaveLength(0);
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });

  it("retries transient Telegram errors and fails permanent ones", async () => {
    const { e, settings, inboxId, message } = await setup();
    const api = new FakeTelegramApi();
    api.failAlways.set("sendRichMessage", new TelegramRetryableError("boom", 5));
    api.failAlways.set("sendMessage", new TelegramRetryableError("boom", 5));
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    const stats = await processOutbox(e, api.asApi(), settings, { nowMs: Date.parse(NOW) });
    expect(stats).toMatchObject({ claimed: 1, done: 0, retried: 1, failed: 0 });
    const row = await findOutboxById(e, rowId);
    expect(row?.status).toBe("pending");
    expect(row?.attempts).toBe(1);
    expect(Date.parse(row!.next_attempt_at)).toBeGreaterThan(Date.parse(NOW));

    api.failAlways.clear();
    api.failAlways.set("sendRichMessage", new TelegramPermanentError("chat not found", 400));
    api.failAlways.set("sendMessage", new TelegramPermanentError("chat not found", 400));
    const stats2 = await processOutbox(e, api.asApi(), settings, {
      nowMs: Date.parse(NOW) + 3_600_000,
    });
    expect(stats2).toMatchObject({ failed: 1 });
    expect((await findOutboxById(e, rowId))?.status).toBe("failed");
  });

  it("exhausts retries after maxDeliveryAttempts", async () => {
    const { e, settings, inboxId, message } = await setup();
    const api = new FakeTelegramApi();
    api.failAlways.set("sendRichMessage", new TelegramRetryableError("down"));
    api.failAlways.set("sendMessage", new TelegramRetryableError("down"));
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    let nowMs = Date.parse(NOW);
    for (let i = 0; i < settings.maxDeliveryAttempts; i += 1) {
      await processOutbox(e, api.asApi(), settings, { nowMs });
      nowMs += 3_600_000;
    }
    expect((await findOutboxById(e, rowId))?.status).toBe("failed");
    expect((await findOutboxById(e, rowId))?.attempts).toBe(settings.maxDeliveryAttempts);
  });
});

// prettier-ignore
describe("processOutbox attachment delivery", () => {
  async function setupAttachment() {
    const base = await setup();
    const attachment: AttachmentRow = {
      id: "att-1",
      message_id: base.message.id,
      filename: "notes.txt",
      content_type: "text/plain",
      size_bytes: 5,
      content_disposition: null,
      content_id: null,
      is_inline: 0,
      data: new TextEncoder().encode("hello").buffer,
      telegram_file_id: null,
      status: "pending",
      suspicious: 0,
      warning: null,
      attempts: 0,
      error: null,
      created_at: NOW,
    };
    await insertAttachment(base.e, {
      ...attachment,
      data: attachment.data,
      suspicious: 0,
    });
    return { ...base, attachment };
  }

  it("uploads the BLOB, persists file_id, and clears the BLOB", async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    await enqueue(e, "notify", { messageId: message.id, inboxId });
    const attRowId = await enqueue(e, "attachment", {
      messageId: message.id,
      inboxId,
      attachmentId: "att-1",
    });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats.done).toBe(2);
    expect(api.count("sendDocument")).toBe(1);
    const att = await getDb(e)
      .prepare("SELECT status, telegram_file_id, data FROM attachments WHERE id = ?")
      .bind("att-1")
      .first<{ status: string; telegram_file_id: string | null; data: ArrayBuffer | null }>();
    expect(att?.status).toBe("delivered");
    expect(att?.telegram_file_id).toBe("fake-file-id-1");
    expect(att?.data).toBeNull();
    expect((await findOutboxById(e, attRowId))?.status).toBe("done");
  });

  it("resends by file_id on manual retry without re-uploading bytes", async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    await getDb(e)
      .prepare(
        "UPDATE attachments SET telegram_file_id = ?, data = NULL, status = 'pending' WHERE id = ?",
      )
      .bind("fid-known", "att-1")
      .run();
    const attRowId = await enqueue(e, "attachment", {
      messageId: message.id,
      inboxId,
      attachmentId: "att-1",
    });
    await processOutbox(e, api.asApi(), settings, {});
    expect(api.count("sendDocument")).toBe(1);
    const call = api.last("sendDocument")!;
    expect((call.params["file"] as { kind: string; fileId?: string }).kind).toBe("file_id");
    expect((await findOutboxById(e, attRowId))?.status).toBe("done");
  });

  it(
    "defers attachment delivery while its notification is still pending, then delivers",
    async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    // Notify enqueued AFTER the attachment row so claim order hits attachment first.
    const attRowId = await enqueue(
      e,
      "attachment",
      { messageId: message.id, inboxId, attachmentId: "att-1" },
      NOW,
    );
    const notifyId = await enqueue(
      e,
      "notify",
      { messageId: message.id, inboxId },
      "2026-12-08T10:00:01.000Z",
    );
    const stats1 = await processOutbox(e, api.asApi(), settings, { nowMs: Date.parse(NOW) });
    // Attachment retried (notify pending); notify delivered.
    expect(api.count("sendDocument")).toBe(0);
    expect((await findOutboxById(e, notifyId))?.status).toBe("done");
    expect((await findOutboxById(e, attRowId))?.status).toBe("pending");
    expect(stats1.done).toBe(1);
    const stats2 = await processOutbox(e, api.asApi(), settings, {
      nowMs: Date.parse(NOW) + 3_600_000,
    });
    expect(api.count("sendDocument")).toBe(1);
    expect(stats2.done).toBe(1);
    expect((await findOutboxById(e, attRowId))?.status).toBe("done");
  });

    it("does not deliver attachments for disabled inboxes", async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    await getDb(e)
      .prepare("UPDATE inboxes SET status = 'disabled' WHERE id = ?")
      .bind(inboxId)
      .run();
    const rowId = await enqueue(e, "attachment", {
      messageId: message.id,
      inboxId,
      attachmentId: "att-1",
    });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats.done).toBe(1);
    expect(api.count("sendDocument")).toBe(0);
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });

    it("marks an attachment skipped when its inbox is disabled", async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    await getDb(e)
      .prepare("UPDATE inboxes SET status = 'disabled' WHERE id = ?")
      .bind(inboxId)
      .run();
    const rowId = await enqueue(e, "attachment", {
      messageId: message.id,
      inboxId,
      attachmentId: "att-1",
    });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats.done).toBe(1);
    expect(api.count("sendDocument")).toBe(0);
    const attachment = await getDb(e)
      .prepare("SELECT status FROM attachments WHERE id = ?")
      .bind("att-1")
      .first<{ status: string }>();
    expect(attachment?.status).toBe("skipped");
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });

  it("fails an attachment whose bytes expired before delivery", async () => {
    const { e, settings, inboxId, message } = await setupAttachment();
    const api = new FakeTelegramApi();
    await getDb(e)
      .prepare("UPDATE attachments SET data = NULL WHERE id = ?")
      .bind("att-1")
      .run();
    const attRowId = await enqueue(e, "attachment", {
      messageId: message.id,
      inboxId,
      attachmentId: "att-1",
    });
    const stats = await processOutbox(e, api.asApi(), settings, {});
    expect(stats.failed).toBe(1);
    expect((await findOutboxById(e, attRowId))?.status).toBe("failed");
    const att = await getDb(e)
      .prepare("SELECT status FROM attachments WHERE id = ?")
      .bind("att-1")
      .first<{ status: string }>();
    expect(att?.status).toBe("failed");
  });

  it("prevents a stale lease owner from completing a reclaimed row", async () => {
    const { e, inboxId, message } = await setup();
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    const firstToken = "worker-a";
    const secondToken = "worker-b";
    expect(
      await tryClaimRow(
        e,
        rowId,
        new Date(Date.parse(NOW) + 1000).toISOString(),
        NOW,
        firstToken,
      ),
    ).toBe(true);
    const reclaimedAt = new Date(Date.parse(NOW) + 2000).toISOString();
    expect(
      await tryClaimRow(
        e,
        rowId,
        new Date(Date.parse(NOW) + 3000).toISOString(),
        reclaimedAt,
        secondToken,
      ),
    ).toBe(true);
    await markOutboxDone(e, rowId, reclaimedAt, firstToken);
    expect((await findOutboxById(e, rowId))?.status).toBe("processing");
    expect((await findOutboxById(e, rowId))?.lease_token).toBe(secondToken);
    await markOutboxDone(e, rowId, reclaimedAt, secondToken);
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });

  it("a crashed worker's leased row is reclaimed only after the lease expires", async () => {
    const { e, settings, inboxId, message } = await setup();
    const api = new FakeTelegramApi();
    const rowId = await enqueue(e, "notify", { messageId: message.id, inboxId });
    // Simulate a crash: row claimed (processing, leased) but never finished.
    const { tryClaimRow } = await import("../src/repositories/outboxRepo");
    const claimed = await tryClaimRow(
      e,
      rowId,
      new Date(Date.parse(NOW) + 3600_000).toISOString(),
      NOW,
    );
    expect(claimed).toBe(true);
    const withinLease = await processOutbox(e, api.asApi(), settings, {
      nowMs: Date.parse(NOW) + 60_000,
    });
    expect(withinLease.claimed).toBe(0);
    expect(api.calls).toHaveLength(0);
    const afterLease = await processOutbox(e, api.asApi(), settings, {
      nowMs: Date.parse(NOW) + 3_700_000,
    });
    expect(afterLease).toMatchObject({ claimed: 1, done: 1 });
    expect((await findOutboxById(e, rowId))?.status).toBe("done");
  });
});
