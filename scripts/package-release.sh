#!/usr/bin/env bash
set -euo pipefail

out_dir="${1:-release-build}"
package_dir="${2:-release-package}"

if [[ ! -d "$out_dir" ]]; then
  echo "Bundle directory does not exist: $out_dir" >&2
  exit 1
fi

mapfile -t bundles < <(find "$out_dir" -maxdepth 1 -type f -name '*.js' ! -name '*.map' -print | sort)
if [[ "${#bundles[@]}" -ne 1 ]]; then
  echo "Expected exactly one bundled JavaScript file in $out_dir, found ${#bundles[@]}." >&2
  find "$out_dir" -maxdepth 2 -type f -print >&2
  exit 1
fi

rm -rf "$package_dir" worker.js tempmail-cfw-deployment.zip SHA256SUMS
mkdir -p "$package_dir/migrations"
cp "${bundles[0]}" worker.js
cp worker.js "$package_dir/worker.js"
cp migrations/*.sql "$package_dir/migrations/"
cp docs/INSTALL-CLOUDFLARE.md "$package_dir/INSTALL-CLOUDFLARE.md"
cp wrangler.install.toml "$package_dir/wrangler.install.toml"
cp LICENSE "$package_dir/LICENSE"
(cd "$package_dir" && zip -qr ../tempmail-cfw-deployment.zip worker.js wrangler.install.toml INSTALL-CLOUDFLARE.md LICENSE migrations)
sha256sum worker.js tempmail-cfw-deployment.zip > SHA256SUMS

echo "Prepared worker.js and tempmail-cfw-deployment.zip from $out_dir"
