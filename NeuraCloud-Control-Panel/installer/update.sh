#!/usr/bin/env bash
# Memperbarui panel dengan source di folder ini. Rilis lama dipakai kembali bila versi baru tidak sehat.
# shellcheck source=panel.sh
. "$(dirname "${BASH_SOURCE[0]}")/panel.sh"

panel_update() {
  [[ -L $APP_ROOT/current && -f $ENV_FILE ]] || die "Panel belum terpasang di mesin ini."
  [[ $(readlink -f "$SOURCE_DIR") != "$(readlink -f "$APP_ROOT/current")" ]] || die "Jalankan update dari folder source versi baru, bukan dari $APP_ROOT/current."
  load_conf
  USE_SSL=no; [[ -f /etc/letsencrypt/live/$SITE_DOMAIN/fullchain.pem ]] && USE_SSL=yes
  bash "$INSTALLER_DIR/backup.sh" --quiet; ok "Backup dibuat di $BACKUP_DIR"
  install_node; build_release
  # Variabel baru dari versi ini ditambahkan tanpa mengubah nilai yang sudah ada.
  local line key; while IFS= read -r line; do key=${line%%=*}; grep -q "^$key=" "$ENV_FILE" || { echo "$line" >>"$ENV_FILE"; info "Variabel baru: $key"; }; done < <(grep -E '^[A-Z_]+=' "$SOURCE_DIR/backend/.env.example")
  systemctl stop neuracloud-worker
  migrate_release; activate_release; install_services
  if restart_services; then ok "Update selesai: ${RELEASE##*/}"; if [[ $USE_SSL == yes ]]; then configure_nginx https; else configure_nginx http; fi; return; fi
  warn "Versi baru tidak sehat. Mengembalikan rilis sebelumnya."
  ln -sfn "$PREVIOUS" "$APP_ROOT/current.new"; mv -Tf "$APP_ROOT/current.new" "$APP_ROOT/current"
  restart_services || true
  die "Update dibatalkan, rilis ${PREVIOUS##*/} aktif kembali. Skema database tidak diturunkan; dump sebelum update ada di $BACKUP_DIR."
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; require_os; panel_update; fi
