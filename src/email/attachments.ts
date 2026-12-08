/**
 * Attachment validation: content sniffing, not filename trust.
 *
 * A file is "suspicious" (warn + deliver) when its declared type does not
 * match its content, or its extension is in the executable set. Nothing is
 * silently blocked on heuristics alone. Size limits are enforced by the
 * caller before bytes reach D1.
 */

export interface AttachmentCheck {
  /** Normalized content type used for delivery. */
  contentType: string;
  suspicious: boolean;
  warning: string | null;
  /** True when the bytes look like a known format at all. */
  recognized: boolean;
}

const EXECUTABLE_EXTENSIONS = new Set([
  "exe",
  "scr",
  "bat",
  "cmd",
  "com",
  "pif",
  "vbs",
  "vbe",
  "js",
  "jse",
  "wsf",
  "wsh",
  "ps1",
  "psm1",
  "msi",
  "dll",
  "jar",
  "apk",
  "dmg",
  "app",
  "sh",
  "bash",
]);

/** Magic-byte signatures: prefix -> canonical MIME type. */
const SIGNATURES: Array<{ prefix: number[]; mime: string }> = [
  { prefix: [0x25, 0x50, 0x44, 0x46], mime: "application/pdf" },
  { prefix: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], mime: "image/png" },
  { prefix: [0xff, 0xd8, 0xff], mime: "image/jpeg" },
  { prefix: [0x47, 0x49, 0x46, 0x38], mime: "image/gif" },
  { prefix: [0x50, 0x4b, 0x03, 0x04], mime: "application/zip" },
  { prefix: [0x50, 0x4b, 0x05, 0x06], mime: "application/zip" },
  { prefix: [0x50, 0x4b, 0x07, 0x08], mime: "application/zip" },
  { prefix: [0x52, 0x49, 0x46, 0x46], mime: "audio/x-wav" },
  { prefix: [0x49, 0x44, 0x33], mime: "audio/mpeg" },
  { prefix: [0xff, 0xfb], mime: "audio/mpeg" },
  { prefix: [0x1f, 0x8b], mime: "application/gzip" },
  { prefix: [0x42, 0x4d], mime: "image/bmp" },
  { prefix: [0x52, 0x49, 0x46, 0x46], mime: "image/webp" },
  { prefix: [0x00, 0x00, 0x01, 0x00], mime: "image/x-icon" },
  { prefix: [0x25, 0x21, 0x50, 0x53], mime: "application/postscript" },
  { prefix: [0x7f, 0x45, 0x4c, 0x46], mime: "application/x-executable" },
  { prefix: [0x4d, 0x5a], mime: "application/x-msdownload" },
  { prefix: [0xd0, 0xcf, 0x11, 0xe0], mime: "application/msword" },
];

const TEXTY_MIME = new Set([
  "text/plain",
  "text/csv",
  "text/html",
  "application/json",
  "text/markdown",
  "application/xml",
  "text/xml",
]);

function sniffMime(content: ArrayBuffer): string | null {
  const bytes = new Uint8Array(content);
  for (const sig of SIGNATURES) {
    if (bytes.length < sig.prefix.length) continue;
    let ok = true;
    for (let i = 0; i < sig.prefix.length; i += 1) {
      if (bytes[i] !== sig.prefix[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return sig.mime;
  }
  // RIFF containers: WEBP vs WAV by bytes 8..12.
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49) {
    const tag = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
    if (tag === "WEBP") return "image/webp";
    if (tag === "WAVE") return "audio/x-wav";
  }
  return null;
}

function looksLikeText(content: ArrayBuffer): boolean {
  const bytes = new Uint8Array(content.slice(0, Math.min(content.byteLength, 4096)));
  for (const b of bytes) {
    if (b === 0) return false;
    if (b < 0x09) return false;
    if (b > 0x0d && b < 0x20) return false;
  }
  return true;
}

export function extensionOf(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function validateAttachment(input: {
  filename: string;
  declaredType: string;
  content: ArrayBuffer;
}): AttachmentCheck {
  const declared = (input.declaredType || "application/octet-stream")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  const sniffed = sniffMime(input.content);
  const ext = extensionOf(input.filename);
  const warnings: string[] = [];

  if (EXECUTABLE_EXTENSIONS.has(ext)) {
    warnings.push("executable-type");
  }
  if (sniffed === "application/x-msdownload" || sniffed === "application/x-executable") {
    warnings.push("executable-content");
  }
  if (sniffed && sniffed !== declared && declared !== "application/octet-stream") {
    // ZIP-family containers (docx/xlsx/apk/jar) share the PK signature;
    // only flag a mismatch when the sniffed type is clearly unrelated.
    const zipFamily = new Set([
      "application/zip",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.android.package-archive",
      "application/java-archive",
      "application/epub+zip",
    ]);
    if (!(sniffed === "application/zip" && zipFamily.has(declared))) {
      warnings.push("type-mismatch");
    }
  }
  if (!sniffed && !TEXTY_MIME.has(declared) && declared !== "application/octet-stream") {
    // Unknown binary with a confident declared type: keep, but note it.
    warnings.push("unrecognized-content");
  }
  if (TEXTY_MIME.has(declared) && !looksLikeText(input.content)) {
    warnings.push("binary-as-text");
  }

  const recognized = sniffed !== null || TEXTY_MIME.has(declared);
  const contentType = sniffed && warnings.includes("type-mismatch") ? sniffed : declared;
  return {
    contentType,
    suspicious: warnings.length > 0,
    warning: warnings.length ? warnings.join(",") : null,
    recognized,
  };
}
