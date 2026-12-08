import { describe, expect, it } from "vitest";
import { htmlToText, sanitizeHtml } from "../src/email/sanitizeHtml";

describe("sanitizeHtml", () => {
  it("strips scripts", () => {
    const out = sanitizeHtml(`<p>Hi</p><script>alert(1)</script>`);
    expect(out).toContain("<p>");
    expect(out.toLowerCase()).not.toContain("script");
  });

  it("blocks javascript urls", () => {
    const out = sanitizeHtml(`<a href="javascript:alert(1)">x</a>`);
    expect(out).not.toContain("javascript:");
  });

  it("allows safe https links", () => {
    const out = sanitizeHtml(`<a href="https://example.com">x</a>`);
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain("noopener");
  });

  it("removes images and remote resources", () => {
    const out = sanitizeHtml(`<img src="https://track.example/pixel.gif"><p>ok</p>`);
    expect(out.toLowerCase()).not.toContain("<img");
    expect(out).toContain("<p>");
  });

  it("strips event-handler attributes", () => {
    const out = sanitizeHtml(`<div onclick="evil()">x</div>`);
    expect(out.toLowerCase()).not.toContain("onclick");
  });

  it("handles empty input", () => {
    expect(sanitizeHtml("")).toBe("");
    expect(htmlToText("")).toBe("");
  });
});

describe("htmlToText", () => {
  it("converts blocks to line breaks and decodes entities", () => {
    const text = htmlToText("<p>First &amp; second</p><p>Third</p><br>Fourth");
    expect(text).toContain("First & second");
    expect(text).toContain("Third");
    expect(text).toContain("Fourth");
  });

  it("drops script/style content", () => {
    const text = htmlToText("<style>.x{}</style><p>visible</p><script>evil()</script>");
    expect(text).toContain("visible");
    expect(text).not.toContain("evil");
    expect(text).not.toContain(".x");
  });

  it("caps output length", () => {
    const text = htmlToText(`<p>${"a".repeat(5000)}</p>`, 100);
    expect(text.length).toBeLessThanOrEqual(100);
  });
});
