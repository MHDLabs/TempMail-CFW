import { describe, expect, it } from "vitest";
import {
  clampInt,
  escapeHtml,
  escapeLike,
  isValidDomain,
  isValidLocalPart,
  parseTelegramId,
} from "../src/utils/validation";
import { constantTimeCompare, generateRandomName } from "../src/security/tokens";

describe("isValidLocalPart", () => {
  it("accepts letters, digits, underscores, hyphens (min 3 chars)", () => {
    expect(isValidLocalPart("abc")).toBe(true);
    expect(isValidLocalPart("test_123")).toBe(true);
    expect(isValidLocalPart("a-b_c")).toBe(true);
  });
  it("rejects short, long, dotted, and special-character names", () => {
    expect(isValidLocalPart("ab")).toBe(false);
    expect(isValidLocalPart("")).toBe(false);
    expect(isValidLocalPart("a".repeat(33))).toBe(false);
    expect(isValidLocalPart("a.b")).toBe(false);
    expect(isValidLocalPart("has space")).toBe(false);
    expect(isValidLocalPart("bad@name")).toBe(false);
  });
  it("honours a custom max length", () => {
    expect(isValidLocalPart("a".repeat(10), 10)).toBe(true);
    expect(isValidLocalPart("a".repeat(11), 10)).toBe(false);
  });
});

describe("isValidDomain", () => {
  it("accepts normal domains", () => {
    expect(isValidDomain("example.com")).toBe(true);
    expect(isValidDomain("mail.example.co.uk")).toBe(true);
  });
  it("rejects malformed domains", () => {
    expect(isValidDomain("")).toBe(false);
    expect(isValidDomain("example")).toBe(false);
    expect(isValidDomain("-example.com")).toBe(false);
    expect(isValidDomain("example..com")).toBe(false);
    expect(isValidDomain("exa mple.com")).toBe(false);
    expect(isValidDomain("example.com.")).toBe(false);
  });
});

describe("escapeHtml / escapeLike", () => {
  it("escapes markup characters", () => {
    expect(escapeHtml('<a href="x">&')).toBe('&lt;a href="x"&gt;&amp;');
  });
  it("escapes LIKE wildcards", () => {
    expect(escapeLike("100%_x\\")).toBe("100\\%\\_x\\\\");
  });
});

describe("parseTelegramId / clampInt", () => {
  it("parses only positive safe integers", () => {
    expect(parseTelegramId("123")).toBe(123);
    expect(parseTelegramId("0")).toBeNull();
    expect(parseTelegramId("12x")).toBeNull();
    expect(parseTelegramId("")).toBeNull();
  });
  it("clamps integers", () => {
    expect(clampInt(5, 1, 10)).toBe(5);
    expect(clampInt(-5, 1, 10)).toBe(1);
    expect(clampInt(99, 1, 10)).toBe(10);
  });
});

describe("tokens", () => {
  it("generateRandomName produces hex of expected length", () => {
    const name = generateRandomName(8);
    expect(name).toMatch(/^[a-f0-9]{16}$/);
  });
  it("constantTimeCompare works", () => {
    expect(constantTimeCompare("abc", "abc")).toBe(true);
    expect(constantTimeCompare("abc", "abd")).toBe(false);
    expect(constantTimeCompare("abc", "ab")).toBe(false);
  });
});
