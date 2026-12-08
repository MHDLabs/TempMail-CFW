import { describe, expect, it } from "vitest";
import { b, code, esc, pre, toFallback, toRichMessage, type Screen } from "../src/telegram/rich";

function screen(overrides: Partial<Screen> = {}): Screen {
  return {
    title: "صفحه اصلی",
    sections: [{ heading: "Inbox", bodyHtml: `${b("abc@example.com")} ${code("123456")}` }],
    buttons: [[{ kind: "callback", label: "Open", data: "cb_aaaaaaaaaaaaaaaa" }]],
    isRtl: true,
    ...overrides,
  };
}

describe("toRichMessage", () => {
  it("renders headings, sections, and tg-buttons with RTL set", () => {
    const msg = toRichMessage(screen());
    expect(msg.is_rtl).toBe(true);
    expect(msg.skip_entity_detection).toBe(true);
    expect(msg.html).toContain("<h2>صفحه اصلی</h2>");
    expect(msg.html).toContain("<b>abc@example.com</b>");
    expect(msg.html).toContain(
      '<tg-button type="callback_data" data="cb_aaaaaaaaaaaaaaaa">Open</tg-button>',
    );
    expect(msg.html).not.toContain("<script");
  });

  it("renders tables and details blocks", () => {
    const msg = toRichMessage(
      screen({
        table: { headers: ["User", "Count"], rows: [["100", "3"]] },
        sections: [{ bodyHtml: "body", details: { summary: "more", bodyHtml: "hidden <b>x</b>" } }],
      }),
    );
    expect(msg.html).toContain("<table");
    expect(msg.html).toContain("<th>User</th>");
    expect(msg.html).toContain("<details>");
    expect(msg.html).toContain("hidden <b>x</b>");
  });

  it("caps rich HTML at the documented limit", () => {
    const msg = toRichMessage(screen({ sections: [{ bodyHtml: "x".repeat(40_000) }] }));
    expect(msg.html!.length).toBeLessThanOrEqual(32_000);
  });

  it("escapes dynamic values in helpers", () => {
    expect(esc("<b>&")).toBe("&lt;b&gt;&amp;");
    expect(b("<x>")).toBe("<b>&lt;x&gt;</b>");
    expect(code("a<b")).toBe("<code>a&lt;b</code>");
    expect(pre("a<b")).toBe("<pre>a&lt;b</pre>");
  });
});

describe("toFallback", () => {
  it("produces HTML text plus an inline keyboard", () => {
    const fb = toFallback(screen());
    expect(fb.text).toContain("<b>صفحه اصلی</b>");
    expect(fb.text).toContain("abc@example.com");
    expect(fb.replyMarkup?.inline_keyboard[0]![0]).toEqual({
      text: "Open",
      callback_data: "cb_aaaaaaaaaaaaaaaa",
    });
  });

  it("renders tables as labeled lines", () => {
    const fb = toFallback(
      screen({
        table: { headers: ["User", "Count"], rows: [["100", "3"]] },
        sections: [{ bodyHtml: "short body" }],
      }),
    );
    expect(fb.text).toContain("User: 100");
    expect(fb.text).toContain("Count: 3");
  });

  it("caps fallback text at the standard limit", () => {
    const fb = toFallback(screen({ sections: [{ bodyHtml: "y".repeat(5000) }] }));
    expect(fb.text.length).toBeLessThanOrEqual(3900 + 10);
  });

  it("maps copy and url buttons to their keyboard forms", () => {
    const fb = toFallback(
      screen({
        buttons: [
          [{ kind: "copy", label: "Copy", text: "abc@example.com" }],
          [{ kind: "url", label: "Site", url: "https://example.com" }],
        ],
      }),
    );
    expect(fb.replyMarkup?.inline_keyboard[0]![0]).toEqual({
      text: "Copy",
      copy_text: { text: "abc@example.com" },
    });
    expect(fb.replyMarkup?.inline_keyboard[1]![0]).toEqual({
      text: "Site",
      url: "https://example.com",
    });
  });
});
