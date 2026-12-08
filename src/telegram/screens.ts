import { registerCallback } from "./callbacks";
import { b, code, esc, pre, type Screen, type ScreenButton } from "./rich";
import { htmlToText } from "../email/sanitizeHtml";
import { isExpired } from "../services/inboxService";
import { formatBytes, formatDateTime, formatDuration, t, tf } from "../i18n/index";
import type {
  Env,
  InboxRow,
  Language,
  MessageRow,
  AttachmentRow,
  OutboxRow,
  Settings,
  UserRow,
} from "../types/env";

async function cb(
  env: Env,
  ownerId: number,
  kind: string,
  payload: Record<string, unknown>,
): Promise<string> {
  return registerCallback(env, ownerId, kind, payload);
}

export function homeButtons(
  lang: Language,
  callbacks: {
    home: string;
    new_: string;
    list: string;
    search: string;
    settings: string;
    help: string;
    admin?: string;
  },
): ScreenButton[][] {
  const rows: ScreenButton[][] = [
    [{ kind: "callback", label: t(lang, "btnNewInbox"), data: callbacks.new_ }],
    [
      { kind: "callback", label: t(lang, "btnMyInboxes"), data: callbacks.list },
      { kind: "callback", label: t(lang, "btnSearch"), data: callbacks.search },
    ],
    [
      { kind: "callback", label: t(lang, "btnSettings"), data: callbacks.settings },
      { kind: "callback", label: t(lang, "btnHelp"), data: callbacks.help },
    ],
  ];
  if (callbacks.admin) {
    rows.push([{ kind: "callback", label: t(lang, "btnAdmin"), data: callbacks.admin }]);
  }
  return rows;
}

export async function buildHomeScreen(
  env: Env,
  lang: Language,
  userId: number,
  isAdmin: boolean,
  activeInboxes: number,
): Promise<Screen> {
  const [newCb, listCb, searchCb, settingsCb, helpCb] = await Promise.all([
    cb(env, userId, "new", {}),
    cb(env, userId, "inbox_list", { page: 0 }),
    cb(env, userId, "search", {}),
    cb(env, userId, "settings", {}),
    cb(env, userId, "help", {}),
  ]);
  const adminCb = isAdmin ? await cb(env, userId, "admin", {}) : undefined;
  const intro = `${esc(t(lang, "homeIntro"))}<br>${b(t(lang, "statInboxes"))}: ${esc(String(activeInboxes))}`;
  return {
    title: t(lang, "homeTitle"),
    introHtml: intro,
    sections: [],
    buttons: homeButtons(lang, {
      home: "",
      new_: newCb,
      list: listCb,
      search: searchCb,
      settings: settingsCb,
      help: helpCb,
      admin: adminCb,
    }),
    isRtl: lang === "fa",
  };
}

export async function buildLanguageScreen(
  env: Env,
  lang: Language,
  userId: number,
  backKind: string,
): Promise<Screen> {
  const faCb = await cb(env, userId, "set_lang", { lang: "fa", back: backKind });
  const enCb = await cb(env, userId, "set_lang", { lang: "en", back: backKind });
  const backCb = await cb(env, userId, backKind, {});
  return {
    title: t(lang, "chooseLanguage"),
    sections: [],
    buttons: [
      [
        { kind: "callback", label: "فارسی 🇮🇷", data: faCb },
        { kind: "callback", label: "English 🇬🇧", data: enCb },
      ],
      [{ kind: "callback", label: t(lang, "btnBack"), data: backCb }],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildPendingScreen(
  env: Env,
  lang: Language,
  userId: number,
  telegramId: number,
): Promise<Screen> {
  const faCb = await cb(env, userId, "set_lang", { lang: "fa", back: "pending" });
  const enCb = await cb(env, userId, "set_lang", { lang: "en", back: "pending" });
  return {
    title: t(lang, "welcomePending"),
    introHtml: esc(t(lang, "accessPendingBody")),
    sections: [{ bodyHtml: `${b("Telegram ID")}: ${code(String(telegramId))}` }],
    buttons: [
      [
        { kind: "callback", label: "فارسی 🇮🇷", data: faCb },
        { kind: "callback", label: "English 🇬🇧", data: enCb },
      ],
    ],
    isRtl: lang === "fa",
  };
}

export function buildDisabledScreen(lang: Language): Screen {
  return {
    title: t(lang, "welcomeDisabled"),
    introHtml: esc(t(lang, "accessDisabledBody")),
    sections: [],
    buttons: [],
    isRtl: lang === "fa",
  };
}

export async function buildNewInboxScreen(
  env: Env,
  lang: Language,
  userId: number,
): Promise<Screen> {
  const randomCb = await cb(env, userId, "new_random", {});
  const customCb = await cb(env, userId, "new_custom", {});
  const homeCb = await cb(env, userId, "home", {});
  return {
    title: t(lang, "newTitle"),
    introHtml: esc(t(lang, "newChooseType")),
    sections: [],
    buttons: [
      [
        { kind: "callback", label: t(lang, "btnRandom"), data: randomCb },
        { kind: "callback", label: t(lang, "btnCustom"), data: customCb },
      ],
      [{ kind: "callback", label: t(lang, "btnBackHome"), data: homeCb }],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildDomainScreen(
  env: Env,
  lang: Language,
  userId: number,
  domains: Array<{ id: string; name: string }>,
  flow: Record<string, unknown>,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const domain of domains) {
    rows.push([
      {
        kind: "callback",
        label: domain.name,
        data: await cb(env, userId, "new_domain", { ...flow, domain: domain.name }),
      },
    ]);
  }
  rows.push([
    {
      kind: "callback",
      label: t(lang, "btnCancel"),
      data: await cb(env, userId, "flow_cancel", {}),
    },
  ]);
  return {
    title: t(lang, "chooseDomain"),
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildLifetimeScreen(
  env: Env,
  lang: Language,
  userId: number,
  options: number[],
  flow: Record<string, unknown>,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const seconds of options) {
    const hours = seconds / 3600;
    const label =
      hours >= 24 ? `${tf(lang, "lifetimeHours", hours)}` : tf(lang, "lifetimeHours", hours);
    rows.push([
      {
        kind: "callback",
        label,
        data: await cb(env, userId, "new_lifetime", { ...flow, lifetime: seconds }),
      },
    ]);
  }
  rows.push([
    {
      kind: "callback",
      label: t(lang, "btnCancel"),
      data: await cb(env, userId, "flow_cancel", {}),
    },
  ]);
  return {
    title: t(lang, "chooseLifetime"),
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildInboxNameScreen(
  env: Env,
  lang: Language,
  userId: number,
  input: Record<string, unknown>,
): Promise<Screen> {
  const skipCb = await cb(env, userId, "new_name_skip", input);
  const cancelCb = await cb(env, userId, "flow_cancel", {});
  return {
    title: t(lang, "newTitle"),
    introHtml: esc(t(lang, "askInboxDisplayName")),
    sections: [],
    buttons: [
      [{ kind: "callback", label: t(lang, "btnSkipName"), data: skipCb }],
      [{ kind: "callback", label: t(lang, "btnCancel"), data: cancelCb }],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildCreatedScreen(
  env: Env,
  lang: Language,
  userId: number,
  inbox: InboxRow,
): Promise<Screen> {
  const openCb = await cb(env, userId, "inbox_open", { id: inbox.id });
  const homeCb = await cb(env, userId, "home", {});
  const remaining = Date.parse(inbox.expires_at) - Date.now();
  return {
    title: t(lang, "createdTitle"),
    introHtml: esc(t(lang, "createdBody")),
    sections: [
      ...(inbox.display_name
        ? [{ heading: t(lang, "inboxNameLabel"), bodyHtml: esc(inbox.display_name) }]
        : []),
      {
        heading: t(lang, "addressLabel"),
        bodyHtml: pre(inbox.address),
      },
      {
        bodyHtml: `${b(t(lang, "expiresIn"))}: ${esc(formatDuration(remaining, lang))}`,
      },
    ],
    buttons: [
      [{ kind: "copy", label: t(lang, "copyAddress"), text: inbox.address }],
      [
        { kind: "callback", label: t(lang, "btnOpen"), data: openCb },
        { kind: "callback", label: t(lang, "btnBackHome"), data: homeCb },
      ],
    ],
    isRtl: lang === "fa",
  };
}

function inboxStatusLabel(lang: Language, inbox: InboxRow): string {
  if (isExpired(inbox.expires_at)) return t(lang, "expired");
  if (inbox.status === "disabled") return t(lang, "disabledInbox");
  return t(lang, "activeInbox");
}

export async function buildInboxListScreen(
  env: Env,
  lang: Language,
  userId: number,
  inboxes: InboxRow[],
  page: number,
  hasMore: boolean,
  options: { searchQuery?: string; searchCount?: number } = {},
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const inbox of inboxes) {
    const remaining = isExpired(inbox.expires_at)
      ? t(lang, "expired")
      : formatDuration(Date.parse(inbox.expires_at) - Date.now(), lang);
    const identity = inbox.display_name
      ? `${inbox.display_name.slice(0, 28)} · ${inbox.address}`
      : inbox.address;
    rows.push([
      {
        kind: "callback",
        label: `${identity.slice(0, 44)} · ${remaining}`,
        data: await cb(env, userId, "inbox_open", { id: inbox.id }),
      },
    ]);
  }
  const nav: ScreenButton[] = [];
  if (page > 0) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnPrev"),
      data: options.searchQuery
        ? await cb(env, userId, "inbox_search_page", { query: options.searchQuery, page: page - 1 })
        : await cb(env, userId, "inbox_list", { page: page - 1 }),
    });
  }
  if (hasMore) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnNext"),
      data: options.searchQuery
        ? await cb(env, userId, "inbox_search_page", { query: options.searchQuery, page: page + 1 })
        : await cb(env, userId, "inbox_list", { page: page + 1 }),
    });
  }
  if (nav.length) rows.push(nav);
  const searchCb = await cb(env, userId, "inbox_search", {});
  const newCb = await cb(env, userId, "new", {});
  const homeCb = await cb(env, userId, "home", {});
  rows.push([{ kind: "callback", label: t(lang, "btnSearchInboxes"), data: searchCb }]);
  rows.push([
    { kind: "callback", label: t(lang, "btnNewInbox"), data: newCb },
    { kind: "callback", label: t(lang, "btnBackHome"), data: homeCb },
  ]);
  let introHtml: string | undefined;
  if (options.searchQuery) {
    introHtml =
      inboxes.length === 0
        ? esc(t(lang, "inboxSearchEmpty"))
        : esc(
            `${t(lang, "inboxSearchResults")}: ${options.searchQuery} · ${options.searchCount ?? inboxes.length}`,
          );
  } else if (inboxes.length === 0) {
    introHtml = esc(t(lang, "inboxListEmpty"));
  }
  return {
    title: t(lang, "inboxListTitle"),
    introHtml,
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildInboxDetailScreen(
  env: Env,
  lang: Language,
  userId: number,
  inbox: InboxRow,
  messageCount: number,
): Promise<Screen> {
  const [messagesCb, extendCb, toggleCb, deleteCb, listCb, refreshCb] = await Promise.all([
    cb(env, userId, "inbox_messages", { id: inbox.id }),
    cb(env, userId, "inbox_extend", { id: inbox.id }),
    cb(env, userId, "inbox_toggle", { id: inbox.id }),
    cb(env, userId, "inbox_delete", { id: inbox.id }),
    cb(env, userId, "inbox_list", { page: 0 }),
    cb(env, userId, "inbox_open", { id: inbox.id }),
  ]);
  const remaining = isExpired(inbox.expires_at)
    ? t(lang, "expired")
    : formatDuration(Date.parse(inbox.expires_at) - Date.now(), lang);
  return {
    title: t(lang, "inboxDetailTitle"),
    sections: [
      ...(inbox.display_name
        ? [{ heading: t(lang, "inboxNameLabel"), bodyHtml: esc(inbox.display_name) }]
        : []),
      { heading: t(lang, "addressLabel"), bodyHtml: pre(inbox.address) },
      {
        bodyHtml:
          `${b(inboxStatusLabel(lang, inbox))} · ${b(t(lang, "expiresIn"))}: ${esc(remaining)}<br>` +
          `${b(t(lang, "messageCount"))}: ${esc(String(messageCount))} · ${b(t(lang, "createdLabel"))}: ${esc(formatDateTime(inbox.created_at, lang))}`,
      },
    ],
    buttons: [
      [{ kind: "copy", label: t(lang, "copyAddress"), text: inbox.address }],
      [
        { kind: "callback", label: t(lang, "btnViewMessages"), data: messagesCb },
        { kind: "callback", label: t(lang, "btnRefresh"), data: refreshCb },
      ],
      [
        { kind: "callback", label: t(lang, "btnExtend"), data: extendCb },
        {
          kind: "callback",
          label: inbox.status === "disabled" ? t(lang, "btnEnable") : t(lang, "btnDisable"),
          data: toggleCb,
        },
      ],
      [
        { kind: "callback", label: t(lang, "btnDeleteInbox"), data: deleteCb, style: "danger" },
        { kind: "callback", label: t(lang, "btnBack"), data: listCb },
      ],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildMessageListScreen(
  env: Env,
  lang: Language,
  userId: number,
  inbox: InboxRow,
  messages: MessageRow[],
  nextCursor: { created_at: string; id: string } | null,
  cursor: { created_at: string; id: string } | null,
  trail: Array<{ created_at: string; id: string } | null>,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const m of messages) {
    const subject = (m.subject ?? "").trim() || t(lang, "noSubject");
    const from = (m.from_addr ?? "").trim() || t(lang, "unknownSender");
    rows.push([
      {
        kind: "callback",
        label: `${subject.slice(0, 40)} — ${from.slice(0, 30)}`,
        data: await cb(env, userId, "msg_open", { id: m.id, inbox: inbox.id }),
      },
    ]);
  }
  const nav: ScreenButton[] = [];
  if (trail.length > 0) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnPrev"),
      data: await cb(env, userId, "inbox_messages", {
        id: inbox.id,
        cursor: trail[trail.length - 1]!,
        trail: trail.slice(0, -1),
      }),
    });
  }
  if (nextCursor) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnNext"),
      data: await cb(env, userId, "inbox_messages", {
        id: inbox.id,
        cursor: nextCursor,
        trail: [...trail, cursor],
      }),
    });
  }
  if (nav.length) rows.push(nav);
  const backCb = await cb(env, userId, "inbox_open", { id: inbox.id });
  const refreshCb = await cb(env, userId, "inbox_messages", { id: inbox.id, cursor, trail });
  rows.push([
    { kind: "callback", label: t(lang, "btnRefresh"), data: refreshCb },
    { kind: "callback", label: t(lang, "btnBack"), data: backCb },
  ]);
  return {
    title: `${t(lang, "messagesTitle")} · ${esc(inbox.address)}`,
    introHtml: messages.length === 0 ? esc(t(lang, "messagesEmpty")) : undefined,
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildMessageDetailScreen(
  env: Env,
  lang: Language,
  userId: number,
  inbox: InboxRow,
  message: MessageRow,
  attachments: AttachmentRow[],
  neighbors: { newer: MessageRow | null; older: MessageRow | null },
): Promise<Screen> {
  const bodyText = message.text_body
    ? message.text_body
    : message.html_body
      ? htmlToText(message.html_body, 3000)
      : "";
  const truncated =
    (message.text_body?.length ?? 0) > 3000 ||
    ((message.html_body?.length ?? 0) > 0 && bodyText.length >= 3000);
  const sections: Screen["sections"] = [
    {
      bodyHtml:
        `${b(t(lang, "fromLabel"))}: ${esc(message.from_addr ?? t(lang, "unknownSender"))}<br>` +
        `${b(t(lang, "toLabel"))}: ${esc(message.to_addr ?? inbox.address)}<br>` +
        `${b(t(lang, "subjectLabel"))}: ${esc(message.subject ?? t(lang, "noSubject"))}<br>` +
        `${b(t(lang, "dateLabel"))}: ${esc(formatDateTime(message.date ?? message.created_at, lang))}`,
    },
  ];
  if (message.otp_code) {
    sections.push({
      heading: t(lang, "otpLabel"),
      bodyHtml: pre(message.otp_code),
    });
  }
  sections.push({
    heading: t(lang, "bodyLabel"),
    bodyHtml: bodyText ? pre(bodyText) : esc(t(lang, "noBody")),
    details: truncated
      ? { summary: t(lang, "bodyTruncated"), bodyHtml: esc(t(lang, "bodyTruncated")) }
      : undefined,
  });
  if (attachments.length > 0 || (message.skipped_attachments ?? 0) > 0) {
    const lines = attachments.map((a) => {
      const state =
        a.status === "delivered"
          ? t(lang, "attachmentDelivered")
          : a.status === "failed"
            ? t(lang, "attachmentFailed")
            : a.status === "skipped"
              ? t(lang, "attachmentSkipped")
              : t(lang, "attachmentPending");
      const warn = a.suspicious ? ` ${esc(t(lang, "attachmentSuspicious"))}` : "";
      return `${esc(a.filename ?? "attachment")} (${formatBytes(a.size_bytes, lang)}) — ${esc(state)}${warn}`;
    });
    if ((message.skipped_attachments ?? 0) > 0) {
      lines.push(esc(`${t(lang, "attachmentSkipped")}: ${message.skipped_attachments}`));
    }
    sections.push({ heading: t(lang, "attachmentsLabel"), bodyHtml: lines.join("<br>") });
  }

  const buttons: ScreenButton[][] = [];
  if (message.otp_code) {
    buttons.push([{ kind: "copy", label: t(lang, "copyOtp"), text: message.otp_code }]);
  }
  for (const a of attachments) {
    if (a.status === "failed" || (a.status === "pending" && a.telegram_file_id)) {
      buttons.push([
        {
          kind: "callback",
          label: `${t(lang, "btnResend")}: ${a.filename ?? "attachment"}`,
          data: await cb(env, userId, "attach_resend", {
            id: a.id,
            inbox: inbox.id,
            message: message.id,
          }),
        },
      ]);
    }
  }
  const nav: ScreenButton[] = [];
  if (neighbors.newer) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnPrev"),
      data: await cb(env, userId, "msg_open", { id: neighbors.newer.id, inbox: inbox.id }),
    });
  }
  if (neighbors.older) {
    nav.push({
      kind: "callback",
      label: t(lang, "btnNext"),
      data: await cb(env, userId, "msg_open", { id: neighbors.older.id, inbox: inbox.id }),
    });
  }
  if (nav.length) buttons.push(nav);
  const backCb = await cb(env, userId, "inbox_messages", { id: inbox.id });
  buttons.push([{ kind: "callback", label: t(lang, "btnBack"), data: backCb }]);
  return {
    title: t(lang, "messageTitle"),
    sections,
    buttons,
    isRtl: lang === "fa",
  };
}

export async function buildNewMailScreen(
  env: Env,
  lang: Language,
  userId: number,
  inbox: InboxRow,
  message: MessageRow,
  attachments: AttachmentRow[],
  skippedAttachments: number,
): Promise<Screen> {
  const openCb = await cb(env, userId, "msg_open", { id: message.id, inbox: inbox.id });
  const inboxCb = await cb(env, userId, "inbox_open", { id: inbox.id });
  const subject = (message.subject ?? "").trim() || t(lang, "noSubject");
  const from = (message.from_addr ?? "").trim() || t(lang, "unknownSender");
  const sections: Screen["sections"] = [
    {
      bodyHtml:
        `${b(t(lang, "fromLabel"))}: ${esc(from)}<br>` +
        `${b(t(lang, "toLabel"))}: ${esc(inbox.address)}<br>` +
        `${b(t(lang, "subjectLabel"))}: ${esc(subject)}`,
    },
  ];
  if (message.otp_code) {
    sections.push({ heading: t(lang, "otpLabel"), bodyHtml: pre(message.otp_code) });
  }
  if (attachments.length > 0) {
    sections.push({
      heading: t(lang, "attachmentsLabel"),
      bodyHtml: attachments
        .map((a) => esc(`${a.filename ?? "attachment"} (${formatBytes(a.size_bytes, lang)})`))
        .join("<br>"),
    });
  }
  if (skippedAttachments > 0) {
    sections.push({ bodyHtml: esc(`${t(lang, "attachmentSkipped")}: ${skippedAttachments}`) });
  }
  const buttons: ScreenButton[][] = [];
  if (message.otp_code) {
    buttons.push([{ kind: "copy", label: t(lang, "copyOtp"), text: message.otp_code }]);
  }
  buttons.push([
    { kind: "callback", label: t(lang, "btnOpen"), data: openCb },
    { kind: "callback", label: t(lang, "btnMyInboxes"), data: inboxCb },
  ]);
  return {
    title: t(lang, "newMailTitle"),
    sections,
    buttons,
    isRtl: lang === "fa",
  };
}

export async function buildSearchResultsScreen(
  env: Env,
  lang: Language,
  userId: number,
  query: string,
  results: Array<{ message: MessageRow; inbox: InboxRow }>,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const { message, inbox } of results) {
    const subject = (message.subject ?? "").trim() || t(lang, "noSubject");
    rows.push([
      {
        kind: "callback",
        label: `${subject.slice(0, 40)} · ${inbox.address}`,
        data: await cb(env, userId, "msg_open", { id: message.id, inbox: inbox.id }),
      },
    ]);
  }
  const homeCb = await cb(env, userId, "home", {});
  rows.push([{ kind: "callback", label: t(lang, "btnBackHome"), data: homeCb }]);
  return {
    title: t(lang, "searchResults"),
    introHtml:
      results.length === 0 ? esc(t(lang, "searchEmpty")) : esc(`“${query}” · ${results.length}`),
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildSettingsScreen(
  env: Env,
  lang: Language,
  userId: number,
  user: UserRow,
  limits: { maxActiveInboxes: number; maxLifetimeSeconds: number },
): Promise<Screen> {
  const langCb = await cb(env, userId, "settings_lang", {});
  const homeCb = await cb(env, userId, "home", {});
  return {
    title: t(lang, "settingsTitle"),
    sections: [
      {
        heading: t(lang, "settingsLanguage"),
        bodyHtml: lang === "fa" ? "فارسی" : "English",
      },
      {
        heading: t(lang, "settingsLimits"),
        bodyHtml:
          `${b(t(lang, "statInboxes"))}: ${esc(String(limits.maxActiveInboxes))}<br>` +
          `${b(t(lang, "chooseLifetime"))}: ${esc(formatDuration(limits.maxLifetimeSeconds * 1000, lang))}`,
      },
      {
        bodyHtml: `${b("Telegram ID")}: ${code(String(user.telegram_id))}`,
      },
    ],
    buttons: [
      [{ kind: "callback", label: t(lang, "btnLanguage"), data: langCb }],
      [{ kind: "callback", label: t(lang, "btnBackHome"), data: homeCb }],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildHelpScreen(env: Env, lang: Language, userId: number): Promise<Screen> {
  const homeCb = await cb(env, userId, "home", {});
  return {
    title: t(lang, "helpTitle"),
    introHtml: esc(t(lang, "helpBody")),
    sections: [
      {
        bodyHtml: [
          "/start — " + esc(t(lang, "homeTitle")),
          "/menu — " + esc(t(lang, "homeTitle")),
          "/new — " + esc(t(lang, "newTitle")),
          "/inbox — " + esc(t(lang, "inboxListTitle")),
          "/refresh — " + esc(t(lang, "btnRefresh")),
          "/search — " + esc(t(lang, "searchTitle")),
          "/settings — " + esc(t(lang, "settingsTitle")),
          "/help — " + esc(t(lang, "helpTitle")),
        ].join("<br>"),
      },
    ],
    buttons: [[{ kind: "callback", label: t(lang, "btnBackHome"), data: homeCb }]],
    isRtl: lang === "fa",
  };
}

export async function buildAskScreen(
  env: Env,
  lang: Language,
  userId: number,
  title: string,
  hint: string,
): Promise<Screen> {
  const cancelCb = await cb(env, userId, "flow_cancel", {});
  return {
    title,
    introHtml: esc(hint),
    sections: [],
    buttons: [[{ kind: "callback", label: t(lang, "btnCancel"), data: cancelCb }]],
    isRtl: lang === "fa",
  };
}

export async function buildConfirmScreen(
  env: Env,
  lang: Language,
  userId: number,
  title: string,
  body: string,
  confirmKind: string,
  confirmPayload: Record<string, unknown>,
  cancelKind: string,
  cancelPayload: Record<string, unknown>,
): Promise<Screen> {
  const confirmCb = await cb(env, userId, confirmKind, confirmPayload);
  const cancelCb = await cb(env, userId, cancelKind, cancelPayload);
  return {
    title,
    introHtml: esc(body),
    sections: [],
    buttons: [
      [
        { kind: "callback", label: t(lang, "btnConfirm"), data: confirmCb, style: "danger" },
        { kind: "callback", label: t(lang, "btnCancel"), data: cancelCb },
      ],
    ],
    isRtl: lang === "fa",
  };
}

// ---------------------------------------------------------------------------
// Administrator screens (separate tree; authorization is enforced by the
// handler on every callback, never by button visibility).
// ---------------------------------------------------------------------------

export async function buildAdminHomeScreen(
  env: Env,
  lang: Language,
  adminId: number,
): Promise<Screen> {
  const [usersCb, domainsCb, settingsCb, outboxCb, statsCb, homeCb] = await Promise.all([
    cb(env, adminId, "admin_users", { page: 0 }),
    cb(env, adminId, "admin_domains", {}),
    cb(env, adminId, "admin_settings", {}),
    cb(env, adminId, "admin_outbox", { status: "pending", page: 0 }),
    cb(env, adminId, "admin_stats", {}),
    cb(env, adminId, "home", {}),
  ]);
  return {
    title: t(lang, "adminTitle"),
    introHtml: esc(t(lang, "adminIntro")),
    sections: [],
    buttons: [
      [
        { kind: "callback", label: t(lang, "btnAdminUsers"), data: usersCb },
        { kind: "callback", label: t(lang, "btnAdminDomains"), data: domainsCb },
      ],
      [
        { kind: "callback", label: t(lang, "btnAdminSettings"), data: settingsCb },
        { kind: "callback", label: t(lang, "btnAdminOutbox"), data: outboxCb },
      ],
      [
        { kind: "callback", label: t(lang, "btnAdminStats"), data: statsCb },
        { kind: "callback", label: t(lang, "btnBackHome"), data: homeCb },
      ],
    ],
    isRtl: lang === "fa",
  };
}

function userStatusLabel(lang: Language, status: UserRow["status"]): string {
  return status === "approved"
    ? t(lang, "statusApproved")
    : status === "disabled"
      ? t(lang, "statusDisabled")
      : t(lang, "statusPending");
}

export async function buildAdminUsersScreen(
  env: Env,
  lang: Language,
  adminId: number,
  users: UserRow[],
  page: number,
  hasMore: boolean,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const u of users) {
    const label = u.username ? `@${u.username} (${u.telegram_id})` : String(u.telegram_id);
    rows.push([
      {
        kind: "callback",
        label: `${label} · ${userStatusLabel(lang, u.status)}`,
        data: await cb(env, adminId, "admin_user", { id: u.telegram_id }),
      },
    ]);
  }
  const nav: ScreenButton[] = [];
  if (page > 0)
    nav.push({
      kind: "callback",
      label: t(lang, "btnPrev"),
      data: await cb(env, adminId, "admin_users", { page: page - 1 }),
    });
  if (hasMore)
    nav.push({
      kind: "callback",
      label: t(lang, "btnNext"),
      data: await cb(env, adminId, "admin_users", { page: page + 1 }),
    });
  if (nav.length) rows.push(nav);
  const addCb = await cb(env, adminId, "admin_user_add", {});
  const searchCb = await cb(env, adminId, "admin_user_search", {});
  const homeCb = await cb(env, adminId, "admin", {});
  rows.push([
    { kind: "callback", label: t(lang, "btnAddUser"), data: addCb },
    { kind: "callback", label: t(lang, "btnSearch"), data: searchCb },
  ]);
  rows.push([{ kind: "callback", label: t(lang, "btnBack"), data: homeCb }]);
  return {
    title: t(lang, "adminUsersTitle"),
    introHtml: users.length === 0 ? esc(t(lang, "adminUsersEmpty")) : undefined,
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildAdminUserDetailScreen(
  env: Env,
  lang: Language,
  adminId: number,
  target: UserRow,
  stats: { inboxes: number; messages: number },
  overrides: { maxActiveInboxes: number | null; maxLifetimeSeconds: number | null },
): Promise<Screen> {
  const [approveCb, disableCb, removeCb, limitsCb, backCb] = await Promise.all([
    cb(env, adminId, "admin_user_approve", { id: target.telegram_id }),
    cb(env, adminId, "admin_user_disable", { id: target.telegram_id }),
    cb(env, adminId, "admin_user_remove", { id: target.telegram_id }),
    cb(env, adminId, "admin_user_limits", { id: target.telegram_id }),
    cb(env, adminId, "admin_users", { page: 0 }),
  ]);
  const buttons: ScreenButton[][] = [];
  if (target.status !== "approved") {
    buttons.push([
      { kind: "callback", label: t(lang, "btnApproveUser"), data: approveCb, style: "success" },
    ]);
  }
  if (target.status !== "disabled") {
    buttons.push([
      { kind: "callback", label: t(lang, "btnDisableUser"), data: disableCb, style: "danger" },
    ]);
  }
  buttons.push([
    { kind: "callback", label: t(lang, "btnSetLimits"), data: limitsCb },
    { kind: "callback", label: t(lang, "btnRemoveUser"), data: removeCb, style: "danger" },
  ]);
  buttons.push([{ kind: "callback", label: t(lang, "btnBack"), data: backCb }]);
  return {
    title: t(lang, "userDetailTitle"),
    sections: [
      {
        bodyHtml:
          `${b("Telegram ID")}: ${code(String(target.telegram_id))}<br>` +
          `${b(t(lang, "userStatus"))}: ${esc(userStatusLabel(lang, target.status))}<br>` +
          `${b(t(lang, "settingsLanguage"))}: ${esc(target.language)}<br>` +
          `${b(t(lang, "statInboxes"))}: ${esc(String(stats.inboxes))} · ${b(t(lang, "statMessages"))}: ${esc(String(stats.messages))}<br>` +
          `${b(t(lang, "limitsTitle"))}: ${esc(overrides.maxActiveInboxes === null && overrides.maxLifetimeSeconds === null ? "—" : `${overrides.maxActiveInboxes ?? "—"} / ${overrides.maxLifetimeSeconds ?? "—"}`)}`,
      },
    ],
    buttons,
    isRtl: lang === "fa",
  };
}

export async function buildAdminLimitsScreen(
  env: Env,
  lang: Language,
  adminId: number,
  targetId: number,
): Promise<Screen> {
  const inboxCb = await cb(env, adminId, "admin_limit_set", {
    id: targetId,
    field: "max_active_inboxes",
  });
  const lifetimeCb = await cb(env, adminId, "admin_limit_set", {
    id: targetId,
    field: "max_lifetime_seconds",
  });
  const backCb = await cb(env, adminId, "admin_user", { id: targetId });
  return {
    title: t(lang, "limitsTitle"),
    sections: [],
    buttons: [
      [{ kind: "callback", label: `${t(lang, "statInboxes")} (max)`, data: inboxCb }],
      [{ kind: "callback", label: `${t(lang, "chooseLifetime")} (max)`, data: lifetimeCb }],
      [{ kind: "callback", label: t(lang, "btnBack"), data: backCb }],
    ],
    isRtl: lang === "fa",
  };
}

export async function buildAdminDomainsScreen(
  env: Env,
  lang: Language,
  adminId: number,
  domains: Array<{ id: string; name: string; is_active: number }>,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const d of domains) {
    rows.push([
      {
        kind: "callback",
        label: `${d.name} · ${d.is_active ? t(lang, "domainActive") : t(lang, "domainDisabled")}`,
        data: await cb(env, adminId, "admin_domain_toggle", { id: d.id }),
      },
    ]);
  }
  const addCb = await cb(env, adminId, "admin_domain_add", {});
  const backCb = await cb(env, adminId, "admin", {});
  rows.push([
    { kind: "callback", label: t(lang, "btnAddDomain"), data: addCb },
    { kind: "callback", label: t(lang, "btnBack"), data: backCb },
  ]);
  return {
    title: t(lang, "domainsTitle"),
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export const ADMIN_SETTING_DEFS: Array<{ key: keyof Settings; label: string }> = [
  { key: "maxActiveInboxesPerUser", label: "max_active_inboxes_per_user" },
  { key: "defaultLifetimeSeconds", label: "default_lifetime_seconds" },
  { key: "minLifetimeSeconds", label: "min_lifetime_seconds" },
  { key: "maxLifetimeSeconds", label: "max_lifetime_seconds" },
  { key: "maxMessagesPerInbox", label: "max_messages_per_inbox" },
  { key: "maxMessageSizeBytes", label: "max_message_size_bytes" },
  { key: "maxAttachmentSizeBytes", label: "max_attachment_size_bytes" },
  { key: "maxAttachmentsTotalBytes", label: "max_attachments_total_bytes" },
  { key: "maxPendingAttachmentBytes", label: "max_pending_attachment_bytes" },
  { key: "maxDeliveryAttempts", label: "max_delivery_attempts" },
];

export async function buildAdminSettingsScreen(
  env: Env,
  lang: Language,
  adminId: number,
  settings: Settings,
): Promise<Screen> {
  const rows: ScreenButton[][] = [];
  for (const def of ADMIN_SETTING_DEFS) {
    rows.push([
      {
        kind: "callback",
        label: `${def.label}: ${settings[def.key]}`,
        data: await cb(env, adminId, "admin_setting_edit", { key: def.key }),
      },
    ]);
  }
  const backCb = await cb(env, adminId, "admin", {});
  rows.push([{ kind: "callback", label: t(lang, "btnBack"), data: backCb }]);
  return {
    title: t(lang, "globalSettingsTitle"),
    sections: [],
    buttons: rows,
    isRtl: lang === "fa",
  };
}

export async function buildAdminOutboxScreen(
  env: Env,
  lang: Language,
  adminId: number,
  rows: OutboxRow[],
  status: "pending" | "failed",
  page: number,
  hasMore: boolean,
): Promise<Screen> {
  const btnRows: ScreenButton[][] = [];
  for (const row of rows) {
    btnRows.push([
      {
        kind: "callback",
        label: `${row.kind} · ${row.chat_id} · ×${row.attempts} · ${row.error?.slice(0, 40) ?? ""}`,
        data: await cb(env, adminId, "admin_outbox_retry", { id: row.id }),
      },
    ]);
  }
  const nav: ScreenButton[] = [];
  const other = status === "pending" ? "failed" : "pending";
  nav.push({
    kind: "callback",
    label: status === "pending" ? t(lang, "outboxFailed") : t(lang, "outboxPending"),
    data: await cb(env, adminId, "admin_outbox", { status: other, page: 0 }),
  });
  if (page > 0)
    nav.push({
      kind: "callback",
      label: t(lang, "btnPrev"),
      data: await cb(env, adminId, "admin_outbox", { status, page: page - 1 }),
    });
  if (hasMore)
    nav.push({
      kind: "callback",
      label: t(lang, "btnNext"),
      data: await cb(env, adminId, "admin_outbox", { status, page: page + 1 }),
    });
  if (nav.length) btnRows.push(nav);
  const backCb = await cb(env, adminId, "admin", {});
  btnRows.push([{ kind: "callback", label: t(lang, "btnBack"), data: backCb }]);
  return {
    title: t(lang, "outboxTitle"),
    introHtml: rows.length === 0 ? esc(t(lang, "outboxEmpty")) : undefined,
    sections: [],
    buttons: btnRows,
    isRtl: lang === "fa",
  };
}

export async function buildAdminStatsScreen(
  env: Env,
  lang: Language,
  adminId: number,
  stats: {
    users: Record<UserRow["status"], number>;
    inboxesActive: number;
    inboxesTotal: number;
    messages: number;
    pendingAttachments: number;
    pendingAttachmentBytes: number;
    outbox: Record<OutboxRow["status"], number>;
  },
): Promise<Screen> {
  const backCb = await cb(env, adminId, "admin", {});
  return {
    title: t(lang, "statsTitle"),
    introHtml: esc(t(lang, "healthOk")),
    sections: [],
    table: {
      headers: [t(lang, "settingName"), ""],
      rows: [
        [
          t(lang, "statUsers"),
          `${stats.users.approved} ✓ · ${stats.users.pending} … · ${stats.users.disabled} ✕`,
        ],
        [t(lang, "statInboxes"), `${stats.inboxesActive} / ${stats.inboxesTotal}`],
        [t(lang, "statMessages"), String(stats.messages)],
        [
          t(lang, "statPendingAttachments"),
          `${stats.pendingAttachments} (${formatBytes(stats.pendingAttachmentBytes, lang)})`,
        ],
        [t(lang, "statOutboxPending"), String(stats.outbox.pending + stats.outbox.processing)],
        [t(lang, "statOutboxFailed"), String(stats.outbox.failed)],
      ],
      compact: true,
    },
    buttons: [[{ kind: "callback", label: t(lang, "btnBack"), data: backCb }]],
    isRtl: lang === "fa",
  };
}
