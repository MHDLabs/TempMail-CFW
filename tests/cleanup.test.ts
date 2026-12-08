import { describe, expect, it } from "vitest";
import { loadSettings } from "../src/config";
import { getDb } from "../src/storage/d1";
import { runCleanup } from "../src/services/cleanupService";
import { insertAttachment, insertMessage } from "../src/repositories/messageRepo";
import type { Env, MessageRow } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { seedInbox, seedUser } from "./helpers/seed";

function env(): Env {
  return fakeEnv({ EMAIL_DOMAINS: "example.com" }) as unknown as Env;
}

const PAST = "2026-12-01T00:00:00.000Z";
const NOW_ISO = new Date().toISOString();

describe("runCleanup", () => {
  it("purges expired inboxes with their messages, attachments, and outbox rows", async () => {
    const e = env();
    await seedUser(e, 100);
    const expiredId = await seedInbox(e, 100, "old@example.com", { expiresInMs: -1000 });
    const liveId = await seedInbox(e, 100, "live@example.com");
    const msg: MessageRow = {
      id: "msg-old",
      inbox_id: expiredId,
      message_id_header: null,
      from_addr: "a@b.c",
      to_addr: "old@example.com",
      subject: "x",
      date: null,
      text_body: "t",
      html_body: null,
      otp_code: null,
      otp_kind: null,
      otp_source: null,
      size_bytes: 1,
      created_at: PAST,
      dedup_hash: null,
      skipped_attachments: 0,
    };
    await insertMessage(e, msg);
    await insertAttachment(e, {
      id: "att-old",
      message_id: "msg-old",
      filename: "f.txt",
      content_type: "text/plain",
      size_bytes: 3,
      content_disposition: null,
      content_id: null,
      is_inline: 0,
      created_at: PAST,
      data: new TextEncoder().encode("abc").buffer,
      status: "pending",
      suspicious: 0,
      warning: null,
    });
    await getDb(e)
      .prepare(
        "INSERT INTO notification_outbox (id, kind, inbox_id, message_id, attachment_id, chat_id, payload, status, attempts, next_attempt_at, leased_until, error, created_at, updated_at) VALUES (?, 'notify', ?, ?, NULL, 100, '{}', 'pending', 0, ?, NULL, NULL, ?, ?)",
      )
      .bind("ob-1", expiredId, "msg-old", PAST, PAST, PAST)
      .run();

    const settings = await loadSettings(e);
    const stats = await runCleanup(e, settings);
    expect(stats.inboxesDeleted).toBe(1);
    const remaining = await getDb(e).prepare("SELECT id FROM inboxes").all<{ id: string }>();
    expect(remaining.results?.map((r) => r.id)).toEqual([liveId]);
    expect(
      (await getDb(e).prepare("SELECT COUNT(*) AS c FROM messages").first<{ c: number }>())?.c,
    ).toBe(0);
    expect(
      (await getDb(e).prepare("SELECT COUNT(*) AS c FROM attachments").first<{ c: number }>())?.c,
    ).toBe(0);
    expect(
      (
        await getDb(e)
          .prepare("SELECT COUNT(*) AS c FROM notification_outbox")
          .first<{ c: number }>()
      )?.c,
    ).toBe(0);
  });

  it("purges inboxes of disabled users but keeps approved users' inboxes", async () => {
    const e = env();
    await seedUser(e, 100, "disabled");
    await seedUser(e, 200, "approved");
    await seedInbox(e, 100, "gone@example.com");
    const kept = await seedInbox(e, 200, "kept@example.com");
    const settings = await loadSettings(e);
    const stats = await runCleanup(e, settings);
    expect(stats.disabledUserInboxesDeleted).toBe(1);
    const remaining = await getDb(e).prepare("SELECT id FROM inboxes").all<{ id: string }>();
    expect(remaining.results?.map((r) => r.id)).toEqual([kept]);
  });

  it("clears stale attachment BLOBs past retention but keeps fresh ones", async () => {
    const e = env();
    await seedUser(e, 100);
    const inboxId = await seedInbox(e, 100, "abc@example.com");
    const settings = await loadSettings(e);
    const mkMsg = async (id: string, createdAt: string) => {
      await insertMessage(e, {
        id,
        inbox_id: inboxId,
        message_id_header: null,
        from_addr: "a@b.c",
        to_addr: "abc@example.com",
        subject: "s",
        date: null,
        text_body: "t",
        html_body: null,
        otp_code: null,
        otp_kind: null,
        otp_source: null,
        size_bytes: 1,
        created_at: createdAt,
        dedup_hash: null,
        skipped_attachments: 0,
      });
    };
    await mkMsg("msg-stale", "2026-11-01T00:00:00.000Z");
    await mkMsg("msg-fresh", NOW_ISO);
    const data = new TextEncoder().encode("abc").buffer;
    await insertAttachment(e, {
      id: "att-stale",
      message_id: "msg-stale",
      filename: "s.txt",
      content_type: "text/plain",
      size_bytes: 3,
      content_disposition: null,
      content_id: null,
      is_inline: 0,
      created_at: "2026-11-01T00:00:00.000Z",
      data,
      status: "pending",
      suspicious: 0,
      warning: null,
    });
    await insertAttachment(e, {
      id: "att-fresh",
      message_id: "msg-fresh",
      filename: "f.txt",
      content_type: "text/plain",
      size_bytes: 3,
      content_disposition: null,
      content_id: null,
      is_inline: 0,
      created_at: NOW_ISO,
      data,
      status: "pending",
      suspicious: 0,
      warning: null,
    });
    const stats = await runCleanup(e, settings);
    expect(stats.expiredAttachmentBlobsCleared).toBe(1);
    const stale = await getDb(e)
      .prepare("SELECT data, status FROM attachments WHERE id = 'att-stale'")
      .first<{ data: ArrayBuffer | null; status: string }>();
    expect(stale?.data).toBeNull();
    expect(stale?.status).toBe("expired");
    const fresh = await getDb(e)
      .prepare("SELECT data FROM attachments WHERE id = 'att-fresh'")
      .first<{ data: ArrayBuffer | null }>();
    expect(fresh?.data).not.toBeNull();
  });

  it("is idempotent: a second run deletes nothing new", async () => {
    const e = env();
    await seedUser(e, 100);
    await seedInbox(e, 100, "old@example.com", { expiresInMs: -1000 });
    const settings = await loadSettings(e);
    const first = await runCleanup(e, settings);
    expect(first.inboxesDeleted).toBe(1);
    const second = await runCleanup(e, settings);
    expect(second.inboxesDeleted).toBe(0);
    expect(second.disabledUserInboxesDeleted).toBe(0);
    expect(second.expiredAttachmentBlobsCleared).toBe(0);
  });

  it("deletes expired callbacks and old processed updates", async () => {
    const e = env();
    await seedUser(e, 100);
    await getDb(e)
      .prepare(
        "INSERT INTO callbacks (id, owner_id, kind, payload, created_at, expires_at) VALUES ('cb1', 100, 'home', '{}', ?, ?)",
      )
      .bind(PAST, PAST)
      .run();
    await getDb(e)
      .prepare("INSERT INTO processed_updates (update_id, received_at) VALUES (1, ?)")
      .bind(PAST)
      .run();
    const settings = await loadSettings(e);
    const stats = await runCleanup(e, settings);
    expect(stats.callbacksDeleted).toBe(1);
    expect(stats.updatesDeleted).toBe(1);
  });
});
