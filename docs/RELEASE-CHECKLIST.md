# Release checklist

This checklist covers a source release and the published Cloudflare installation assets. Creating a Git tag is an explicit release action; do not create one until the owner approves the version and release notes.

## Before tagging

- [ ] Confirm the intended version and update `package.json` and `CHANGELOG.md`.
- [ ] Read the current [Roadmap](ROADMAP.md), [Security audit](SECURITY-AUDIT.md) and [Data retention](DATA-RETENTION.md).
- [ ] Confirm all migrations are forward-only and included in `migrations/`.
- [ ] Confirm the portable `wrangler.toml` has no MHDLabs account ID or production D1 identifier.
- [ ] Confirm `wrangler.build.toml` is used only for dry-run bundling and is never deployed.
- [ ] Confirm `wrangler.production.toml` still points to the existing MHDLabs Worker and D1 database.
- [ ] Run `npm ci --legacy-peer-deps`.
- [ ] Run `npm run check` (format, typecheck and tests).
- [ ] Run `npm run build` (build-only Wrangler dry-run using `wrangler.build.toml`).
- [ ] Run a production-config dry-run: `npx wrangler deploy --config wrangler.production.toml --dry-run`.
- [ ] Run `npm audit` from an unrestricted network and record the result. The previous development sandbox could not reach the registry.
- [ ] Review changed docs and confirm all claims distinguish local tests, CI, deployment and live user testing.

## Tag and Release automation

Pushing a tag matching `v*` triggers `.github/workflows/release.yml`. The workflow:

1. Checks out the exact tagged commit.
2. Installs the lockfile dependencies.
3. Runs typecheck, tests and formatting checks.
4. Builds with Wrangler's dry-run bundler.
5. Publishes `worker.js`, `tempmail-cfw-deployment.zip` and `SHA256SUMS`.
6. Creates a GitHub Release for the tag with generated notes.

No Release or tag is created by ordinary pushes to `main`. Do not test the release workflow by creating a real tag unless the owner explicitly requests it.

## After publishing

- [ ] Confirm the Release points to the intended tag and commit.
- [ ] Download and verify all three assets.
- [ ] Inspect the ZIP: it must contain `worker.js`, all migrations, `wrangler.install.toml` and the manual installation guide.
- [ ] Confirm the Worker bundle contains no secrets, account identifiers or production D1 identifiers.
- [ ] Test the manual install procedure in a separate Cloudflare account/database before recommending it to others.
- [ ] Keep production deployment verification separate from the GitHub Release build.

## Current evidence

- CI run: [#48253498249](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498249) — 165 tests, typecheck, format check and Wrangler dry-run passed.
- Production deployment: [#48253498174](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48253498174) — Worker deployment, D1 migration and Telegram webhook verification passed.
- Production config separation: [#48264267137](https://github.com/MHDLabs/TempMail-CFW/actions/runs/48264267137) — production-config dry-run, D1 checks/migrations and Worker deployment passed.
- Runtime Worker version: `337406a2-6b5e-44f8-8be9-17a64acf72b4`.
- The documentation-only main commit is not itself a production deployment.
- No Release or tag has been created as part of this preparation.

*Built with care by MHDLabs.*