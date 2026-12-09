import { parseAdminId } from "../config";
import { t, tf, type Language } from "../i18n/index";
import {
  addDomain,
  findDomainById,
  findDomainByName,
  listActiveDomains,
  listDomains,
  setDomainActive,
} from "../repositories/domainsRepo";
import {
  countActiveInboxes,
  findInboxByAddress,
  findInboxById,
  listOwnedInboxes,
  purgeInbox,
} from "../repositories/inboxRepo";
import {
  countAllMessages,
  countPendingAttachments,
  findAttachmentById,
  findMessageById,
  findNeighbors,
  listAttachmentsForMessage,
  listMessagesPage,
  resetAttachmentForRetry,
  searchMessages,
  sumPendingAttachmentBytes,
} from "../repositories/messageRepo";
import {
  claimUpdate,
  releaseUpdateClaim,
  clearUiState,
  deleteCallback,
  findCallback,
  getUiState,
  setDashboardMessage,
  setUiState,
} from "../repositories/stateRepo";
import {
  countOutboxByStatus,
  enqueueOutbox,
  listOutbox,
  resetOutboxRow,
} from "../repositories/outboxRepo";
import {
  auditLog,
  countUsersByStatus,
  createUser,
  deleteUser,
  findUser,
  getUserLimitOverride,
  listUsers,
  setUserLanguage,
  setUserLimitOverride,
  setUserStatus,
  upsertUserPresence,
} from "../repositories/usersRepo";
import { getDb } from "../storage/d1";
import { loadSettings, saveSetting } from "../config";
import { getEffectiveLimits, isExpired, lifetimeOptions } from "../services/inboxService";
import {
  createInboxForUser,
  deleteOwnedInbox,
  extendInbox,
  getOwnedInboxOrThrow,
  setOwnedInboxEnabled,
} from "../services/inboxService";
import { processOutbox } from "../services/deliveryService";
import { assertRateLimit } from "../services/rateLimit";
import { parseCallbackData, registerCallback } from "./callbacks";
import { editScreen, sendScreen, type DashboardKind, type SentDashboard } from "./presenter";
import type { Screen } from "./rich";
import * as Screens from "./screens";
import type { TelegramApi } from "./api";
import { TelegramRetryableError } from "./api";
import type { Env, Settings, UserRow } from "../types/env";
import { AppError, Errors } from "../utils/errors";
import { log } from "../utils/log";
import { escapeLike, isValidDomain, isValidLocalPart, parseTelegramId } from "../utils/validation";

export interface HandlerDeps {
  env: Env;
  api: TelegramApi;
}

interface Actor {
  user: UserRow;
  isAdmin: boolean;
  lang: Language;
}

interface Ctx extends HandlerDeps {
  settings: Settings;
  adminId: number | null;
}

const FLOW_TTL_MS = 30 * 60 * 1000;
const PAGE_SIZE = 8;

function isAdminCallbackKind(kind: string): boolean {
  return kind === "admin" || kind.startsWith("admin_");
}

async function withDashboardClose(ctx: Ctx, actor: Actor, screen: Screen): Promise<Screen> {
  const closeData = await registerCallback(ctx.env, actor.user.telegram_id, "dashboard_close", {});
  return {
    ...screen,
    buttons: [
      ...screen.buttons,
      [{ kind: "callback", label: t(actor.lang, "btnCloseDashboard"), data: closeData }],
    ],
  };
}

function langOf(user: UserRow): Language {
  return user.language === "en" ? "en" : "fa";
}

function payloadStr(payload: Record<string, unknown>, key: string): string | null {
  const v = payload[key];
  return typeof v === "string" ? v : null;
}

function payloadNum(payload: Record<string, unknown>, key: string): number | null {
  const v = payload[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function payloadCursor(
  payload: Record<string, unknown>,
): { created_at: string; id: string } | null {
  const v = payload["cursor"];
  if (v && typeof v === "object") {
    const c = v as Record<string, unknown>;
    if (typeof c["created_at"] === "string" && typeof c["id"] === "string") {
      return { created_at: c["created_at"], id: c["id"] };
    }
  }
  return null;
}

function payloadTrail(
  payload: Record<string, unknown>,
): Array<{ created_at: string; id: string } | null> {
  const v = payload["trail"];
  if (!Array.isArray(v)) return [];
  const out: Array<{ created_at: string; id: string } | null> = [];
  for (const item of v) {
    if (item === null) {
      out.push(null);
    } else if (item && typeof item === "object") {
      const c = item as Record<string, unknown>;
      if (typeof c["created_at"] === "string" && typeof c["id"] === "string") {
        out.push({ created_at: c["created_at"], id: c["id"] });
      }
    }
  }
  return out;
}

async function resolveActor(
  ctx: Ctx,
  tgUser: { id: number; username?: string; first_name: string },
): Promise<Actor> {
  const isAdminUser = ctx.adminId !== null && ctx.adminId === tgUser.id;
  const user = await upsertUserPresence(ctx.env, {
    telegramId: tgUser.id,
    username: tgUser.username,
    firstName: tgUser.first_name,
    isAdmin: isAdminUser,
  });
  // The configured administrator is always approved, even on first contact.
  if (isAdminUser && user.status !== "approved") {
    await setUserStatus(ctx.env, tgUser.id, "approved");
    const refreshed = await findUser(ctx.env, tgUser.id);
    return { user: refreshed ?? user, isAdmin: true, lang: langOf(refreshed ?? user) };
  }
  return { user, isAdmin: isAdminUser || user.is_admin === 1, lang: langOf(user) };
}

function gateOf(actor: Actor): "ok" | "pending" | "disabled" {
  if (actor.isAdmin) return "ok";
  return actor.user.status === "approved"
    ? "ok"
    : actor.user.status === "disabled"
      ? "disabled"
      : "pending";
}

/** Render into the stored dashboard message, or send a new one and store it. */
async function showDashboard(
  ctx: Ctx,
  chatId: number,
  actor: Actor,
  screen: Screen,
): Promise<SentDashboard> {
  const renderedScreen = await withDashboardClose(ctx, actor, screen);
  const state = await getUiState(ctx.env, actor.user.telegram_id);
  if (state?.message_id) {
    const kind = (state.message_kind === "std" ? "std" : "rich") as DashboardKind;
    try {
      const edited = await editScreen(ctx.api, chatId, state.message_id, kind, renderedScreen);
      if (edited) {
        await setDashboardMessage(ctx.env, actor.user.telegram_id, edited.messageId, edited.kind);
        return edited;
      }
    } catch (err) {
      if (err instanceof TelegramRetryableError) throw err;
      log("warn", "dashboard edit failed, sending new", {
        error: err instanceof Error ? err.message : "unknown",
      });
    }
  }
  const sent = await sendScreen(ctx.api, chatId, renderedScreen);
  await setDashboardMessage(ctx.env, actor.user.telegram_id, sent.messageId, sent.kind);
  return sent;
}

/** Render into a specific message (a callback's message), without touching the dashboard ref. */
async function editMessageInPlace(
  ctx: Ctx,
  chatId: number,
  messageId: number,
  screen: Screen,
): Promise<SentDashboard | null> {
  try {
    return await editScreen(ctx.api, chatId, messageId, "rich", screen);
  } catch (err) {
    if (err instanceof TelegramRetryableError) throw err;
    return null;
  }
}

async function setFlow(
  ctx: Ctx,
  userId: number,
  flow: string,
  step: string,
  data: Record<string, unknown>,
): Promise<void> {
  const existing = await getUiState(ctx.env, userId);
  await setUiState(ctx.env, userId, {
    flow,
    step,
    data,
    messageId: existing?.message_id ?? null,
    messageKind: existing?.message_kind ?? null,
  });
}

async function clearFlow(ctx: Ctx, userId: number): Promise<void> {
  const existing = await getUiState(ctx.env, userId);
  if (existing) {
    await setUiState(ctx.env, userId, {
      flow: "idle",
      step: "idle",
      data: {},
      messageId: existing.message_id,
      messageKind: existing.message_kind,
    });
  } else {
    await clearUiState(ctx.env, userId);
  }
}

async function homeScreen(ctx: Ctx, actor: Actor): Promise<Screen> {
  const active = await countActiveInboxes(
    ctx.env,
    actor.user.telegram_id,
    new Date().toISOString(),
  );
  return Screens.buildHomeScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    actor.isAdmin,
    active,
  );
}

async function gateScreen(ctx: Ctx, actor: Actor): Promise<Screen> {
  if (gateOf(actor) === "disabled") return Screens.buildDisabledScreen(actor.lang);
  return Screens.buildPendingScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    actor.user.telegram_id,
  );
}

function errorScreenText(lang: Language, err: unknown): string {
  if (err instanceof AppError) {
    switch (err.code) {
      case "INBOX_NOT_FOUND":
      case "NOT_FOUND":
        return t(lang, "errorNotFound");
      case "LIMIT_REACHED":
        return t(lang, "limitReached");
      case "TOO_MANY_ATTEMPTS":
        return t(lang, "errorRateLimited");
      case "FORBIDDEN":
      case "USER_DISABLED":
      case "USER_PENDING":
        return t(lang, "errorForbidden");
      case "INVALID_NAME":
        return t(lang, "invalidName");
      default:
        return t(lang, "errorGeneric");
    }
  }
  return t(lang, "errorGeneric");
}

export async function handleTelegramUpdate(deps: HandlerDeps, update: unknown): Promise<void> {
  const { env, api } = deps;
  if (!update || typeof update !== "object") return;
  const u = update as Record<string, unknown>;
  const updateId = u["update_id"];
  if (typeof updateId !== "number" || !Number.isInteger(updateId)) return;
  const settings = await loadSettings(env);
  const adminId = parseAdminId(env);
  const ctx: Ctx = { env, api, settings, adminId };

  // Idempotency first: a retried webhook delivery must not re-run effects.
  let isNew: boolean;
  try {
    isNew = await claimUpdate(env, updateId);
  } catch (err) {
    log("error", "update dedupe unavailable", {
      error: err instanceof Error ? err.message : "unknown",
    });
    throw err;
  }
  if (!isNew) return;

  try {
    const callbackQuery = u["callback_query"] as Record<string, unknown> | undefined;
    const message = u["message"] as Record<string, unknown> | undefined;
    if (callbackQuery) {
      await handleCallback(ctx, callbackQuery);
    } else if (message) {
      await handleMessage(ctx, message);
    }
    // All other update types are ignored (private-chat bot, message +
    // callback_query only). Webhook should use allowed_updates accordingly.
  } catch (err) {
    await releaseUpdateClaim(env, updateId).catch((releaseError) => {
      log("error", "failed to release update claim after handler error", {
        error: releaseError instanceof Error ? releaseError.message : "unknown",
      });
    });
    log("error", "update handling failed", {
      error: err instanceof Error ? err.message : "unknown",
    });
    throw err;
  }
}

async function handleMessage(ctx: Ctx, message: Record<string, unknown>): Promise<void> {
  const chat = message["chat"] as Record<string, unknown> | undefined;
  const from = message["from"] as Record<string, unknown> | undefined;
  if (!chat || chat["type"] !== "private" || !from || typeof from["id"] !== "number") return;
  const chatId = chat["id"] as number;
  const tgUser = {
    id: from["id"] as number,
    username: typeof from["username"] === "string" ? from["username"] : undefined,
    first_name: typeof from["first_name"] === "string" ? from["first_name"] : "",
  };
  const actor = await resolveActor(ctx, tgUser);
  const text = typeof message["text"] === "string" ? message["text"] : "";

  if (text.startsWith("/")) {
    await clearFlow(ctx, actor.user.telegram_id);
    await handleCommand(ctx, actor, chatId, text);
    return;
  }

  if (!text.trim()) return;

  // Text input for an active multi-step flow.
  const state = await getUiState(ctx.env, actor.user.telegram_id);
  if (state && state.flow !== "idle") {
    const ageMs = Date.now() - Date.parse(state.updated_at);
    if (ageMs > FLOW_TTL_MS) {
      await clearFlow(ctx, actor.user.telegram_id);
    } else {
      const handled = await handleFlowText(ctx, actor, chatId, state, text.trim());
      if (handled) return;
    }
  }

  if (gateOf(actor) !== "ok") {
    await showDashboard(ctx, chatId, actor, await gateScreen(ctx, actor));
    return;
  }
  await showDashboard(ctx, chatId, actor, await homeScreen(ctx, actor));
}

async function handleCommand(ctx: Ctx, actor: Actor, chatId: number, text: string): Promise<void> {
  const [rawCommand, ...rest] = text.trim().split(/\s+/);
  const command = (rawCommand ?? "").split("@")[0]!.toLowerCase();
  const arg = rest.join(" ").trim();
  const { lang } = actor;

  if (gateOf(actor) !== "ok" && command !== "/start") {
    await showDashboard(ctx, chatId, actor, await gateScreen(ctx, actor));
    return;
  }

  switch (command) {
    case "/start":
    case "/menu": {
      if (gateOf(actor) !== "ok") {
        await showDashboard(ctx, chatId, actor, await gateScreen(ctx, actor));
        return;
      }
      if (actor.isAdmin && command === "/start") {
        await showDashboard(
          ctx,
          chatId,
          actor,
          await Screens.buildAdminHomeScreen(ctx.env, lang, actor.user.telegram_id),
        );
        return;
      }
      await showDashboard(ctx, chatId, actor, await homeScreen(ctx, actor));
      return;
    }
    case "/cancel": {
      await showDashboard(ctx, chatId, actor, await homeScreen(ctx, actor));
      return;
    }
    case "/new": {
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildNewInboxScreen(ctx.env, lang, actor.user.telegram_id),
      );
      return;
    }
    case "/inbox": {
      if (arg) {
        const inbox = await findInboxByAddress(ctx.env, arg.toLowerCase());
        if (inbox && inbox.user_id === actor.user.telegram_id && !isExpired(inbox.expires_at)) {
          const count = await countMessagesForInbox(ctx.env, inbox.id);
          await showDashboard(
            ctx,
            chatId,
            actor,
            await Screens.buildInboxDetailScreen(
              ctx.env,
              lang,
              actor.user.telegram_id,
              inbox,
              count,
            ),
          );
          return;
        }
        await showDashboard(ctx, chatId, actor, await inboxListScreen(ctx, actor, 0));
        return;
      }
      await showDashboard(ctx, chatId, actor, await inboxListScreen(ctx, actor, 0));
      return;
    }
    case "/refresh": {
      await processOutbox(ctx.env, ctx.api, ctx.settings, { limit: 3, chatId }).catch((err) => {
        log("warn", "opportunistic outbox processing failed", {
          error: err instanceof Error ? err.message : "unknown",
        });
      });
      await showDashboard(ctx, chatId, actor, await homeScreen(ctx, actor));
      return;
    }
    case "/search": {
      await setFlow(ctx, actor.user.telegram_id, "search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "searchTitle"),
        t(lang, "askSearchQuery"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return;
    }
    case "/settings": {
      const limits = await getEffectiveLimits(ctx.env, ctx.settings, actor.user.telegram_id);
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildSettingsScreen(
          ctx.env,
          lang,
          actor.user.telegram_id,
          actor.user,
          limits,
        ),
      );
      return;
    }
    case "/help": {
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildHelpScreen(ctx.env, lang, actor.user.telegram_id),
      );
      return;
    }
    case "/admin": {
      if (!actor.isAdmin) {
        await showDashboard(ctx, chatId, actor, await homeScreen(ctx, actor));
        return;
      }
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildAdminHomeScreen(ctx.env, lang, actor.user.telegram_id),
      );
      return;
    }
    case "/users": {
      if (!actor.isAdmin) return;
      await showDashboard(ctx, chatId, actor, await adminUsersScreen(ctx, actor, 0));
      return;
    }
    case "/domains": {
      if (!actor.isAdmin) return;
      await showDashboard(ctx, chatId, actor, await adminDomainsScreen(ctx, actor));
      return;
    }
    case "/stats":
    case "/status": {
      if (!actor.isAdmin) return;
      await showDashboard(ctx, chatId, actor, await adminStatsScreen(ctx, actor));
      return;
    }
    case "/adduser": {
      if (!actor.isAdmin) return;
      const id = parseTelegramId(arg);
      if (id === null) {
        await setFlow(ctx, actor.user.telegram_id, "admin_add_user", "ask_id", {});
        const screen = await Screens.buildAskScreen(
          ctx.env,
          lang,
          actor.user.telegram_id,
          t(lang, "btnAddUser"),
          t(lang, "askAddUserId"),
        );
        await showDashboard(ctx, chatId, actor, screen);
        return;
      }
      await addUserById(ctx, actor, chatId, id);
      return;
    }
    case "/user": {
      if (!actor.isAdmin) return;
      const id = parseTelegramId(arg);
      if (id === null) {
        await setFlow(ctx, actor.user.telegram_id, "admin_user_search", "ask_id", {});
        const screen = await Screens.buildAskScreen(
          ctx.env,
          lang,
          actor.user.telegram_id,
          t(lang, "adminUsersTitle"),
          t(lang, "adminSearchUserHint"),
        );
        await showDashboard(ctx, chatId, actor, screen);
        return;
      }
      await showDashboard(ctx, chatId, actor, await adminUserDetailScreen(ctx, actor, id));
      return;
    }
    default: {
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildHelpScreen(ctx.env, lang, actor.user.telegram_id),
      );
      return;
    }
  }
}

async function countMessagesForInbox(env: Env, inboxId: string): Promise<number> {
  const db = getDb(env);
  const row = await db
    .prepare("SELECT COUNT(*) AS c FROM messages WHERE inbox_id = ?")
    .bind(inboxId)
    .first<{ c: number }>();
  return row?.c ?? 0;
}

async function inboxListScreen(ctx: Ctx, actor: Actor, page: number): Promise<Screen> {
  const inboxes = await listOwnedInboxes(ctx.env, actor.user.telegram_id, {
    limit: PAGE_SIZE + 1,
    offset: page * PAGE_SIZE,
  });
  const hasMore = inboxes.length > PAGE_SIZE;
  return Screens.buildInboxListScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    inboxes.slice(0, PAGE_SIZE),
    page,
    hasMore,
  );
}

// prettier-ignore
async function inboxSearchResultsScreen(
  ctx: Ctx,
  actor: Actor,
  query: string,
  page: number,
): Promise<Screen> {
  const allInboxes = [];
  let offset = 0;
  while (true) {
    const batch = await listOwnedInboxes(ctx.env, actor.user.telegram_id, {
      limit: 500,
      offset,
    });
    allInboxes.push(...batch);
    if (batch.length < 500) break;
    offset += batch.length;
  }
  const normalized = query.toLocaleLowerCase();
  const matches = allInboxes.filter(
    (inbox) =>
      (inbox.display_name ?? "").toLocaleLowerCase().includes(normalized) ||
      inbox.address.toLocaleLowerCase().includes(normalized),
  );
  const offsetRows = page * PAGE_SIZE;
  const pageRows = matches.slice(offsetRows, offsetRows + PAGE_SIZE + 1);
  const hasMore = pageRows.length > PAGE_SIZE;
  return Screens.buildInboxListScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    pageRows.slice(0, PAGE_SIZE),
    page,
    hasMore,
    { searchQuery: query, searchCount: matches.length },
  );
}

async function adminUsersScreen(ctx: Ctx, actor: Actor, page: number): Promise<Screen> {
  const users = await listUsers(ctx.env, { limit: PAGE_SIZE + 1, offset: page * PAGE_SIZE });
  const hasMore = users.length > PAGE_SIZE;
  return Screens.buildAdminUsersScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    users.slice(0, PAGE_SIZE),
    page,
    hasMore,
  );
}

async function adminDomainsScreen(ctx: Ctx, actor: Actor): Promise<Screen> {
  const domains = await listDomains(ctx.env);
  const rows = domains.length > 0 ? domains : await listActiveDomains(ctx.env);
  return Screens.buildAdminDomainsScreen(ctx.env, actor.lang, actor.user.telegram_id, rows);
}

async function adminUserDetailScreen(ctx: Ctx, actor: Actor, targetId: number): Promise<Screen> {
  const target = await findUser(ctx.env, targetId);
  if (!target) throw Errors.notFound(t(actor.lang, "userNotFound"));
  const db = getDb(ctx.env);
  const inboxes = await db
    .prepare("SELECT COUNT(*) AS c FROM inboxes WHERE user_id = ?")
    .bind(targetId)
    .first<{ c: number }>();
  const messages = await db
    .prepare(
      "SELECT COUNT(*) AS c FROM messages WHERE inbox_id IN (SELECT id FROM inboxes WHERE user_id = ?)",
    )
    .bind(targetId)
    .first<{ c: number }>();
  const overrides = await getUserLimitOverride(ctx.env, targetId);
  return Screens.buildAdminUserDetailScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    target,
    { inboxes: inboxes?.c ?? 0, messages: messages?.c ?? 0 },
    overrides,
  );
}

async function adminStatsScreen(ctx: Ctx, actor: Actor): Promise<Screen> {
  const [users, inboxes, messages, pendingAttachments, pendingBytes, outbox] = await Promise.all([
    countUsersByStatus(ctx.env),
    (async () => {
      const db = getDb(ctx.env);
      const now = new Date().toISOString();
      const active = await db
        .prepare("SELECT COUNT(*) AS c FROM inboxes WHERE status = 'active' AND expires_at > ?")
        .bind(now)
        .first<{ c: number }>();
      const total = await db.prepare("SELECT COUNT(*) AS c FROM inboxes").first<{ c: number }>();
      return { active: active?.c ?? 0, total: total?.c ?? 0 };
    })(),
    countAllMessages(ctx.env),
    countPendingAttachments(ctx.env),
    sumPendingAttachmentBytes(ctx.env),
    countOutboxByStatus(ctx.env),
  ]);
  return Screens.buildAdminStatsScreen(ctx.env, actor.lang, actor.user.telegram_id, {
    users,
    inboxesActive: inboxes.active,
    inboxesTotal: inboxes.total,
    messages,
    pendingAttachments,
    pendingAttachmentBytes: pendingBytes,
    outbox,
  });
}

async function addUserById(
  ctx: Ctx,
  actor: Actor,
  chatId: number,
  targetId: number,
): Promise<void> {
  const existing = await findUser(ctx.env, targetId);
  if (existing) {
    if (existing.status !== "approved") {
      await setUserStatus(ctx.env, targetId, "approved");
      await auditLog(ctx.env, actor.user.telegram_id, "user.approve", String(targetId), null);
    }
  } else {
    await createUser(ctx.env, {
      telegramId: targetId,
      status: "approved",
      isAdmin: false,
      language: "fa",
    });
    await auditLog(ctx.env, actor.user.telegram_id, "user.add", String(targetId), null);
  }
  await showDashboard(ctx, chatId, actor, await adminUserDetailScreen(ctx, actor, targetId));
}

async function createInboxScreen(
  ctx: Ctx,
  actor: Actor,
  flow: Record<string, unknown>,
  displayName: string | null,
): Promise<Screen> {
  const domain = payloadStr(flow, "domain");
  const lifetime = payloadNum(flow, "lifetime");
  const mode = payloadStr(flow, "mode") ?? "random";
  const localPart = payloadStr(flow, "name");
  if (!domain || lifetime === null) throw Errors.invalidRequest("missing inbox parameters");

  await assertRateLimit(ctx.env, actor.user.telegram_id, "create_inbox");
  try {
    const { inbox } = await createInboxForUser(ctx.env, ctx.settings, actor.user.telegram_id, {
      localPart: mode === "custom" ? (localPart ?? undefined) : undefined,
      displayName,
      domainName: domain,
      lifetimeSeconds: lifetime,
    });
    await clearFlow(ctx, actor.user.telegram_id);
    return Screens.buildCreatedScreen(ctx.env, actor.lang, actor.user.telegram_id, inbox);
  } catch (err) {
    if (err instanceof AppError && err.code === "NAME_TAKEN") {
      const alternatives =
        (err.details as { alternatives?: string[] } | undefined)?.alternatives ?? [];
      const rows: Screen["buttons"] = [];
      for (const alternative of alternatives) {
        const data = await registerCallback(ctx.env, actor.user.telegram_id, "new_lifetime", {
          mode: "custom",
          name: alternative,
          domain,
          lifetime,
          displayName: displayName ?? "",
        });
        rows.push([{ kind: "callback", label: `${alternative}@${domain}`, data }]);
      }
      const customCb = await registerCallback(ctx.env, actor.user.telegram_id, "new_custom", {});
      rows.push([{ kind: "callback", label: t(actor.lang, "btnCustom"), data: customCb }]);
      return {
        title: t(actor.lang, "nameTaken"),
        introHtml: t(actor.lang, "nameTakenSuggest"),
        sections: [],
        buttons: rows,
        isRtl: actor.lang === "fa",
      };
    }
    throw err;
  }
}

async function handleFlowText(
  ctx: Ctx,
  actor: Actor,
  chatId: number,
  state: { flow: string; step: string; data: Record<string, unknown> },
  text: string,
): Promise<boolean> {
  const { lang } = actor;
  if (gateOf(actor) !== "ok") {
    // Pending/disabled users cannot run flows.
    await clearFlow(ctx, actor.user.telegram_id);
    return false;
  }

  if (state.flow === "create_custom" && state.step === "ask_name") {
    const name = text.toLowerCase();
    if (!isValidLocalPart(name, ctx.settings.maxNameLength)) {
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "newTitle"),
        `${t(lang, "invalidName")} ${t(lang, "customNameHint")}`,
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    const domains = await listActiveDomains(ctx.env);
    await setFlow(ctx, actor.user.telegram_id, "create", "choose_domain", { mode: "custom", name });
    await showDashboard(
      ctx,
      chatId,
      actor,
      await Screens.buildDomainScreen(ctx.env, lang, actor.user.telegram_id, domains, {
        mode: "custom",
        name,
      }),
    );
    return true;
  }

  if (state.flow === "create_display_name" && state.step === "ask_name") {
    const displayName = text.trim();
    if (Array.from(displayName).length > 48 || /[\u0000-\u001f\u007f]/.test(displayName)) {
      const screen = await Screens.buildInboxNameScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        state.data,
      );
      screen.introHtml = `${t(lang, "inboxNameTooLong")}<br>${t(lang, "askInboxDisplayName")}`;
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    try {
      const screen = await createInboxScreen(ctx, actor, state.data, displayName || null);
      await showDashboard(ctx, chatId, actor, screen);
    } catch (err) {
      const screen = await Screens.buildInboxNameScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        state.data,
      );
      screen.introHtml = `${errorScreenText(lang, err)}<br>${t(lang, "askInboxDisplayName")}`;
      await showDashboard(ctx, chatId, actor, screen);
    }
    return true;
  }

  if (state.flow === "search" && state.step === "ask_query") {
    await clearFlow(ctx, actor.user.telegram_id);
    if (text.length < 2) {
      await setFlow(ctx, actor.user.telegram_id, "search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "searchTitle"),
        t(lang, "searchTooShort"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    try {
      await assertRateLimit(ctx.env, actor.user.telegram_id, "search");
    } catch {
      await setFlow(ctx, actor.user.telegram_id, "search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "searchTitle"),
        t(lang, "errorRateLimited"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    const screen = await searchResultsScreen(ctx, actor, text);
    await showDashboard(ctx, chatId, actor, screen);
    return true;
  }

  if (state.flow === "inbox_search" && state.step === "ask_query") {
    await clearFlow(ctx, actor.user.telegram_id);
    if (text.length < 2) {
      await setFlow(ctx, actor.user.telegram_id, "inbox_search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "inboxListTitle"),
        t(lang, "searchTooShort"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    try {
      await assertRateLimit(ctx.env, actor.user.telegram_id, "search");
    } catch {
      await setFlow(ctx, actor.user.telegram_id, "inbox_search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "inboxListTitle"),
        t(lang, "errorRateLimited"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    await showDashboard(ctx, chatId, actor, await inboxSearchResultsScreen(ctx, actor, text, 0));
    return true;
  }

  if (state.flow === "admin_add_user" && state.step === "ask_id") {
    if (!actor.isAdmin) return false;
    const id = parseTelegramId(text);
    await clearFlow(ctx, actor.user.telegram_id);
    if (id === null) {
      await setFlow(ctx, actor.user.telegram_id, "admin_add_user", "ask_id", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "btnAddUser"),
        t(lang, "invalidUserId"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    await addUserById(ctx, actor, chatId, id);
    return true;
  }

  if (state.flow === "admin_user_search" && state.step === "ask_id") {
    if (!actor.isAdmin) return false;
    const id = parseTelegramId(text);
    await clearFlow(ctx, actor.user.telegram_id);
    if (id === null) {
      await showDashboard(ctx, chatId, actor, await adminUsersScreen(ctx, actor, 0));
      return true;
    }
    await showDashboard(
      ctx,
      chatId,
      actor,
      await adminUserDetailScreen(ctx, actor, id).catch(async () =>
        adminUsersScreen(ctx, actor, 0),
      ),
    );
    return true;
  }

  if (state.flow === "admin_add_domain" && state.step === "ask_domain") {
    if (!actor.isAdmin) return false;
    const domain = text.toLowerCase();
    await clearFlow(ctx, actor.user.telegram_id);
    if (!isValidDomain(domain)) {
      await setFlow(ctx, actor.user.telegram_id, "admin_add_domain", "ask_domain", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        actor.user.telegram_id,
        t(lang, "domainsTitle"),
        t(lang, "invalidDomain"),
      );
      await showDashboard(ctx, chatId, actor, screen);
      return true;
    }
    const existing = await findDomainByName(ctx.env, domain);
    if (existing) {
      await showDashboard(ctx, chatId, actor, await adminDomainsScreen(ctx, actor));
      return true;
    }
    await addDomain(ctx.env, domain);
    await auditLog(ctx.env, actor.user.telegram_id, "domain.add", domain, null);
    await showDashboard(ctx, chatId, actor, await adminDomainsScreen(ctx, actor));
    return true;
  }

  if (state.flow === "admin_set_limit" && state.step === "ask_value") {
    if (!actor.isAdmin) return false;
    const targetId = payloadNum(state.data, "id");
    const field = payloadStr(state.data, "field");
    await clearFlow(ctx, actor.user.telegram_id);
    if (targetId === null || (field !== "max_active_inboxes" && field !== "max_lifetime_seconds")) {
      await showDashboard(ctx, chatId, actor, await adminUsersScreen(ctx, actor, 0));
      return true;
    }
    const value = Number.parseInt(text, 10);
    if (!Number.isFinite(value) || value < 0) {
      await showDashboard(ctx, chatId, actor, await adminUserDetailScreen(ctx, actor, targetId));
      return true;
    }
    const current = await getUserLimitOverride(ctx.env, targetId);
    const next = {
      maxActiveInboxes: current.maxActiveInboxes,
      maxLifetimeSeconds: current.maxLifetimeSeconds,
    };
    if (field === "max_active_inboxes") {
      next.maxActiveInboxes = value === 0 ? null : Math.min(50, Math.max(1, value));
    } else {
      next.maxLifetimeSeconds = value === 0 ? null : Math.min(2_592_000, Math.max(60, value));
    }
    await setUserLimitOverride(ctx.env, targetId, next);
    await auditLog(
      ctx.env,
      actor.user.telegram_id,
      "user.limit",
      String(targetId),
      `${field}=${value}`,
    );
    await showDashboard(ctx, chatId, actor, await adminUserDetailScreen(ctx, actor, targetId));
    return true;
  }

  if (state.flow === "admin_setting_edit" && state.step === "ask_value") {
    if (!actor.isAdmin) return false;
    const key = payloadStr(state.data, "key");
    await clearFlow(ctx, actor.user.telegram_id);
    const value = Number.parseInt(text, 10);
    const def = Screens.ADMIN_SETTING_DEFS.find((d) => d.key === key);
    if (!def || !Number.isFinite(value) || value <= 0) {
      await showDashboard(
        ctx,
        chatId,
        actor,
        await Screens.buildAdminSettingsScreen(ctx.env, lang, actor.user.telegram_id, ctx.settings),
      );
      return true;
    }
    const clamped = clampSettingValue(def.key, value);
    await saveSetting(ctx.env, def.key, clamped);
    await auditLog(ctx.env, actor.user.telegram_id, "setting.update", def.key, String(clamped));
    const fresh = await loadSettings(ctx.env);
    await showDashboard(
      ctx,
      chatId,
      actor,
      await Screens.buildAdminSettingsScreen(ctx.env, lang, actor.user.telegram_id, fresh),
    );
    return true;
  }

  return false;
}

function clampSettingValue(key: keyof Settings, value: number): number {
  const ranges: Partial<Record<keyof Settings, [number, number]>> = {
    maxActiveInboxesPerUser: [1, 50],
    defaultLifetimeSeconds: [60, 2_592_000],
    minLifetimeSeconds: [60, 86_400],
    maxLifetimeSeconds: [300, 2_592_000],
    maxMessagesPerInbox: [1, 1000],
    maxMessageSizeBytes: [1024, 5_242_880],
    maxAttachmentSizeBytes: [1024, 1_900_000],
    maxAttachmentsTotalBytes: [1024, 1_900_000],
    maxPendingAttachmentBytes: [1_048_576, 500_000_000],
    maxDeliveryAttempts: [1, 10],
  };
  const [min, max] = ranges[key] ?? [1, Number.MAX_SAFE_INTEGER];
  return Math.min(max, Math.max(min, Math.floor(value)));
}

async function searchResultsScreen(ctx: Ctx, actor: Actor, query: string): Promise<Screen> {
  const inboxes = await listOwnedInboxes(ctx.env, actor.user.telegram_id, {
    limit: 200,
    offset: 0,
  });
  const pattern = `%${escapeLike(query)}%`;
  const rows = await searchMessages(
    ctx.env,
    inboxes.map((i) => i.id),
    pattern,
    20,
  );
  const byId = new Map(inboxes.map((i) => [i.id, i]));
  const results = rows
    .filter((m) => byId.has(m.inbox_id))
    .map((m) => ({ message: m, inbox: byId.get(m.inbox_id)! }));
  return Screens.buildSearchResultsScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    query,
    results,
  );
}

// ---------------------------------------------------------------------------
// Callbacks
// ---------------------------------------------------------------------------

interface CallbackOutcome {
  screen: Screen;
  answer?: string;
  alert?: boolean;
  /** When set, the screen replaces the callback's own message in place. */
  inPlace?: boolean;
}

async function handleCallback(ctx: Ctx, query: Record<string, unknown>): Promise<void> {
  const from = query["from"] as Record<string, unknown> | undefined;
  const queryId = query["id"] as string | undefined;
  if (!from || typeof from["id"] !== "number" || !queryId) return;
  const actor = await resolveActor(ctx, {
    id: from["id"] as number,
    username: typeof from["username"] === "string" ? from["username"] : undefined,
    first_name: typeof from["first_name"] === "string" ? from["first_name"] : "",
  });
  const message = query["message"] as Record<string, unknown> | undefined;
  const chatId = (message?.["chat"] as Record<string, unknown> | undefined)?.["id"] as
    number | undefined;
  const messageId = message?.["message_id"] as number | undefined;

  const answer = async (text?: string, showAlert = false): Promise<void> => {
    await ctx.api.answerCallbackQuery({ callbackQueryId: queryId, text, showAlert });
  };

  const callbackId = parseCallbackData(query["data"] as string | undefined);
  if (!callbackId) {
    await answer(t(actor.lang, "errorStale"), true);
    return;
  }
  const row = await findCallback(ctx.env, callbackId);
  if (!row) {
    await answer(t(actor.lang, "errorStale"), true);
    return;
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    await deleteCallback(ctx.env, callbackId).catch(() => undefined);
    await answer(t(actor.lang, "callbackExpired"), true);
    return;
  }
  if (row.owner_id !== actor.user.telegram_id) {
    await answer(t(actor.lang, "errorForbidden"), true);
    return;
  }
  if (isAdminCallbackKind(row.kind) && !actor.isAdmin) {
    await answer(t(actor.lang, "errorForbidden"), true);
    return;
  }
  if (gateOf(actor) !== "ok" && row.kind !== "set_lang" && row.kind !== "dashboard_close") {
    await answer(t(actor.lang, "notAuthorized"), true);
    if (chatId !== undefined) {
      await showDashboard(ctx, chatId, actor, await gateScreen(ctx, actor));
    }
    return;
  }

  if (row.kind === "dashboard_close") {
    if (chatId === undefined || messageId === undefined || chatId !== actor.user.telegram_id) {
      await answer(t(actor.lang, "errorForbidden"), true);
      return;
    }
    const deleted = await ctx.api.deleteMessage(chatId, messageId);
    if (!deleted) {
      await answer(t(actor.lang, "dashboardCloseFailed"), true);
      return;
    }
    await clearUiState(ctx.env, actor.user.telegram_id);
    await deleteCallback(ctx.env, callbackId).catch(() => undefined);
    await answer(t(actor.lang, "dashboardClosed"));
    return;
  }

  await deleteCallback(ctx.env, callbackId);

  let outcome: CallbackOutcome;
  try {
    outcome = await dispatchCallback(ctx, actor, row.kind, row.payload);
  } catch (err) {
    log("warn", "callback dispatch failed", {
      kind: row.kind,
      error: err instanceof Error ? err.message : "unknown",
    });
    const fallback =
      gateOf(actor) !== "ok" ? await gateScreen(ctx, actor) : await homeScreen(ctx, actor);
    outcome = { screen: fallback, answer: errorScreenText(actor.lang, err), alert: true };
  }

  // Acknowledge the callback before potentially slow dashboard edits/replacements.
  await answer(outcome.answer, outcome.alert ?? false);

  if (chatId !== undefined && messageId !== undefined) {
    const renderedScreen = await withDashboardClose(ctx, actor, outcome.screen);
    const state = await getUiState(ctx.env, actor.user.telegram_id);
    const isDashboard = state?.message_id === messageId;
    const edited = await editMessageInPlace(ctx, chatId, messageId, renderedScreen);
    if (edited && isDashboard) {
      await setDashboardMessage(ctx.env, actor.user.telegram_id, edited.messageId, edited.kind);
    } else if (!edited) {
      // Message gone or uneditable: send a replacement and track it.
      const sent = await sendScreen(ctx.api, chatId, renderedScreen);
      await setDashboardMessage(ctx.env, actor.user.telegram_id, sent.messageId, sent.kind);
    }
  } else if (chatId !== undefined) {
    await showDashboard(ctx, chatId, actor, outcome.screen);
  }
}

async function dispatchCallback(
  ctx: Ctx,
  actor: Actor,
  kind: string,
  payload: Record<string, unknown>,
): Promise<CallbackOutcome> {
  const { lang } = actor;
  const userId = actor.user.telegram_id;

  switch (kind) {
    case "home":
      return { screen: await homeScreen(ctx, actor) };
    case "help":
      return { screen: await Screens.buildHelpScreen(ctx.env, lang, userId) };
    case "settings": {
      const limits = await getEffectiveLimits(ctx.env, ctx.settings, userId);
      return {
        screen: await Screens.buildSettingsScreen(ctx.env, lang, userId, actor.user, limits),
      };
    }
    case "settings_lang":
      return { screen: await Screens.buildLanguageScreen(ctx.env, lang, userId, "settings") };
    case "set_lang": {
      const next = payloadStr(payload, "lang") === "en" ? "en" : "fa";
      await setUserLanguage(ctx.env, userId, next);
      const nextLang: Language = next;
      const back = payloadStr(payload, "back") ?? "home";
      let screen: Screen;
      if (back === "settings") {
        const limits = await getEffectiveLimits(ctx.env, ctx.settings, userId);
        const refreshed = (await findUser(ctx.env, userId)) ?? actor.user;
        screen = await Screens.buildSettingsScreen(ctx.env, nextLang, userId, refreshed, limits);
      } else if (back === "pending") {
        screen = await Screens.buildPendingScreen(ctx.env, nextLang, userId, userId);
      } else {
        screen = await Screens.buildHomeScreen(
          ctx.env,
          nextLang,
          userId,
          actor.isAdmin,
          await countActiveInboxes(ctx.env, userId, new Date().toISOString()),
        );
      }
      return { screen, answer: t(nextLang, "languageSet") };
    }
    case "flow_cancel": {
      await clearFlow(ctx, userId);
      return { screen: await homeScreen(ctx, actor) };
    }
    case "new":
      return { screen: await Screens.buildNewInboxScreen(ctx.env, lang, userId) };
    case "new_random": {
      await setFlow(ctx, userId, "create", "choose_domain", { mode: "random" });
      const domains = await listActiveDomains(ctx.env);
      return {
        screen: await Screens.buildDomainScreen(ctx.env, lang, userId, domains, { mode: "random" }),
      };
    }
    case "new_custom": {
      await setFlow(ctx, userId, "create_custom", "ask_name", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        userId,
        t(lang, "newTitle"),
        `${t(lang, "askCustomName")} ${t(lang, "customNameHint")}`,
      );
      return { screen };
    }
    case "new_domain": {
      const domain = payloadStr(payload, "domain");
      const mode = payloadStr(payload, "mode") ?? "random";
      const name = payloadStr(payload, "name");
      if (!domain) throw Errors.invalidRequest("missing domain");
      const limits = await getEffectiveLimits(ctx.env, ctx.settings, userId);
      const options = lifetimeOptions(ctx.settings, limits.maxLifetimeSeconds);
      return {
        screen: await Screens.buildLifetimeScreen(ctx.env, lang, userId, options, {
          mode,
          ...(name ? { name } : {}),
          domain,
        }),
      };
    }
    case "new_lifetime": {
      const domain = payloadStr(payload, "domain");
      const lifetime = payloadNum(payload, "lifetime");
      const mode = payloadStr(payload, "mode") ?? "random";
      const localPart = payloadStr(payload, "name");
      if (!domain || lifetime === null) throw Errors.invalidRequest("missing domain/lifetime");
      const preservedName = payloadStr(payload, "displayName");
      if (preservedName !== null) {
        return { screen: await createInboxScreen(ctx, actor, payload, preservedName || null) };
      }
      const flow = {
        mode,
        ...(localPart ? { name: localPart } : {}),
        domain,
        lifetime,
      };
      await setFlow(ctx, userId, "create_display_name", "ask_name", flow);
      return { screen: await Screens.buildInboxNameScreen(ctx.env, lang, userId, flow) };
    }
    case "new_name_skip": {
      return { screen: await createInboxScreen(ctx, actor, payload, null) };
    }
    case "inbox_list": {
      const page = payloadNum(payload, "page") ?? 0;
      return { screen: await inboxListScreen(ctx, actor, Math.max(0, page)) };
    }
    case "inbox_search": {
      await setFlow(ctx, userId, "inbox_search", "ask_query", {});
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          userId,
          t(lang, "inboxListTitle"),
          t(lang, "askInboxSearchQuery"),
        ),
      };
    }
    case "inbox_search_page": {
      const query = payloadStr(payload, "query");
      const page = payloadNum(payload, "page") ?? 0;
      if (!query) throw Errors.invalidRequest("missing inbox search query");
      return { screen: await inboxSearchResultsScreen(ctx, actor, query, Math.max(0, page)) };
    }
    case "inbox_open": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, id);
      const count = await countMessagesForInbox(ctx.env, inbox.id);
      return { screen: await Screens.buildInboxDetailScreen(ctx.env, lang, userId, inbox, count) };
    }
    case "inbox_messages": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, id);
      const cursor = payloadCursor(payload);
      const trail = payloadTrail(payload);
      const page = await listMessagesPage(ctx.env, inbox.id, { limit: PAGE_SIZE, cursor });
      return {
        screen: await Screens.buildMessageListScreen(
          ctx.env,
          lang,
          userId,
          inbox,
          page.rows,
          page.nextCursor,
          cursor,
          trail,
        ),
      };
    }
    case "msg_open": {
      const id = payloadStr(payload, "id");
      const inboxId = payloadStr(payload, "inbox");
      if (!id || !inboxId) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, inboxId);
      const message = await findMessageById(ctx.env, id);
      if (!message || message.inbox_id !== inbox.id) throw Errors.notFound();
      const attachments = await listAttachmentsForMessage(ctx.env, message.id);
      const neighbors = await findNeighbors(ctx.env, inbox.id, message);
      return {
        screen: await Screens.buildMessageDetailScreen(
          ctx.env,
          lang,
          userId,
          inbox,
          message,
          attachments,
          neighbors,
        ),
      };
    }
    case "inbox_extend": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, id);
      const limits = await getEffectiveLimits(ctx.env, ctx.settings, userId);
      const options = lifetimeOptions(ctx.settings, limits.maxLifetimeSeconds);
      const rows: Screen["buttons"] = [];
      for (const seconds of options) {
        const data = await registerCallback(ctx.env, userId, "inbox_extend_set", {
          id: inbox.id,
          lifetime: seconds,
        });
        rows.push([{ kind: "callback", label: tf(lang, "lifetimeHours", seconds / 3600), data }]);
      }
      rows.push([
        {
          kind: "callback",
          label: t(lang, "btnBack"),
          data: await registerCallback(ctx.env, userId, "inbox_open", { id: inbox.id }),
        },
      ]);
      return {
        screen: {
          title: t(lang, "extendTitle"),
          sections: [],
          buttons: rows,
          isRtl: lang === "fa",
        },
      };
    }
    case "inbox_extend_set": {
      const id = payloadStr(payload, "id");
      const lifetime = payloadNum(payload, "lifetime");
      if (!id || lifetime === null) throw Errors.invalidRequest();
      await extendInbox(ctx.env, ctx.settings, userId, id, lifetime);
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, id);
      const count = await countMessagesForInbox(ctx.env, inbox.id);
      return {
        screen: await Screens.buildInboxDetailScreen(ctx.env, lang, userId, inbox, count),
        answer: t(lang, "extendedOk"),
      };
    }
    case "inbox_delete": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, id);
      return {
        screen: await Screens.buildConfirmScreen(
          ctx.env,
          lang,
          userId,
          t(lang, "btnDeleteInbox"),
          `${t(lang, "confirmDeleteInbox")} (${inbox.address})`,
          "inbox_delete_confirm",
          { id: inbox.id },
          "inbox_open",
          { id: inbox.id },
        ),
      };
    }
    case "inbox_delete_confirm": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      await deleteOwnedInbox(ctx.env, userId, id);
      return { screen: await inboxListScreen(ctx, actor, 0), answer: t(lang, "inboxDeleted") };
    }
    case "inbox_toggle": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      const inbox = await findInboxById(ctx.env, id);
      if (!inbox || inbox.user_id !== userId) throw Errors.notFound();
      const updated = await setOwnedInboxEnabled(ctx.env, userId, id, inbox.status !== "active");
      const count = await countMessagesForInbox(ctx.env, updated.id);
      return {
        screen: await Screens.buildInboxDetailScreen(ctx.env, lang, userId, updated, count),
        answer: updated.status === "active" ? t(lang, "inboxEnabled") : t(lang, "inboxDisabled"),
      };
    }
    case "search": {
      await setFlow(ctx, userId, "search", "ask_query", {});
      const screen = await Screens.buildAskScreen(
        ctx.env,
        lang,
        userId,
        t(lang, "searchTitle"),
        t(lang, "askSearchQuery"),
      );
      return { screen };
    }
    case "attach_resend": {
      const id = payloadStr(payload, "id");
      const inboxId = payloadStr(payload, "inbox");
      const messageId = payloadStr(payload, "message");
      if (!id || !inboxId || !messageId) throw Errors.notFound();
      const inbox = await getOwnedInboxOrThrow(ctx.env, userId, inboxId);
      const attachment = await findAttachmentById(ctx.env, id);
      const message = await findMessageById(ctx.env, messageId);
      if (
        !attachment ||
        !message ||
        message.inbox_id !== inbox.id ||
        attachment.message_id !== message.id
      ) {
        throw Errors.notFound();
      }
      if (!attachment.telegram_file_id && !attachment.data) throw Errors.notFound();
      if (attachment.status === "failed") await resetAttachmentForRetry(ctx.env, attachment.id);
      const now = new Date().toISOString();
      await enqueueOutbox(ctx.env, {
        id: crypto.randomUUID(),
        kind: "attachment",
        inbox_id: inbox.id,
        message_id: message.id,
        attachment_id: attachment.id,
        chat_id: userId,
        payload: JSON.stringify({ attachmentId: attachment.id, messageId: message.id }),
        next_attempt_at: now,
        created_at: now,
      });
      const attachments = await listAttachmentsForMessage(ctx.env, message.id);
      const neighbors = await findNeighbors(ctx.env, inbox.id, message);
      return {
        screen: await Screens.buildMessageDetailScreen(
          ctx.env,
          lang,
          userId,
          inbox,
          message,
          attachments,
          neighbors,
        ),
        answer: t(lang, "deliveryRetried"),
      };
    }
    default:
      break;
  }

  if (isAdminCallbackKind(kind)) {
    return dispatchAdminCallback(ctx, actor, kind, payload);
  }
  throw Errors.notFound("Unknown callback");
}

async function dispatchAdminCallback(
  ctx: Ctx,
  actor: Actor,
  kind: string,
  payload: Record<string, unknown>,
): Promise<CallbackOutcome> {
  const { lang } = actor;
  const adminId = actor.user.telegram_id;
  const targetId = payloadNum(payload, "id");

  switch (kind) {
    case "admin":
      return { screen: await Screens.buildAdminHomeScreen(ctx.env, lang, adminId) };
    case "admin_users": {
      const page = payloadNum(payload, "page") ?? 0;
      return { screen: await adminUsersScreen(ctx, actor, Math.max(0, page)) };
    }
    case "admin_user": {
      if (targetId === null) throw Errors.notFound();
      return { screen: await adminUserDetailScreen(ctx, actor, targetId) };
    }
    case "admin_user_add": {
      await setFlow(ctx, adminId, "admin_add_user", "ask_id", {});
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "btnAddUser"),
          t(lang, "askAddUserId"),
        ),
      };
    }
    case "admin_user_search": {
      await setFlow(ctx, adminId, "admin_user_search", "ask_id", {});
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "adminUsersTitle"),
          t(lang, "adminSearchUserHint"),
        ),
      };
    }
    case "admin_user_approve":
    case "admin_user_disable": {
      if (targetId === null || targetId === adminId) throw Errors.forbidden();
      await assertRateLimit(ctx.env, adminId, "admin_mutation");
      const status = kind === "admin_user_approve" ? "approved" : "disabled";
      await setUserStatus(ctx.env, targetId, status);
      await auditLog(
        ctx.env,
        adminId,
        kind === "admin_user_approve" ? "user.approve" : "user.disable",
        String(targetId),
        null,
      );
      return {
        screen: await adminUserDetailScreen(ctx, actor, targetId),
        answer: kind === "admin_user_approve" ? t(lang, "userApproved") : t(lang, "userDisabled"),
      };
    }
    case "admin_user_remove": {
      if (targetId === null || targetId === adminId) throw Errors.forbidden();
      return {
        screen: await Screens.buildConfirmScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "btnRemoveUser"),
          t(lang, "confirmRemoveUser"),
          "admin_user_remove_confirm",
          { id: targetId },
          "admin_user",
          { id: targetId },
        ),
      };
    }
    case "admin_user_remove_confirm": {
      if (targetId === null || targetId === adminId) throw Errors.forbidden();
      await assertRateLimit(ctx.env, adminId, "admin_mutation");
      const inboxes = await listOwnedInboxes(ctx.env, targetId, { limit: 200, offset: 0 });
      for (const inbox of inboxes) await purgeInbox(ctx.env, inbox.id);
      await deleteUser(ctx.env, targetId);
      await auditLog(ctx.env, adminId, "user.remove", String(targetId), null);
      return { screen: await adminUsersScreen(ctx, actor, 0), answer: t(lang, "userRemoved") };
    }
    case "admin_user_limits": {
      if (targetId === null) throw Errors.notFound();
      return { screen: await Screens.buildAdminLimitsScreen(ctx.env, lang, adminId, targetId) };
    }
    case "admin_limit_set": {
      if (targetId === null) throw Errors.notFound();
      const field = payloadStr(payload, "field");
      if (field !== "max_active_inboxes" && field !== "max_lifetime_seconds")
        throw Errors.invalidRequest();
      await setFlow(ctx, adminId, "admin_set_limit", "ask_value", { id: targetId, field });
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "limitsTitle"),
          t(lang, "askLimitValue"),
        ),
      };
    }
    case "admin_domains":
      return { screen: await adminDomainsScreen(ctx, actor) };
    case "admin_domain_add": {
      await setFlow(ctx, adminId, "admin_add_domain", "ask_domain", {});
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "domainsTitle"),
          t(lang, "askDomainName"),
        ),
      };
    }
    case "admin_domain_toggle": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      await assertRateLimit(ctx.env, adminId, "admin_mutation");
      const domain = await findDomainById(ctx.env, id);
      if (!domain) throw Errors.notFound();
      const next = domain.is_active !== 1;
      if (!next) {
        const active = (await listDomains(ctx.env)).filter((d) => d.is_active === 1);
        if (active.length <= 1 && active[0]?.id === id) {
          return {
            screen: await adminDomainsScreen(ctx, actor),
            answer: t(lang, "errorGeneric"),
            alert: true,
          };
        }
      }
      await setDomainActive(ctx.env, id, next);
      await auditLog(ctx.env, adminId, "domain.toggle", domain.name, next ? "active" : "disabled");
      return { screen: await adminDomainsScreen(ctx, actor), answer: t(lang, "domainToggled") };
    }
    case "admin_settings":
      return {
        screen: await Screens.buildAdminSettingsScreen(ctx.env, lang, adminId, ctx.settings),
      };
    case "admin_setting_edit": {
      const key = payloadStr(payload, "key");
      const def = Screens.ADMIN_SETTING_DEFS.find((d) => d.key === key);
      if (!def) throw Errors.invalidRequest();
      await setFlow(ctx, adminId, "admin_setting_edit", "ask_value", { key: def.key });
      return {
        screen: await Screens.buildAskScreen(
          ctx.env,
          lang,
          adminId,
          t(lang, "globalSettingsTitle"),
          `${def.label}: ${t(lang, "askLimitValue")}`,
        ),
      };
    }
    case "admin_outbox": {
      const status = payloadStr(payload, "status") === "failed" ? "failed" : "pending";
      const page = payloadNum(payload, "page") ?? 0;
      const rows = await listOutbox(ctx.env, status, PAGE_SIZE + 1, Math.max(0, page) * PAGE_SIZE);
      const hasMore = rows.length > PAGE_SIZE;
      return {
        screen: await Screens.buildAdminOutboxScreen(
          ctx.env,
          lang,
          adminId,
          rows.slice(0, PAGE_SIZE),
          status,
          Math.max(0, page),
          hasMore,
        ),
      };
    }
    case "admin_outbox_retry": {
      const id = payloadStr(payload, "id");
      if (!id) throw Errors.notFound();
      await assertRateLimit(ctx.env, adminId, "admin_mutation");
      await resetOutboxRow(ctx.env, id, new Date().toISOString());
      return {
        screen: await adminOutboxScreen(ctx, actor, "pending", 0),
        answer: t(lang, "deliveryRetried"),
      };
    }
    case "admin_stats":
      return { screen: await adminStatsScreen(ctx, actor) };
    default:
      throw Errors.notFound("Unknown admin callback");
  }
}

async function adminOutboxScreen(
  ctx: Ctx,
  actor: Actor,
  status: "pending" | "failed",
  page: number,
): Promise<Screen> {
  const rows = await listOutbox(ctx.env, status, PAGE_SIZE + 1, page * PAGE_SIZE);
  const hasMore = rows.length > PAGE_SIZE;
  return Screens.buildAdminOutboxScreen(
    ctx.env,
    actor.lang,
    actor.user.telegram_id,
    rows.slice(0, PAGE_SIZE),
    status,
    page,
    hasMore,
  );
}
