import type { Language } from "../types/env";

export type { Language } from "../types/env";

export type DictKey =
  | "appName"
  | "welcomePending"
  | "welcomeDisabled"
  | "welcomeApproved"
  | "chooseLanguage"
  | "languageSet"
  | "notAuthorized"
  | "accessPendingBody"
  | "accessDisabledBody"
  | "homeTitle"
  | "homeIntro"
  | "btnNewInbox"
  | "btnMyInboxes"
  | "btnSearch"
  | "btnSettings"
  | "btnHelp"
  | "btnAdmin"
  | "btnBack"
  | "btnBackHome"
  | "btnRefresh"
  | "btnCancel"
  | "btnConfirm"
  | "btnDelete"
  | "btnDisable"
  | "btnEnable"
  | "btnCopy"
  | "btnPrev"
  | "btnNext"
  | "btnOpen"
  | "btnLanguage"
  | "btnResend"
  | "btnCloseDashboard"
  | "dashboardClosed"
  | "dashboardCloseFailed"
  | "newTitle"
  | "newChooseType"
  | "btnRandom"
  | "btnCustom"
  | "askCustomName"
  | "askInboxDisplayName"
  | "inboxNameTooLong"
  | "inboxNameLabel"
  | "btnSkipName"
  | "customNameHint"
  | "invalidName"
  | "nameTaken"
  | "nameTakenSuggest"
  | "chooseDomain"
  | "chooseLifetime"
  | "lifetimeHours"
  | "creating"
  | "createdTitle"
  | "createdBody"
  | "limitReached"
  | "inboxListTitle"
  | "inboxListEmpty"
  | "btnSearchInboxes"
  | "askInboxSearchQuery"
  | "inboxSearchEmpty"
  | "inboxSearchResults"
  | "inboxDetailTitle"
  | "messagesTitle"
  | "messagesEmpty"
  | "noSubject"
  | "unknownSender"
  | "expiresIn"
  | "expired"
  | "disabledInbox"
  | "activeInbox"
  | "messageCount"
  | "btnExtend"
  | "btnViewMessages"
  | "btnDeleteInbox"
  | "btnDisableInbox"
  | "confirmDeleteInbox"
  | "inboxDeleted"
  | "inboxDisabled"
  | "inboxEnabled"
  | "extendTitle"
  | "extendedOk"
  | "lifetimeTooLong"
  | "lifetimeTooShort"
  | "messageTitle"
  | "fromLabel"
  | "toLabel"
  | "subjectLabel"
  | "dateLabel"
  | "otpLabel"
  | "bodyLabel"
  | "attachmentsLabel"
  | "attachmentSkipped"
  | "attachmentSuspicious"
  | "attachmentPending"
  | "attachmentDelivered"
  | "attachmentFailed"
  | "bodyTruncated"
  | "noBody"
  | "newMailTitle"
  | "searchTitle"
  | "askSearchQuery"
  | "searchResults"
  | "searchEmpty"
  | "searchTooShort"
  | "settingsTitle"
  | "settingsLanguage"
  | "settingsLimits"
  | "helpTitle"
  | "helpBody"
  | "errorGeneric"
  | "errorStale"
  | "errorNotFound"
  | "errorRateLimited"
  | "errorForbidden"
  | "callbackExpired"
  | "done"
  | "loading"
  | "adminTitle"
  | "adminIntro"
  | "btnAdminUsers"
  | "btnAdminDomains"
  | "btnAdminSettings"
  | "btnAdminOutbox"
  | "btnAdminStats"
  | "adminUsersTitle"
  | "adminUsersEmpty"
  | "adminSearchUserHint"
  | "btnAddUser"
  | "askAddUserId"
  | "invalidUserId"
  | "userAdded"
  | "userAlreadyExists"
  | "userDetailTitle"
  | "userStatus"
  | "statusPending"
  | "statusApproved"
  | "statusDisabled"
  | "btnApproveUser"
  | "btnDisableUser"
  | "btnRemoveUser"
  | "btnSetLimits"
  | "confirmRemoveUser"
  | "userRemoved"
  | "userDisabled"
  | "userApproved"
  | "userNotFound"
  | "limitsTitle"
  | "askLimitValue"
  | "limitSaved"
  | "invalidNumber"
  | "domainsTitle"
  | "domainActive"
  | "domainDisabled"
  | "btnAddDomain"
  | "askDomainName"
  | "invalidDomain"
  | "domainAdded"
  | "domainExists"
  | "domainToggled"
  | "globalSettingsTitle"
  | "settingName"
  | "outboxTitle"
  | "outboxEmpty"
  | "outboxPending"
  | "outboxFailed"
  | "btnRetryDelivery"
  | "deliveryRetried"
  | "statsTitle"
  | "statUsers"
  | "statInboxes"
  | "statMessages"
  | "statPendingAttachments"
  | "statOutboxPending"
  | "statOutboxFailed"
  | "healthOk"
  | "copyAddress"
  | "copyOtp"
  | "addressLabel"
  | "createdLabel";

type Dict = Record<DictKey, { fa: string; en: string }>;

const D: Dict = {
  appName: { fa: "ایمیل موقت", en: "Temp Mail" },
  welcomePending: { fa: "در انتظار تأیید", en: "Awaiting approval" },
  welcomeDisabled: { fa: "دسترسی غیرفعال است", en: "Access disabled" },
  welcomeApproved: { fa: "خوش برگشتید", en: "Welcome back" },
  chooseLanguage: { fa: "زبان را انتخاب کنید:", en: "Choose your language:" },
  languageSet: { fa: "زبان روی فارسی تنظیم شد.", en: "Language set to English." },
  notAuthorized: {
    fa: "شما به این سرویس دسترسی ندارید.",
    en: "You do not have access to this service.",
  },
  accessPendingBody: {
    fa: "حساب شما هنوز توسط مدیر تأیید نشده است. شناسه عددی تلگرام شما در پیام بعدی آمده است؛ آن را برای مدیر ارسال کنید.",
    en: "Your account has not been approved by the administrator yet. Your numeric Telegram ID is shown below; send it to the administrator.",
  },
  accessDisabledBody: {
    fa: "حساب شما غیرفعال شده است. برای بررسی با مدیر تماس بگیرید.",
    en: "Your account has been disabled. Contact the administrator for review.",
  },
  homeTitle: { fa: "داشبورد", en: "Dashboard" },
  homeIntro: {
    fa: "از اینجا می‌توانید ایمیل موقت بسازید، پیام‌ها را بخوانید و تنظیمات را تغییر دهید.",
    en: "From here you can create temporary inboxes, read messages, and change settings.",
  },
  btnNewInbox: { fa: "📬 ایمیل جدید", en: "📬 New inbox" },
  btnMyInboxes: { fa: "📥 ایمیل‌های من", en: "📥 My inboxes" },
  btnSearch: { fa: "🔍 جستجو", en: "🔍 Search" },
  btnSettings: { fa: "⚙️ تنظیمات", en: "⚙️ Settings" },
  btnHelp: { fa: "❓ راهنما", en: "❓ Help" },
  btnAdmin: { fa: "🛡 پنل مدیریت", en: "🛡 Admin panel" },
  btnBack: { fa: "↩ بازگشت", en: "↩ Back" },
  btnBackHome: { fa: "🏠 داشبورد", en: "🏠 Dashboard" },
  btnRefresh: { fa: "🔄 به‌روزرسانی", en: "🔄 Refresh" },
  btnCancel: { fa: "✖ لغو", en: "✖ Cancel" },
  btnConfirm: { fa: "✔ تأیید", en: "✔ Confirm" },
  btnDelete: { fa: "🗑 حذف", en: "🗑 Delete" },
  btnDisable: { fa: "⏸ غیرفعال", en: "⏸ Disable" },
  btnEnable: { fa: "▶ فعال", en: "▶ Enable" },
  btnCopy: { fa: "📋 کپی", en: "📋 Copy" },
  btnPrev: { fa: "◀ قبلی", en: "◀ Prev" },
  btnNext: { fa: "بعدی ▶", en: "Next ▶" },
  btnOpen: { fa: "باز کردن", en: "Open" },
  btnLanguage: { fa: "🌐 زبان", en: "🌐 Language" },
  btnResend: { fa: "↻ ارسال دوباره", en: "↻ Resend" },
  btnCloseDashboard: { fa: "✖ بستن داشبورد", en: "✖ Close dashboard" },
  dashboardClosed: { fa: "داشبورد بسته شد.", en: "Dashboard closed." },
  dashboardCloseFailed: {
    fa: "بستن داشبورد ممکن نشد. دوباره تلاش کنید.",
    en: "The dashboard could not be closed. Try again.",
  },
  newTitle: { fa: "ایمیل جدید", en: "New inbox" },
  newChooseType: { fa: "نوع آدرس را انتخاب کنید:", en: "Choose the address type:" },
  btnRandom: { fa: "🎲 تصادفی", en: "🎲 Random" },
  btnCustom: { fa: "✏️ دلخواه", en: "✏️ Custom" },
  askCustomName: {
    fa: "بخش دلخواه قبل از @ را بفرستید (فقط حروف، عدد، _ و -):",
    en: "Send the custom part before @ (letters, digits, _ and - only):",
  },
  askInboxDisplayName: {
    fa: "یک نام نمایشی برای اینباکس بفرستید. این نام فقط برای شناسایی داخل ربات است و روی آدرس ایمیل اثری ندارد.",
    en: "Send a display name for this inbox. It is only used inside the bot and does not change the email address.",
  },
  inboxNameTooLong: {
    fa: "نام نمایشی حداکثر ۴۸ نویسه است.",
    en: "The display name can contain up to 48 characters.",
  },
  inboxNameLabel: { fa: "نام اینباکس", en: "Inbox name" },
  btnSkipName: { fa: "بدون نام", en: "Skip name" },
  customNameHint: {
    fa: "حداقل ۳ حرف. نام باید در همه دامنه‌ها یکتا باشد.",
    en: "At least 3 characters. The name must be unique across all domains.",
  },
  invalidName: {
    fa: "نام معتبر نیست. لطفاً دوباره بفرستید.",
    en: "That name is not valid. Please send another one.",
  },
  nameTaken: { fa: "این نام قبلاً گرفته شده است.", en: "That name is already taken." },
  nameTakenSuggest: { fa: "پیشنهادها:", en: "Suggestions:" },
  chooseDomain: { fa: "دامنه را انتخاب کنید:", en: "Choose a domain:" },
  chooseLifetime: { fa: "مدت اعتبار را انتخاب کنید:", en: "Choose the lifetime:" },
  lifetimeHours: { fa: "{n} ساعت", en: "{n} hours" },
  creating: { fa: "در حال ساخت…", en: "Creating…" },
  createdTitle: { fa: "ایمیل ساخته شد", en: "Inbox created" },
  createdBody: {
    fa: "آدرس شما آماده است. می‌توانید آن را کپی کنید.",
    en: "Your address is ready. You can copy it.",
  },
  limitReached: {
    fa: "به سقف ایمیل‌های فعال خود رسیده‌اید.",
    en: "You have reached your active inbox limit.",
  },
  inboxListTitle: { fa: "ایمیل‌های من", en: "My inboxes" },
  inboxListEmpty: { fa: "هنوز ایمیلی نساخته‌اید.", en: "You have not created any inbox yet." },
  btnSearchInboxes: { fa: "🔎 جست‌وجوی اینباکس‌ها", en: "🔎 Search inboxes" },
  askInboxSearchQuery: {
    fa: "نام یا آدرس اینباکس را برای جست‌وجو بفرستید:",
    en: "Send an inbox name or address to search:",
  },
  inboxSearchEmpty: { fa: "اینباکسی با این مشخصات پیدا نشد.", en: "No matching inboxes found." },
  inboxSearchResults: { fa: "نتایج جست‌وجو", en: "Search results" },
  inboxDetailTitle: { fa: "جزئیات ایمیل", en: "Inbox details" },
  messagesTitle: { fa: "پیام‌ها", en: "Messages" },
  messagesEmpty: { fa: "هنوز پیامی نرسیده است.", en: "No messages yet." },
  noSubject: { fa: "(بدون موضوع)", en: "(No subject)" },
  unknownSender: { fa: "(فرستنده نامشخص)", en: "(Unknown sender)" },
  expiresIn: { fa: "زمان باقی‌مانده", en: "Expires in" },
  expired: { fa: "منقضی شده", en: "Expired" },
  disabledInbox: { fa: "غیرفعال", en: "Disabled" },
  activeInbox: { fa: "فعال", en: "Active" },
  messageCount: { fa: "پیام‌ها", en: "Messages" },
  btnExtend: { fa: "⏱ تمدید", en: "⏱ Extend" },
  btnViewMessages: { fa: "📨 مشاهده پیام‌ها", en: "📨 View messages" },
  btnDeleteInbox: { fa: "🗑 حذف ایمیل", en: "🗑 Delete inbox" },
  btnDisableInbox: { fa: "⏸ غیرفعال کردن", en: "⏸ Disable inbox" },
  confirmDeleteInbox: {
    fa: "این ایمیل و همه پیام‌های آن برای همیشه حذف می‌شود. مطمئن هستید؟",
    en: "This inbox and all its messages will be permanently deleted. Are you sure?",
  },
  inboxDeleted: { fa: "ایمیل حذف شد.", en: "Inbox deleted." },
  inboxDisabled: {
    fa: "ایمیل غیرفعال شد. ایمیل جدیدی دریافت نمی‌کند.",
    en: "Inbox disabled. It will no longer receive mail.",
  },
  inboxEnabled: { fa: "ایمیل دوباره فعال شد.", en: "Inbox enabled again." },
  extendTitle: { fa: "تمدید اعتبار", en: "Extend lifetime" },
  extendedOk: { fa: "اعتبار ایمیل تمدید شد.", en: "Inbox lifetime extended." },
  lifetimeTooLong: {
    fa: "مدت انتخاب‌شده از سقف مجاز بیشتر است.",
    en: "The chosen lifetime exceeds the allowed maximum.",
  },
  lifetimeTooShort: {
    fa: "مدت انتخاب‌شده از حداقل مجاز کمتر است.",
    en: "The chosen lifetime is below the allowed minimum.",
  },
  messageTitle: { fa: "پیام", en: "Message" },
  fromLabel: { fa: "از", en: "From" },
  toLabel: { fa: "به", en: "To" },
  subjectLabel: { fa: "موضوع", en: "Subject" },
  dateLabel: { fa: "تاریخ", en: "Date" },
  otpLabel: { fa: "کد یکبارمصرف", en: "One-time code" },
  bodyLabel: { fa: "متن پیام", en: "Body" },
  attachmentsLabel: { fa: "پیوست‌ها", en: "Attachments" },
  attachmentSkipped: { fa: "رد شد (حجم بیش از حد مجاز)", en: "Skipped (over the size limit)" },
  attachmentSuspicious: {
    fa: "⚠ فایل مشکوک: پیش از باز کردن بررسی کنید.",
    en: "⚠ Suspicious file: check before opening.",
  },
  attachmentPending: { fa: "در صف ارسال", en: "Queued for delivery" },
  attachmentDelivered: { fa: "ارسال شد", en: "Delivered" },
  attachmentFailed: { fa: "ارسال ناموفق بود", en: "Delivery failed" },
  bodyTruncated: { fa: "متن پیام برای نمایش کوتاه شد.", en: "The body was shortened for display." },
  noBody: { fa: "این پیام متنی ندارد.", en: "This message has no text body." },
  newMailTitle: { fa: "📩 پیام جدید", en: "📩 New message" },
  searchTitle: { fa: "جستجو در پیام‌ها", en: "Search messages" },
  askSearchQuery: { fa: "عبارت جستجو را بفرستید:", en: "Send the search phrase:" },
  searchResults: { fa: "نتایج جستجو", en: "Search results" },
  searchEmpty: { fa: "چیزی پیدا نشد.", en: "Nothing found." },
  searchTooShort: {
    fa: "عبارت جستجو باید حداقل ۲ حرف باشد.",
    en: "The search phrase must be at least 2 characters.",
  },
  settingsTitle: { fa: "تنظیمات", en: "Settings" },
  settingsLanguage: { fa: "زبان", en: "Language" },
  settingsLimits: { fa: "سقف‌های شما", en: "Your limits" },
  helpTitle: { fa: "راهنما", en: "Help" },
  helpBody: {
    fa: "با دکمه «ایمیل جدید» یک آدرس موقت بسازید و آن را هرجا لازم دارید بدهید. پیام‌های رسیده به‌صورت خودکار برایتان ارسال می‌شود. آدرس‌ها پس از پایان اعتبار حذف می‌شوند.",
    en: "Use “New inbox” to create a temporary address and share it wherever needed. Incoming messages are delivered to you automatically. Addresses are removed when they expire.",
  },
  errorGeneric: {
    fa: "خطایی رخ داد. لطفاً دوباره تلاش کنید.",
    en: "Something went wrong. Please try again.",
  },
  errorStale: {
    fa: "این دکمه قدیمی شده است. داشبورد را دوباره باز کنید.",
    en: "This button is stale. Please reopen the dashboard.",
  },
  errorNotFound: {
    fa: "مورد درخواستی پیدا نشد یا منقضی شده است.",
    en: "The requested item was not found or has expired.",
  },
  errorRateLimited: {
    fa: "درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.",
    en: "Too many requests. Please wait a moment.",
  },
  errorForbidden: { fa: "شما اجازه این کار را ندارید.", en: "You are not allowed to do that." },
  callbackExpired: { fa: "این دکمه منقضی شده است.", en: "This button has expired." },
  done: { fa: "انجام شد.", en: "Done." },
  loading: { fa: "…در حال بارگذاری", en: "Loading…" },
  adminTitle: { fa: "پنل مدیریت", en: "Admin panel" },
  adminIntro: {
    fa: "مدیریت کاربران، دامنه‌ها، سقف‌ها و وضعیت سرویس.",
    en: "Manage users, domains, limits, and service status.",
  },
  btnAdminUsers: { fa: "👥 کاربران", en: "👥 Users" },
  btnAdminDomains: { fa: "🌐 دامنه‌ها", en: "🌐 Domains" },
  btnAdminSettings: { fa: "⚙️ تنظیمات سراسری", en: "⚙️ Global settings" },
  btnAdminOutbox: { fa: "📤 صف ارسال", en: "📤 Delivery queue" },
  btnAdminStats: { fa: "📊 آمار و وضعیت", en: "📊 Statistics & status" },
  adminUsersTitle: { fa: "کاربران", en: "Users" },
  adminUsersEmpty: { fa: "کاربری وجود ندارد.", en: "No users yet." },
  adminSearchUserHint: {
    fa: "شناسه عددی تلگرام کاربر را بفرستید:",
    en: "Send the user's numeric Telegram ID:",
  },
  btnAddUser: { fa: "➕ افزودن کاربر", en: "➕ Add user" },
  askAddUserId: {
    fa: "شناسه عددی تلگرام کاربر جدید را بفرستید:",
    en: "Send the new user's numeric Telegram ID:",
  },
  invalidUserId: {
    fa: "شناسه معتبر نیست؛ فقط عدد بفرستید.",
    en: "That ID is not valid; send digits only.",
  },
  userAdded: { fa: "کاربر تأیید و اضافه شد.", en: "User approved and added." },
  userAlreadyExists: { fa: "این کاربر قبلاً ثبت شده است.", en: "This user is already registered." },
  userDetailTitle: { fa: "جزئیات کاربر", en: "User details" },
  userStatus: { fa: "وضعیت", en: "Status" },
  statusPending: { fa: "در انتظار تأیید", en: "Pending" },
  statusApproved: { fa: "تأیید شده", en: "Approved" },
  statusDisabled: { fa: "غیرفعال", en: "Disabled" },
  btnApproveUser: { fa: "✔ تأیید کاربر", en: "✔ Approve user" },
  btnDisableUser: { fa: "⏸ غیرفعال کردن", en: "⏸ Disable user" },
  btnRemoveUser: { fa: "🗑 حذف کاربر", en: "🗑 Remove user" },
  btnSetLimits: { fa: "🎛 سقف‌های کاربر", en: "🎛 User limits" },
  confirmRemoveUser: {
    fa: "کاربر و همه ایمیل‌ها و پیام‌های او حذف می‌شود. مطمئن هستید؟",
    en: "The user and all of their inboxes and messages will be deleted. Are you sure?",
  },
  userRemoved: { fa: "کاربر حذف شد.", en: "User removed." },
  userDisabled: { fa: "کاربر غیرفعال شد.", en: "User disabled." },
  userApproved: { fa: "کاربر تأیید شد.", en: "User approved." },
  userNotFound: { fa: "کاربر پیدا نشد.", en: "User not found." },
  limitsTitle: { fa: "سقف‌های کاربر", en: "User limits" },
  askLimitValue: {
    fa: "مقدار جدید را بفرستید (عدد). برای حذف سقف اختصاصی، ۰ بفرستید.",
    en: "Send the new value (a number). Send 0 to remove the per-user override.",
  },
  limitSaved: { fa: "سقف ذخیره شد.", en: "Limit saved." },
  invalidNumber: { fa: "عدد معتبر نیست.", en: "That is not a valid number." },
  domainsTitle: { fa: "دامنه‌ها", en: "Domains" },
  domainActive: { fa: "فعال", en: "Active" },
  domainDisabled: { fa: "غیرفعال", en: "Disabled" },
  btnAddDomain: { fa: "➕ افزودن دامنه", en: "➕ Add domain" },
  askDomainName: {
    fa: "نام دامنه را بفرستید (مثل example.com):",
    en: "Send the domain name (e.g. example.com):",
  },
  invalidDomain: { fa: "نام دامنه معتبر نیست.", en: "That domain name is not valid." },
  domainAdded: { fa: "دامنه اضافه شد.", en: "Domain added." },
  domainExists: { fa: "این دامنه قبلاً ثبت شده است.", en: "This domain is already registered." },
  domainToggled: { fa: "وضعیت دامنه تغییر کرد.", en: "Domain status changed." },
  globalSettingsTitle: { fa: "تنظیمات سراسری", en: "Global settings" },
  settingName: { fa: "تنظیم", en: "Setting" },
  outboxTitle: { fa: "صف ارسال", en: "Delivery queue" },
  outboxEmpty: { fa: "موردی در صف نیست.", en: "The queue is empty." },
  outboxPending: { fa: "در انتظار", en: "Pending" },
  outboxFailed: { fa: "ناموفق", en: "Failed" },
  btnRetryDelivery: { fa: "↻ تلاش دوباره", en: "↻ Retry" },
  deliveryRetried: { fa: "ارسال دوباره در صف قرار گرفت.", en: "Delivery was queued again." },
  statsTitle: { fa: "آمار و وضعیت سرویس", en: "Service statistics & status" },
  statUsers: { fa: "کاربران", en: "Users" },
  statInboxes: { fa: "ایمیل‌های فعال", en: "Active inboxes" },
  statMessages: { fa: "پیام‌ها", en: "Messages" },
  statPendingAttachments: { fa: "پیوست‌های در انتظار", en: "Pending attachments" },
  statOutboxPending: { fa: "صف در انتظار", en: "Outbox pending" },
  statOutboxFailed: { fa: "صف ناموفق", en: "Outbox failed" },
  healthOk: { fa: "سرویس سالم است.", en: "Service is healthy." },
  copyAddress: { fa: "کپی آدرس", en: "Copy address" },
  copyOtp: { fa: "کپی کد", en: "Copy code" },
  addressLabel: { fa: "آدرس", en: "Address" },
  createdLabel: { fa: "ساخته شده", en: "Created" },
};

export function t(lang: Language, key: DictKey): string {
  return D[key][lang];
}

/** Fill a `{n}` placeholder (used for counts inside translated strings). */
export function tf(lang: Language, key: DictKey, n: number | string): string {
  return t(lang, key).replace("{n}", String(n));
}

export function isRtl(lang: Language): boolean {
  return lang === "fa";
}

/** Locale-aware date/time in the service's display timezone (Asia/Tehran). */
export function formatDateTime(iso: string | null, lang: Language): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(lang === "fa" ? "fa-IR" : "en-US", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

/** Human duration, e.g. fa: «۲ ساعت و ۵ دقیقه», en: "2h 5m". */
export function formatDuration(ms: number, lang: Language): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const num = (n: number): string => (lang === "fa" ? n.toLocaleString("fa-IR") : String(n));
  if (lang === "fa") {
    const parts: string[] = [];
    if (days > 0) parts.push(`${num(days)} روز`);
    if (hours > 0) parts.push(`${num(hours)} ساعت`);
    if (minutes > 0 && days === 0) parts.push(`${num(minutes)} دقیقه`);
    if (parts.length === 0) parts.push(`${num(seconds)} ثانیه`);
    return parts.join(" و ");
  }
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 && days === 0) parts.push(`${minutes}m`);
  if (parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

/** Byte size, e.g. "512 KiB". */
export function formatBytes(bytes: number, lang: Language): string {
  const units = lang === "fa" ? ["بایت", "KiB", "MiB"] : ["B", "KiB", "MiB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  const rounded = v >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
  const n = lang === "fa" ? rounded.toLocaleString("fa-IR") : String(rounded);
  return `${n} ${units[i]}`;
}
