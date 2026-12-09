import { describe, expect, it } from "vitest";
import { parseMime, PayloadTooLargeError, readStreamBounded } from "../src/email/parse";

function mime(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer;
}

const SIMPLE = [
  "From: Alice <alice@example.org>",
  "To: abc@example.com",
  "Subject: Hello",
  "Message-ID: <mid-1@example.org>",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Hello world, this is the body.",
].join("\r\n");

const MULTIPART = [
  "From: Bob <bob@example.org>",
  "To: abc@example.com",
  "Subject: With attachment",
  "Message-ID: <mid-2@example.org>",
  "MIME-Version: 1.0",
  'Content-Type: multipart/mixed; boundary="BOUND"',
  "",
  "--BOUND",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "See attached.",
  "--BOUND",
  'Content-Type: text/plain; name="notes.txt"',
  "Content-Transfer-Encoding: base64",
  'Content-Disposition: attachment; filename="notes.txt"',
  "",
  "aGVsbG8gYXR0YWNobWVudA==",
  "--BOUND--",
].join("\r\n");

describe("parseMime", () => {
  // prettier-ignore
  it("distinguishes an oversized stream from an underlying stream failure", async () => {
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(new Uint8Array(8)); controller.close(); },
    });
    await expect(readStreamBounded(oversized, 4)).rejects.toBeInstanceOf(PayloadTooLargeError);
    const broken = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error("temporary stream failure");
      },
    });
    await expect(readStreamBounded(broken, 1024)).rejects.toThrow(
      "temporary stream failure",
    );
  });

  it("parses headers, body, and Message-ID", async () => {
    const parsed = await parseMime(mime(SIMPLE), { maxAttachmentSizeBytes: 524_288 });
    expect(parsed.messageId).toBe("<mid-1@example.org>");
    expect(parsed.from).toContain("alice@example.org");
    expect(parsed.subject).toBe("Hello");
    expect(parsed.text).toContain("Hello world");
    expect(parsed.attachments).toHaveLength(0);
    expect(parsed.skippedAttachmentCount).toBe(0);
  });

  it("parses attachments with content", async () => {
    const parsed = await parseMime(mime(MULTIPART), { maxAttachmentSizeBytes: 524_288 });
    expect(parsed.attachments).toHaveLength(1);
    expect(parsed.attachments[0]!.filename).toBe("notes.txt");
    expect(new TextDecoder().decode(parsed.attachments[0]!.content)).toBe("hello attachment");
    expect(parsed.text).toContain("See attached.");
  });

  it("counts attachments dropped by the per-attachment size bound", async () => {
    const parsed = await parseMime(mime(MULTIPART), { maxAttachmentSizeBytes: 4 });
    expect(parsed.attachments).toHaveLength(0);
    expect(parsed.skippedAttachmentCount).toBe(1);
  });

  it("tolerates missing Message-ID", async () => {
    const noId = SIMPLE.replace("Message-ID: <mid-1@example.org>\r\n", "");
    const parsed = await parseMime(mime(noId), { maxAttachmentSizeBytes: 524_288 });
    expect(parsed.messageId).toBeNull();
    expect(parsed.subject).toBe("Hello");
  });

  it("counts attachments dropped by the count bound", async () => {
    const parsed = await parseMime(mime(MULTIPART), {
      maxAttachmentSizeBytes: 524_288,
      maxAttachments: 0,
    });
    expect(parsed.attachments).toHaveLength(0);
    expect(parsed.skippedAttachmentCount).toBe(1);
  });

  it("parses deeply nested multipart without hanging (CVE-2026-124016 shape)", async () => {
    // 40 nested multiparts whose boundaries share a long common prefix:
    // the algorithmic-complexity vector fixed in postal-mime 4.2.1.
    const shared = "B".repeat(48);
    let inner = "Content-Type: text/plain; charset=utf-8\r\n\r\ndeep body";
    for (let depth = 40; depth >= 1; depth -= 1) {
      const boundary = `${shared}-${depth}`;
      inner =
        `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
        `--${boundary}\r\n${inner}\r\n--${boundary}--`;
    }
    const full = `From: a@b.c\r\nTo: abc@example.com\r\nSubject: nested\r\nMessage-ID: <nested@x>\r\nMIME-Version: 1.0\r\n${inner}`;
    const started = Date.now();
    const parsed = await parseMime(mime(full), { maxAttachmentSizeBytes: 524_288 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(parsed.text).toContain("deep body");
  });
});
