/**
 * Runs the D1 migrations against a disposable in-memory SQLite database
 * using Node's built-in node:sqlite (Node 24). This file runs under plain
 * Node (spawned by tests/migration.test.ts), not under Vitest/Vite, because
 * Vite cannot resolve the experimental node:sqlite specifier.
 *
 * Prints one JSON object to stdout; exits non-zero on unexpected failure.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: runMigrations.mjs <migrations-dir>");
  process.exit(2);
}

const db = new DatabaseSync(":memory:");
const failures = [];
const probes = {};

function columns(table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name);
}
function indexes(table) {
  return db.prepare(`PRAGMA index_list(${table})`).all().map((r) => r.name);
}

try {
  const sql1 = readFileSync(join(dir, "0001_init.sql"), "utf8");
  const sql2 = readFileSync(join(dir, "0002_d1_content.sql"), "utf8");
  const sql3 = readFileSync(join(dir, "0003_telegram.sql"), "utf8");
  const sql4 = readFileSync(join(dir, "0004_inbox_display_name.sql"), "utf8");
  const sql5 = readFileSync(join(dir, "0005_outbox_lease_token.sql"), "utf8");

  db.exec(sql1);
  db.exec(sql2);
  db.exec(sql3);
  db.exec(sql4);
  db.exec(sql5);

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
  const result = {
    tables,
    columns: Object.fromEntries(tables.map((t) => [t, columns(t)])),
    indexes: Object.fromEntries(tables.map((t) => [t, indexes(t)])),
    probes,
    failures,
  };

  db.exec(
    "INSERT INTO domains (id, name, created_at, is_active) VALUES ('d1', 'example.com', '2026-01-01', 1);" +
      "INSERT INTO inboxes (id, domain_id, local_part, address, token_hash, created_at, expires_at, message_count, user_id, status) VALUES ('i1', 'd1', 'abc', 'abc@example.com', 'none', '2026-01-01', '2027-01-01', 0, 100, 'active');",
  );

  const insert = (id, header, hash) =>
    db.prepare("INSERT INTO messages (id, inbox_id, message_id_header, created_at, dedup_hash) VALUES (?, 'i1', ?, '2026-01-01', ?)").run(id, header, hash);

  insert("m1", "<x>", null);
  try {
    insert("m2", null, null);
    probes.nullHeaderOk = true;
  } catch {
    probes.nullHeaderOk = false;
  }
  try {
    insert("m3", "<x>", null);
    probes.duplicateMessageIdThrows = false;
  } catch {
    probes.duplicateMessageIdThrows = true;
  }
  insert("m4", null, "h1");
  try {
    insert("m5", null, "h1");
    probes.duplicateHashThrows = false;
  } catch {
    probes.duplicateHashThrows = true;
  }

  // 0001 is re-runnable (IF NOT EXISTS); 0003 ADD COLUMN is not — D1's
  // migration tracking applies each migration exactly once.
  try {
    db.exec(sql1);
    probes.reapply0001Ok = true;
  } catch {
    probes.reapply0001Ok = false;
  }
  try {
    db.exec(sql3);
    probes.reapply0003Throws = false;
  } catch {
    probes.reapply0003Throws = true;
  }
  try {
    db.exec(sql4);
    probes.reapply0004Throws = false;
  } catch {
    probes.reapply0004Throws = true;
  }
  try {
    db.exec(sql5);
    probes.reapply0005Throws = false;
  } catch {
    probes.reapply0005Throws = true;
  }

  console.log(JSON.stringify(result));
} catch (err) {
  console.error(err);
  process.exit(1);
} finally {
  db.close();
}
