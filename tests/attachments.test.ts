import { describe, expect, it } from "vitest";
import { extensionOf, validateAttachment } from "../src/email/attachments";

function buf(bytes: number[]): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
const PDF = [...new TextEncoder().encode("%PDF-1.7\n"), 1, 2, 3];
const MZ = [0x4d, 0x5a, 1, 2, 3, 4];

describe("validateAttachment", () => {
  it("accepts matching PNG content and type without warnings", () => {
    const check = validateAttachment({
      filename: "photo.png",
      declaredType: "image/png",
      content: buf(PNG),
    });
    expect(check.suspicious).toBe(false);
    expect(check.warning).toBeNull();
    expect(check.recognized).toBe(true);
    expect(check.contentType).toBe("image/png");
  });

  it("flags type mismatch but still delivers (warn, never silent block)", () => {
    const check = validateAttachment({
      filename: "photo.png",
      declaredType: "image/png",
      content: buf(PDF),
    });
    expect(check.suspicious).toBe(true);
    expect(check.warning).toContain("type-mismatch");
    expect(check.contentType).toBe("application/pdf");
  });

  it("flags executable extensions and MZ content", () => {
    const exe = validateAttachment({
      filename: "setup.exe",
      declaredType: "application/octet-stream",
      content: buf(MZ),
    });
    expect(exe.suspicious).toBe(true);
    expect(exe.warning).toContain("executable-type");
    expect(exe.warning).toContain("executable-content");
  });

  it("flags binary content declared as text", () => {
    const check = validateAttachment({
      filename: "notes.txt",
      declaredType: "text/plain",
      content: buf([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00]),
    });
    expect(check.suspicious).toBe(true);
    expect(check.warning).toContain("binary-as-text");
  });

  it("allows the ZIP family without a mismatch warning", () => {
    const zipBytes = buf([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    const check = validateAttachment({
      filename: "report.docx",
      declaredType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      content: zipBytes,
    });
    expect(check.warning ?? "").not.toContain("type-mismatch");
  });

  // prettier-ignore
  it("distinguishes WebP and WAV RIFF containers", () => {
    const webp = validateAttachment({
      filename: "image.webp",
      declaredType: "image/webp",
      content: buf([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
    });
    const wav = validateAttachment({
      filename: "sound.wav",
      declaredType: "audio/x-wav",
      content: buf([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]),
    });
    expect(webp.contentType).toBe("image/webp");
    expect(webp.suspicious).toBe(false);
    expect(wav.contentType).toBe("audio/x-wav");
    expect(wav.suspicious).toBe(false);
  });

  it("treats plain text as recognized", () => {
    const check = validateAttachment({
      filename: "hello.txt",
      declaredType: "text/plain",
      content: new TextEncoder().encode("hello world").buffer,
    });
    expect(check.suspicious).toBe(false);
    expect(check.recognized).toBe(true);
  });
});

describe("extensionOf", () => {
  it("extracts lowercase extensions, handling paths", () => {
    expect(extensionOf("a/b/Photo.PNG")).toBe("png");
    expect(extensionOf("noext")).toBe("");
    expect(extensionOf(".hidden")).toBe("");
    expect(extensionOf("archive.tar.gz")).toBe("gz");
  });
});
