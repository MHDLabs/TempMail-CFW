# Changelog

## Unreleased — Telegram-first transition

### Product direction
- Replaced web/API-first product description with Telegram-first requirements.
- Defined separate user and administrator dashboards in the same Telegram bot.
- Set Cloudflare Worker email as the existing production target.
- Defined D1-only application storage and temporary attachment BLOB lifecycle.
- Excluded standalone web panel, Mini App, public REST API, R2 and outbound SMTP.

### Documentation
- Reworked product, architecture, security, database, retention and development documentation.
- Replaced inaccurate completed roadmap with verifiable implementation phases.
- Added Telegram Bot API/Rich Message requirements and deployment/secret management guide.

### Automation
- Added automatic production deployment for runtime changes pushed to main.
- Deployment applies pending D1 migrations before updating the existing Worker.
- Documentation-only commits do not trigger Worker deployment.

### Important
This records documentation and deployment preparation. It does not claim Telegram runtime features are implemented or that a production deployment has occurred.
