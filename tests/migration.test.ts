import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

interface MigrationReport {
  tables: string[];
  columns: Record<string, string[]>;
  indexes: Record<string, string[]>;
  probes: Record<string, boolean>;
  failures: string[];
}

function runMigrations(): MigrationReport {
  const script = join(__dirname, "helpers", "runMigrations.mjs");
  const dir = join(__dirname, "..", "migrations");
  const stdout = execFileSync(process.execPath, [script, dir], { encoding: "utf8" });
  return JSON.parse(stdout) as MigrationReport;
}

describe("migrations on a disposable database", () => {
  it("applies 0001 → 0002 → 0003 in order and yields the implemented schema", () => {
    const report = runMigrations();
    expect(report.failures).toEqual([]);
    for (const expected of [
      "users",
      "user_limits",
      "settings",
      "notification_outbox",
      "processed_updates",
      "ui_state",
      "callbacks",
      "rate_limits",
      "audit_log",
      "domains",
      "inboxes",
      "messages",
      "attachments",
      "sessions",
    ]) {
      expect(report.tables).toContain(expected);
    }

    // 0003 additions on pre-existing tables.
    expect(report.columns["inboxes"]).toContain("user_id");
    expect(report.columns["inboxes"]).toContain("status");
    expect(report.columns["inboxes"]).toContain("display_name");
    expect(report.columns["notification_outbox"]).toContain("lease_token");
    expect(report.columns["domains"]).toContain("is_active");
    expect(report.columns["messages"]).toContain("dedup_hash");
    expect(report.columns["messages"]).toContain("skipped_attachments");
    expect(report.columns["messages"]).toContain("html_body");
    expect(report.columns["messages"]).toContain("otp_code");
    expect(report.columns["attachments"]).toContain("data");
    expect(report.columns["attachments"]).toContain("telegram_file_id");
    expect(report.columns["attachments"]).toContain("status");
    expect(report.columns["attachments"]).toContain("suspicious");
    expect(report.indexes["messages"]).toContain("idx_messages_dedup_hash");
    expect(report.indexes["notification_outbox"]).toContain("idx_outbox_due");

    // Partial unique indexes: dedupe only when the key is present.
    expect(report.probes["nullHeaderOk"]).toBe(true);
    expect(report.probes["duplicateMessageIdThrows"]).toBe(true);
    expect(report.probes["duplicateHashThrows"]).toBe(true);
  });

  it("0001 is re-runnable (IF NOT EXISTS); additive migrations are tracked exactly once", () => {
    const report = runMigrations();
    expect(report.probes["reapply0001Ok"]).toBe(true);
    expect(report.probes["reapply0003Throws"]).toBe(true);
    expect(report.probes["reapply0004Throws"]).toBe(true);
    expect(report.probes["reapply0005Throws"]).toBe(true);
  });
});
