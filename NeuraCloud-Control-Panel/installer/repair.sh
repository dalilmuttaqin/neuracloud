#!/usr/bin/env bash
# Memeriksa dan memperbaiki service, izin file, konfigurasi Nginx, SSL, dan migration tanpa menyentuh data.
# shellcheck source=panel.sh
. "$(dirname "${BASH_SOURCE[0]}")/panel.sh"
# shellcheck source=node.sh
. "$(dirname "${BASH_SOURCE[0]}")/node.sh"

repair_panel() {
  load_conf; panel_questions; RELEASE=$(readlink -f "$APP_ROOT/current")
  local before after s; before=$(env_get API_URL)
  for s in mysql redis-server nginx; do systemctl is-active --quiet "$s" || { info "Menyalakan $s"; systemctl restart "$s" || die "$s tidak dapat dinyalakan. Cek: journalctl -u $s -n 50"; }; done
  install_mysql; install_redis; decide_ssl; write_env; after=$(env_get API_URL)
  # Alamat API tertanam di frontend, jadi perpindahan HTTP ke HTTPS memerlukan build ulang.
  if [[ $before != "$after" || ! -f $RELEASE/frontend/dist/index.html ]]; then info "Alamat berubah atau build hilang, membangun ulang"; SOURCE_DIR=$RELEASE; build_release; migrate_release; activate_release; else migrate_release; fi
  install_services; restart_services || die "Backend masih tidak sehat. Cek: journalctl -u neuracloud-api -n 100"
  if [[ $USE_SSL == yes ]]; then configure_nginx https; else configure_nginx http; fi
  [[ ! -L /etc/nginx/sites-enabled/neuracloud-pma.conf ]] || nginx -t >>"$LOG_FILE" 2>&1
  sleep 3; app_cli "$APP_ROOT/current" health.js && ok "Panel sehat"
}
repair_node() {
  unset ENROLL_TOKEN; apt_need jq
  [[ -f $NODE_META ]] || die "Node ini tidak dipasang lewat installer NeuraCloud. Buat perintah instalasi baru di Admin > Node."
  install_docker; install_wings; node_certificate
  render wings.service | install_file /etc/systemd/system/wings.service 644
  systemctl daemon-reload; systemctl enable wings >>"$LOG_FILE" 2>&1; systemctl restart wings
  node_health || die "Wings tidak sehat. Cek: journalctl -u wings -n 50"
}
repair_all() {
  local found=''
  if [[ -L $APP_ROOT/current ]]; then found=1; repair_panel; fi
  if [[ -f $WINGS_CONFIG ]]; then found=1; repair_node; fi
  [[ -n $found ]] || die "Tidak ada instalasi NeuraCloud di mesin ini."
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; require_os; repair_all; fi
