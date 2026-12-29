#!/usr/bin/env bash
# Mencadangkan konfigurasi, bukti pembayaran, dan database panel. File server Minecraft tidak termasuk.
# shellcheck source=lib/common.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

config_backup() {
  local keep=${NC_BACKUP_KEEP:-14} out paths=() p
  install -d -m 700 "$BACKUP_DIR"; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
  if [[ -f $ENV_FILE ]] && command -v mysqldump >/dev/null; then
    # Riwayat grafik resource besar dan tidak penting: hanya strukturnya yang disimpan.
    { mysqldump --no-tablespaces --no-data neuracloud
      mysqldump --single-transaction --no-tablespaces --no-create-info --skip-triggers --ignore-table=neuracloud.server_resources neuracloud; } | gzip >"$tmp/database.sql.gz"
    gzip -t "$tmp/database.sql.gz"
  fi
  for p in "$CONFIG_DIR" /etc/pterodactyl/config.yml /etc/systemd/system/neuracloud-api.service /etc/systemd/system/neuracloud-worker.service /etc/systemd/system/wings.service /etc/nginx/sites-available /etc/nginx/snippets/neuracloud-headers.conf "$DATA_DIR/payment-proofs"; do [[ ! -e $p ]] || paths+=("${p#/}"); done
  (( ${#paths[@]} )) || die "Tidak ada instalasi NeuraCloud untuk dicadangkan."
  out="$BACKUP_DIR/neuracloud-$(date +%Y%m%d-%H%M%S).tar.gz"
  (umask 077; tar -czf "$out" -C / "${paths[@]}" -C "$tmp" .)
  tar -tzf "$out" >/dev/null || die "Arsip backup rusak."
  find "$BACKUP_DIR" -maxdepth 1 -name 'neuracloud-*.tar.gz' | sort | head -n "-$keep" | xargs -r rm -f
  [[ ${1:-} == --quiet ]] || { ok "Backup: $out ($(du -h "$out" | cut -f1))"; warn "Arsip memuat rahasia. Salin ke tempat lain yang aman, jangan hanya disimpan di server ini."; }
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; config_backup "${1:-}"; fi
