#!/usr/bin/env bash
# Membuat ZIP distribusi tanpa node_modules, build, dan rahasia.
#   scripts/package.sh [file.zip]
#   scripts/package.sh --release https://alamat/unduhan   → folder release/ siap unggah untuk installer satu baris
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); URL=''
if [[ ${1:-} == --release ]]; then
  URL=${2:?Isi alamat unduhan}; URL=${URL%/}; [[ $URL =~ ^https:// ]] || { echo "Alamat harus https://" >&2; exit 1; }
  mkdir -p "$ROOT/release"; OUT=$ROOT/release/NeuraCloud-Control-Panel.zip
else OUT=${1:-$ROOT/../NeuraCloud-Control-Panel.zip}; fi
command -v zip >/dev/null || { echo "Pasang dulu: sudo apt install zip" >&2; exit 1; }
OUT=$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")
# Nama folder di dalam ZIP selalu sama, apa pun nama folder source Anda.
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT; ln -s "$ROOT" "$TMP/NeuraCloud-Control-Panel"; cd "$TMP"; rm -f "$OUT"
zip -qr -X "$OUT" NeuraCloud-Control-Panel -x '*/node_modules/*' '*/dist/*' '*/.git/*' '*/storage/*' '*/release/*' '*.log' '*.zip' '*/.env' '*/.env.local' '*/.env.test' '*/.env.production' '*/.env.development' '*/.DS_Store'
if unzip -Z1 "$OUT" | grep -E '/(node_modules|dist)/|/\.env$|\.(pem|key)$'; then echo "ZIP memuat file terlarang" >&2; exit 1; fi
echo "$OUT ($(du -h "$OUT" | cut -f1), $(unzip -Z1 "$OUT" | grep -vc '/$') file)"
if [[ -n $URL ]]; then
  (cd "$ROOT/release" && sha256sum NeuraCloud-Control-Panel.zip >NeuraCloud-Control-Panel.zip.sha256)
  sed "s|__BASE_URL__|$URL|" "$ROOT/installer/get.sh" >"$ROOT/release/get.sh"
  echo "Unggah 3 file di release/ ke $URL, lalu pasang di VPS dengan:"; echo "  bash <(curl -fsSL $URL/get.sh)"
fi
