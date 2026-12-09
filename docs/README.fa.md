# TempMail-CFW | راهنمای فارسی

**سرویس ایمیل موقت تلگرام‌محور با Cloudflare Workers**

TempMail-CFW به کاربران تأییدشده اجازه می‌دهد آدرس ایمیل موقت بسازند و پیام‌ها را مستقیماً در ربات تلگرام دریافت و مدیریت کنند. مدیر سرویس نیز داشبورد جداگانه‌ای در همان ربات دارد.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/MHDLabs/TempMail-CFW)

> دکمهٔ بالا مخزن عمومی را به حساب GitHub شما کپی می‌کند و از Cloudflare Workers Builds برای ساخت و استقرار استفاده می‌کند. این روش با نصب فایل آمادهٔ `worker.js` از بخش Releases فرق دارد. پس از استقرار، ساخت ربات تلگرام، تنظیم Secretها و Email Routing همچنان بر عهدهٔ شماست.

## ✨ امکانات

- ساخت آدرس تصادفی یا سفارشی و انتخاب دامنه‌های فعال.
- دسترسی خصوصی فقط برای کاربران تأییدشده و یک مدیر ثابت.
- داشبورد فارسی و انگلیسی با پشتیبانی از RTL.
- اعلان ایمیل جدید، جست‌وجو، نمایش OTP و مدیریت پیام‌ها.
- ارسال پیوست‌های کوچک از طریق تلگرام با نگهداری موقت در D1.
- صف تحویل پایدار، تلاش مجدد محدود، حذف تکراری‌ها و پاک‌سازی زمان‌بندی‌شده.
- استفاده از Cloudflare D1 به‌عنوان تنها پایگاه دادهٔ برنامه.

## معماری

- **Cloudflare Workers:** اجرای برنامه و دریافت Webhook تلگرام.
- **Cloudflare Email Routing:** دریافت ایمیل‌های ورودی.
- **Cloudflare D1:** کاربران، اینباکس‌ها، پیام‌ها، تنظیمات، صف تحویل و بایت‌های موقت پیوست.
- **Telegram Bot API:** تنها رابط کاربری محصول.

در معماری فعلی نسخهٔ ۰٫۲٫۰ پنل وب مستقل، Mini App، API عمومی محصول، SMTP خروجی، R2، KV، Durable Objects یا صف خارجی وجود ندارد. یک پنل وب مستقل خارج از تلگرام برای مرحلهٔ بعد از انتشار برنامه‌ریزی شده و جزو این نسخه نیست.

## روش‌های استقرار

### ۱. استقرار مستقیم از Cloudflare

از دکمهٔ Deploy بالای صفحه استفاده کنید. Cloudflare مخزن را به GitHub شما کپی می‌کند، منابع پشتیبانی‌شده مثل D1 را بر اساس تنظیمات Wrangler آماده می‌کند و Worker را با Workers Builds می‌سازد.

راهنمای کامل: [استقرار و پیکربندی Cloudflare](DEPLOYMENT.md)

### ۲. نصب دستی از GitHub Release

با Push یک Tag از الگوی `v*`، فرایند ساخت Release اجرا می‌شود. فایل‌های انتشار شامل موارد زیر خواهند بود:

- `worker.js`: کد نهایی Bundle‌شده و تک‌فایلی Worker.
- `tempmail-cfw-deployment.zip`: فایل Worker، تمام Migrationهای SQL، فایل تنظیمات Wrangler برای Migration دستی و راهنمای نصب.
- `SHA256SUMS`: هش فایل‌های انتشار برای بررسی صحت دانلود.

فایل‌ها را از [GitHub Releases](https://github.com/MHDLabs/TempMail-CFW/releases) دریافت کنید و [راهنمای نصب دستی](INSTALL-CLOUDFLARE.md) را دنبال کنید.

فایل Bundle فقط کد برنامه است؛ شامل توکن‌ها نیست و به‌تنهایی دیتابیس، ربات تلگرام یا Email Routing را ایجاد و پیکربندی نمی‌کند.

## وضعیت پروژه

- نسخهٔ فعلی: **0.2.0**
- نام Worker محیط اصلی MHDLabs: `email`
- Commit کد Runtime مستقرشده: `6c5cbe88ece98c35b249549dcfd76b9636780437`
- آخرین CI: تعداد ۱۶۵ تست، TypeScript، بررسی فرمت و Wrangler dry-run موفق بوده‌اند.
- استقرار Production و ثبت Webhook تلگرام در [اجرای Deploy #48253498174](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174) تأیید شده است.
- پس از جداسازی تنظیمات عمومی، Build و Production، اجرای مجدد دیپلوی با تنظیمات Production در [Run #48265330539](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48265330539) موفق شد. کد Runtime همان Commit `6c5cbe88ece98c35b249549dcfd76b9636780437` است.
- Commitهای مستنداتی بعد از آن دیپلوی جدیدی اجرا نمی‌کنند.

برای جزئیات به [نقشه‌راه](ROADMAP.md) و [چک‌لیست انتشار](RELEASE-CHECKLIST.md) مراجعه کنید.

## توسعهٔ محلی

نیازمندی‌ها: Node.js نسخهٔ ۲۲ یا بالاتر و npm.

```sh
npm ci --legacy-peer-deps
npm run check
npm run build
```

دستور `npm run build` با تنظیمات مخصوص Build فقط Bundle آزمایشی Wrangler را در پوشهٔ `dist/` می‌سازد و چیزی را Deploy نمی‌کند.

## مستندات

- [تعریف محصول](../PRODUCT.md)
- [معماری](ARCHITECTURE.md)
- [استقرار](DEPLOYMENT.md)
- [نصب دستی Cloudflare](INSTALL-CLOUDFLARE.md)
- [ربات تلگرام](TELEGRAM-BOT.md)
- [ساختار D1 و Migrationها](D1-SCHEMA.md)
- [امنیت](SECURITY.md) · [ممیزی امنیتی](SECURITY-AUDIT.md)
- [نگهداری و حذف داده](DATA-RETENTION.md)
- [راهنمای توسعه](DEVELOPMENT.md)
- [نقشه‌راه](ROADMAP.md) · [تغییرات](../CHANGELOG.md)

---

*ساخته‌شده با دقت توسط MHDLabs.*