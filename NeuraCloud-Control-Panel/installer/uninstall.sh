#!/usr/bin/env bash
# Menghapus panel dan/atau node. Data hanya dihapus setelah konfirmasi terpisah.
# shellcheck source=lib/common.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

uninstall_panel() {
  confirm_typed "Panel, service, dan konfigurasi Nginx NeuraCloud akan dihapus." "HAPUS PANEL"
  bash "$INSTALLER_DIR/backup.sh"
  systemctl disable --now neuracloud-api neuracloud-worker >>"$LOG_FILE" 2>&1 || true
  rm -f /etc/systemd/system/neuracloud-{api,worker}.service /etc/cron.daily/neuracloud-backup /etc/nginx/sites-{enabled,available}/neuracloud-*.conf /etc/nginx/snippets/neuracloud-headers.conf
  systemctl daemon-reload
  if nginx -t >>"$LOG_FILE" 2>&1; then systemctl reload nginx || true; fi
  rm -rf "$APP_ROOT"
  if confirm "Hapus juga database, konfigurasi, dan bukti pembayaran? Backup di $BACKUP_DIR tetap disimpan" n NC_DELETE_DATA; then
    mysql -e "DROP DATABASE IF EXISTS neuracloud; DROP USER IF EXISTS 'neuracloud'@'127.0.0.1';"
    rm -rf "$CONFIG_DIR" "$DATA_DIR"; id "$APP_USER" >/dev/null 2>&1 && userdel "$APP_USER"
    ok "Data panel dihapus"
  else ok "Database dan $CONFIG_DIR dipertahankan"; fi
  ok "Panel dihapus. MySQL, Redis, Nginx, dan Node.js tidak dicopot karena mungkin dipakai aplikasi lain."
}
uninstall_node() {
  confirm_typed "Wings akan dihentikan dan dihapus dari mesin ini." "HAPUS NODE"
  systemctl disable --now wings >>"$LOG_FILE" 2>&1 || true
  backup_file /etc/pterodactyl/config.yml
  rm -f /etc/systemd/system/wings.service /usr/local/bin/wings /etc/pterodactyl/config.yml "$CONFIG_DIR/node.json"; systemctl daemon-reload
  if confirm "Hapus juga SEMUA file server Minecraft dan backup customer di /var/lib/pterodactyl? Tidak dapat dikembalikan" n NC_DELETE_SERVERS; then
    NC_CONFIRM=${NC_CONFIRM_SERVERS:-} confirm_typed "File semua customer di node ini akan hilang." "HAPUS SEMUA SERVER"
    docker ps -aq --filter label=Service=Pterodactyl | xargs -r docker rm -f >>"$LOG_FILE" 2>&1 || true
    rm -rf /var/lib/pterodactyl
  else ok "File server di /var/lib/pterodactyl dipertahankan"; fi
  ok "Node dihapus. Docker tidak dicopot."
}
uninstall_menu() {
  local has=() ; [[ -d $APP_ROOT ]] && has+=(panel); [[ -x /usr/local/bin/wings ]] && has+=(node)
  (( ${#has[@]} )) || die "Tidak ada instalasi NeuraCloud di mesin ini."
  ask NC_TARGET "Yang akan dihapus (${has[*]})" "${has[0]}" '^(panel|node)$' "Isi panel atau node."
  "uninstall_$NC_TARGET"
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; uninstall_menu; fi
