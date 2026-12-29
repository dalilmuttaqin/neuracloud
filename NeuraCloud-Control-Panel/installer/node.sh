#!/usr/bin/env bash
# Memasang Docker dan Pterodactyl Wings, lalu menghubungkannya ke panel. Dapat dijalankan di VPS terpisah.
# Pemakaian: node.sh --panel https://api.domain --node ID --enroll TOKEN [--ports 25565-25600] [--panel-ip IP]
# shellcheck source=lib/common.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

WINGS_VERSION=${WINGS_VERSION:-v1.13.6}
WINGS_CONFIG=/etc/pterodactyl/config.yml
# Wings menulis ulang config.yml dalam format YAML, jadi pengaturan yang dibutuhkan installer disimpan terpisah (tanpa token).
NODE_META=$CONFIG_DIR/node.json
meta() { jq -r "$1" "$NODE_META"; }
# Checksum rilis yang sudah diuji. Untuk versi lain, isi WINGS_VERSION beserta WINGS_SHA256.
declare -A WINGS_SUMS=(
  [v1.13.6-amd64]=ce89437f232227cb7a5939e37babbdf4ec320f4b78a096ba1805840579a27ef3
  [v1.13.6-arm64]=49f0c89345b4f4e5197e25f6e5a36e4564feae5a0b7859118c25d401de40432a
)

install_docker() {
  if ! command -v docker >/dev/null; then
    # shellcheck source=/dev/null
    . /etc/os-release
    apt_repo docker https://download.docker.com/linux/ubuntu/gpg "https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable"
    run "Memasang Docker" apt-get install -y docker-ce docker-ce-cli containerd.io
  fi
  systemctl enable --now docker >>"$LOG_FILE" 2>&1
  docker info >/dev/null 2>&1 || die "Docker tidak berjalan. Cek: journalctl -u docker -n 50"
  local virt; virt=$(systemd-detect-virt 2>/dev/null || true)
  [[ $virt != openvz && $virt != lxc ]] || warn "Virtualisasi $virt sering tidak mendukung Docker secara penuh. KVM disarankan."
  ok "Docker $(docker version -f '{{.Server.Version}}')"
}
install_wings() {
  local arch bin tmp url want; arch=$(dpkg --print-architecture); bin=/usr/local/bin/wings
  if [[ -x $bin ]] && $bin version 2>/dev/null | grep -q "${WINGS_VERSION#v}"; then ok "Wings $WINGS_VERSION sudah terpasang"; return; fi
  want=${WINGS_SHA256:-${WINGS_SUMS[$WINGS_VERSION-$arch]:-}}
  [[ -n $want ]] || die "Checksum Wings $WINGS_VERSION ($arch) tidak dikenal. Isi WINGS_SHA256 dengan nilai dari halaman rilis Wings."
  tmp=$(mktemp -d); url="https://github.com/pterodactyl/wings/releases/download/$WINGS_VERSION"
  run "Mengunduh Wings $WINGS_VERSION" curl -fsSL --retry 3 -o "$tmp/wings_linux_$arch" "$url/wings_linux_$arch"
  [[ $want == "$(sha256sum "$tmp/wings_linux_$arch" | cut -d' ' -f1)" ]] || die "Checksum Wings tidak cocok. File tidak dipasang."
  install -m 755 "$tmp/wings_linux_$arch" $bin.new; mv -f $bin.new $bin; rm -rf "$tmp"
  ok "Wings $WINGS_VERSION terpasang dan checksum cocok"
}
enroll_node() {
  if [[ -f $WINGS_CONFIG && -f $NODE_META && -z ${ENROLL_TOKEN:-} ]]; then ok "Konfigurasi Wings sudah ada, tidak diubah"; return; fi
  ask PANEL_API "URL API panel" "" '^https?://[a-zA-Z0-9.:-]+/?$' "Contoh: https://api.neuracloud.web.id"
  ask NODE_ID "ID node (dari dashboard admin)" "" '^[0-9]+$' "ID node berupa angka."
  ask ENROLL_TOKEN "Token enrolment" "" '^[A-Za-z0-9_-]{30,}$' "Token tidak valid. Buat yang baru di Admin > Node > Buat perintah instalasi."
  local tmp code; tmp=$(mktemp); chmod 600 "$tmp"
  # Token dikirim lewat stdin agar tidak terlihat di daftar proses.
  code=$(printf '{"token":"%s"}' "$ENROLL_TOKEN" | curl -sS --max-time 30 -o "$tmp" -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary @- "${PANEL_API%/}/api/node-enroll/$NODE_ID") || die "Panel di $PANEL_API tidak dapat dihubungi."
  [[ $code == 200 ]] || { local m; m=$(jq -r '.error.message // empty' "$tmp" 2>/dev/null || true); rm -f "$tmp"; die "Panel menolak enrolment (HTTP $code). $m"; }
  jq -e '.token and .uuid and .api.port' "$tmp" >/dev/null || die "Konfigurasi dari panel tidak lengkap."
  # JSON adalah YAML yang sah sehingga langsung dapat dibaca Wings.
  install_file "$WINGS_CONFIG" 600 <"$tmp"; jq '{api, system, uuid}' "$tmp" | install_file "$NODE_META" 600; rm -f "$tmp"
  ok "Konfigurasi node diterima dari panel"
}
node_certificate() {
  [[ $(meta .api.ssl.enabled) == true ]] || return 0
  local cert fqdn; cert=$(meta .api.ssl.cert); fqdn=$(basename "$(dirname "$cert")")
  [[ -f $cert ]] && { ok "Sertifikat $fqdn sudah ada"; return 0; }
  domain_ready "$fqdn" || die "$fqdn belum mengarah ke $(public_ip). Tambahkan DNS record A (tanpa proxy Cloudflare), lalu jalankan lagi. Konfigurasi node sudah tersimpan, jadi token baru tidak diperlukan."
  apt_need certbot
  local args=(--standalone)
  if systemctl is-active --quiet nginx; then
    mkdir -p /var/www/letsencrypt
    local listen='    listen 80;'; [[ ! -s /proc/net/if_inet6 ]] || listen+=$'\n    listen [::]:80;'
    render nginx-redirect.conf LISTEN="$listen" SERVER_NAMES="$fqdn" | install_file /etc/nginx/sites-available/neuracloud-node.conf 644
    ln -sfn /etc/nginx/sites-available/neuracloud-node.conf /etc/nginx/sites-enabled/neuracloud-node.conf; systemctl reload nginx
    args=(--webroot -w /var/www/letsencrypt)
  else firewall_allow 80/tcp; fi
  run "Meminta sertifikat untuk $fqdn" certbot certonly "${args[@]}" --non-interactive --agree-tos --register-unsafely-without-email --deploy-hook 'systemctl restart wings' -d "$fqdn"
}
node_firewall() {
  local api sftp; api=$(meta .api.port); sftp=$(meta .system.sftp.bind_port)
  ask GAME_PORTS "Rentang port server Minecraft" 25565-25600 '^[0-9]{4,5}(-[0-9]{4,5})?$' "Contoh: 25565-25600"
  firewall_allow "$sftp/tcp" "${GAME_PORTS/-/:}/tcp" "${GAME_PORTS/-/:}/udp"
  # API Wings hanya perlu dijangkau panel (dan node lain saat memindahkan server).
  if [[ -n ${PANEL_IP:-} ]]; then ufw allow from "$PANEL_IP" to any port "$api" proto tcp >>"$LOG_FILE" 2>&1; else ufw allow "$api/tcp" >>"$LOG_FILE" 2>&1; warn "Port $api terbuka untuk umum (dilindungi token). Batasi dengan --panel-ip IP_PANEL."; fi
}
node_install() {
  apt_need curl ca-certificates jq tar
  install_docker; install_wings; enroll_node; node_certificate
  render wings.service | install_file /etc/systemd/system/wings.service 644
  systemctl daemon-reload; systemctl enable wings >>"$LOG_FILE" 2>&1; systemctl restart wings
  node_firewall
  node_health || die "Wings tidak sehat. Cek: journalctl -u wings -n 50"
  ok "Node terpasang. Tambahkan port server di Admin > Node bila belum ada."
}
node_health() {
  local port scheme host token code
  port=$(meta .api.port); token=$(sed -nE 's/^[ {]*"?token"?: *"?([A-Za-z0-9]+)"?,?$/\1/p' "$WINGS_CONFIG" | head -n1)
  [[ -n $token ]] || token=$(jq -r .token "$WINGS_CONFIG" 2>/dev/null || true)
  scheme=http host=127.0.0.1
  if [[ $(meta .api.ssl.enabled) == true ]]; then scheme=https; host=$(basename "$(dirname "$(meta .api.ssl.cert)")"); fi
  for _ in $(seq 1 30); do
    code=$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -s -K - --noproxy '*' --max-time 3 --resolve "$host:$port:127.0.0.1" -o /dev/null -w '%{http_code}' "$scheme://$host:$port/api/system" || true)
    [[ $code == 200 ]] && { ok "Wings merespons di port $port"; return 0; }
    sleep 1
  done
  return 1
}
parse_node_args() {
  while (( $# )); do
    case $1 in
      --panel) PANEL_API=${2:?}; shift 2 ;; --node) NODE_ID=${2:?}; shift 2 ;; --enroll) ENROLL_TOKEN=${2:?}; shift 2 ;;
      --ports) GAME_PORTS=${2:?}; shift 2 ;; --panel-ip) PANEL_IP=${2:?}; shift 2 ;; *) die "Argumen tidak dikenal: $1" ;;
    esac
  done
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; require_os; parse_node_args "$@"; node_install; fi
