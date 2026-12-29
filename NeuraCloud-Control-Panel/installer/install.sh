#!/usr/bin/env bash
# Installer NeuraCloud Control Panel
# Interaktif : sudo bash installer/install.sh
# Langsung   : sudo bash installer/install.sh panel|node|all|update|repair|backup|uninstall
DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=panel.sh
. "$DIR/panel.sh"
# shellcheck source=node.sh
. "$DIR/node.sh"

install_all() {
  panel_install
  load_conf
  ask NODE_FQDN "Domain node di mesin ini" "node1.$SITE_DOMAIN" "$DOMAIN_RE" "Domain tidak valid."
  ask NODE_LOCATION "Lokasi node" Indonesia '^.{0,64}$'
  ask GAME_PORTS "Rentang port server Minecraft" 25565-25600 '^[0-9]{4,5}(-[0-9]{4,5})?$' "Contoh: 25565-25600"
  local mem disk out scheme=https
  # Panel, MySQL, dan sistem operasi mendapat jatah 2,5 GB.
  mem=$(( $(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo) - 2560 )); (( mem >= 1024 )) || die "RAM tidak cukup untuk panel dan node sekaligus. Minimal 4 GB."
  disk=$(( $(df --output=avail -m /var/lib | tail -n1) * 80 / 100 ))
  if [[ $USE_SSL != yes ]] || ! domain_ready "$NODE_FQDN"; then die "Node memerlukan SSL aktif dan $NODE_FQDN mengarah ke $(public_ip). Panel sudah terpasang; pasang node nanti lewat menu 2."; fi
  out=$(NODE_NAME=node-1 NODE_FQDN=$NODE_FQDN NODE_SCHEME=$scheme NODE_LOCATION=$NODE_LOCATION NODE_MEMORY_MB=$mem NODE_DISK_MB=$disk NODE_CPU_PERCENT=$(( $(nproc) * 100 )) NODE_IP=$(public_ip) NODE_PORTS=$GAME_PORTS app_cli "$APP_ROOT/current" create-node.js | tail -n1)
  apt_need jq
  PANEL_API="https://$API_DOMAIN" NODE_ID=$(jq -r .id <<<"$out") ENROLL_TOKEN=$(jq -r .token <<<"$out") PANEL_IP=$(public_ip)
  node_install
}
menu() {
  cat <<TXT

${B}NeuraCloud Control Panel${N}

  1. Install panel
  2. Install node
  3. Install panel dan node
  4. Update instalasi
  5. Repair instalasi
  6. Backup konfigurasi dan database
  7. Uninstall
  0. Keluar

TXT
  local c; read -r -p "Pilih [0-7]: " c
  case $c in 1) dispatch panel ;; 2) dispatch node ;; 3) dispatch all ;; 4) dispatch update ;; 5) dispatch repair ;; 6) dispatch backup ;; 7) dispatch uninstall ;; 0) exit 0 ;; *) echo "Pilihan tidak dikenal."; menu ;; esac
}
dispatch() {
  local cmd=$1; shift
  case $cmd in
    panel) panel_install ;; node) parse_node_args "$@"; node_install ;; all) install_all ;;
    update|repair|backup|uninstall) bash "$DIR/$cmd.sh" "$@" || exit $? ;;
    *) die "Perintah tidak dikenal: $cmd. Pilihan: panel, node, all, update, repair, backup, uninstall" ;;
  esac
}
require_root; [[ ${1:-} =~ ^(backup|uninstall)$ ]] || require_os
if (( $# )); then dispatch "$@"; else [[ -t 0 ]] || die "Tanpa terminal, sebutkan perintahnya. Contoh: install.sh panel"; menu; fi
