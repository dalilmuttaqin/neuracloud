#!/usr/bin/env bash
# Installer satu baris NeuraCloud. Jalankan sebagai root:
#   bash <(curl -fsSL ALAMAT/get.sh)            menu
#   bash <(curl -fsSL ALAMAT/get.sh) update     langsung ke perintah tertentu
#
# BASE_URL = tempat get.sh, NeuraCloud-Control-Panel.zip, dan file .sha256 diunggah.
# Diisi otomatis oleh: scripts/package.sh --release ALAMAT
BASE_URL=${NC_BASE_URL:-__BASE_URL__}

# Dibungkus fungsi agar unduhan yang terputus di tengah tidak menjalankan skrip setengah jadi.
main() {
  set -euo pipefail
  local zip=NeuraCloud-Control-Panel.zip dest=/opt/neuracloud-installer tmp
  fail() { echo "GAGAL: $*" >&2; exit 1; }
  [[ $EUID -eq 0 ]] || fail "Masuk sebagai root dulu dengan 'sudo -i', lalu ulangi perintahnya."
  [[ $BASE_URL =~ ^https?:// ]] || fail "BASE_URL belum diisi. Buat file rilis dengan scripts/package.sh --release ALAMAT"
  local need=() c; for c in curl unzip; do command -v $c >/dev/null || need+=("$c"); done
  if (( ${#need[@]} )); then apt-get update -qq; apt-get install -y -qq ca-certificates "${need[@]}" >/dev/null; fi

  tmp=$(mktemp -d)
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  echo "> Mengunduh NeuraCloud Control Panel"
  curl -fL --retry 3 --progress-bar -o "$tmp/$zip" "$BASE_URL/$zip" || fail "$BASE_URL/$zip tidak dapat diunduh."
  curl -fsSL --retry 3 -o "$tmp/$zip.sha256" "$BASE_URL/$zip.sha256" || fail "Checksum tidak dapat diunduh."
  (cd "$tmp" && sha256sum -c --quiet "$zip.sha256") || fail "Checksum tidak cocok. File tidak dipakai."
  unzip -q "$tmp/$zip" -d "$tmp/x"
  [[ -f $tmp/x/NeuraCloud-Control-Panel/installer/install.sh ]] || fail "Isi ZIP tidak dikenal."
  rm -rf "$dest.old"; if [[ -d $dest ]]; then mv "$dest" "$dest.old"; fi
  mv "$tmp/x/NeuraCloud-Control-Panel" "$dest"; rm -rf "$dest.old" "$tmp"; trap - EXIT
  # Pada `curl | bash`, stdin berisi skrip; pertanyaan harus dibaca dari terminal.
  if [[ ! -t 0 && -z ${NC_NONINTERACTIVE:-} ]] && { : </dev/tty; } 2>/dev/null; then exec bash "$dest/installer/install.sh" "$@" </dev/tty; fi
  exec bash "$dest/installer/install.sh" "$@"
}
main "$@"
