#!/usr/bin/env bash
# Fungsi bersama untuk semua skrip installer NeuraCloud.
# shellcheck disable=SC2034  # variabel dipakai skrip yang memuat file ini
set -Eeuo pipefail

APP_ROOT=/opt/neuracloud
CONFIG_DIR=/etc/neuracloud
ENV_FILE=$CONFIG_DIR/panel.env
INSTALL_CONF=$CONFIG_DIR/install.conf
DATA_DIR=/var/lib/neuracloud
BACKUP_DIR=/var/backups/neuracloud
LOG_FILE=${LOG_FILE:-/var/log/neuracloud-installer.log}
APP_USER=neuracloud
INSTALLER_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
SOURCE_DIR=$(cd "$INSTALLER_DIR/.." && pwd)
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a

if [[ -t 1 ]]; then B=$'\e[1m' G=$'\e[32m' Y=$'\e[33m' R=$'\e[31m' C=$'\e[36m' N=$'\e[0m'; else B='' G='' Y='' R='' C='' N=''; fi
log()  { printf '%s %s\n' "$(date '+%F %T')" "$*" >>"$LOG_FILE" 2>/dev/null || true; }
info() { echo "${C}>${N} $*"; log "INFO $*"; }
ok()   { echo "${G}OK${N} $*"; log "OK $*"; }
warn() { echo "${Y}PERHATIAN${N} $*" >&2; log "WARN $*"; }
die()  { echo "${R}GAGAL${N} $*" >&2; log "ERROR $*"; trap - ERR; exit 1; }

on_error() {
  local code=$? line=$1
  echo "${R}GAGAL${N} Perintah berhenti di ${BASH_SOURCE[1]##*/}:$line (kode $code)." >&2
  echo "Log lengkap: $LOG_FILE. Setelah penyebabnya diperbaiki, jalankan installer lagi; langkah yang sudah selesai aman diulang." >&2
  log "ERROR ${BASH_SOURCE[1]}:$line exit $code"
}
trap 'on_error $LINENO' ERR

# Menjalankan perintah dengan output ke log; menampilkan 15 baris terakhir bila gagal.
run() {
  local label=$1; shift
  info "$label"
  log "RUN $*"
  if ! "$@" >>"$LOG_FILE" 2>&1; then
    echo "--- 15 baris terakhir log ---" >&2; tail -n 15 "$LOG_FILE" >&2
    die "$label gagal. Log lengkap: $LOG_FILE"
  fi
}

require_root() {
  [[ $EUID -eq 0 ]] || { echo "Jalankan dengan sudo atau sebagai root." >&2; exit 1; }
  touch "$LOG_FILE"; chmod 600 "$LOG_FILE"
}
require_os() {
  # shellcheck source=/dev/null
  . /etc/os-release
  case "${ID:-}:${VERSION_ID:-}" in
    ubuntu:22.04|ubuntu:24.04) ok "Sistem operasi: $PRETTY_NAME" ;;
    *) die "Sistem ini ${PRETTY_NAME:-tidak dikenal}. NeuraCloud mendukung Ubuntu 22.04 dan 24.04." ;;
  esac
  case "$(dpkg --print-architecture)" in amd64|arm64) ;; *) die "Arsitektur $(dpkg --print-architecture) tidak didukung." ;; esac
}

# Pertanyaan. Nilai dapat diberikan lewat environment (NC_*) agar installer bisa berjalan tanpa interaksi.
interactive() { [[ -z ${NC_NONINTERACTIVE:-} && -t 0 ]]; }
ask() { # ask VAR "Pertanyaan" "bawaan" "regex" "pesan kesalahan"
  local var=$1 q=$2 def=${3:-} re=${4:-.*} msg=${5:-Isian tidak valid.} v=${!1:-}
  if [[ -n $v ]]; then [[ $v =~ $re ]] || die "$var: $msg"; return; fi
  if ! interactive; then [[ -n $def || $re == '.*' ]] || die "$var wajib diisi pada mode tanpa interaksi."; printf -v "$var" %s "$def"; return; fi
  while :; do
    read -r -p "$q${def:+ [$def]}: " v; v=${v:-$def}
    [[ $v =~ $re ]] && break
    echo "  $msg"
  done
  printf -v "$var" %s "$v"
}
ask_secret() { # ask_secret VAR "Pertanyaan" minimal
  local var=$1 q=$2 min=$3 v=${!1:-} again
  if [[ -z $v ]] && ! interactive; then die "$var wajib diisi pada mode tanpa interaksi."; fi
  while [[ -z $v ]]; do
    read -r -s -p "$q: " v; echo
    if (( ${#v} < min )) || [[ ! $v =~ [A-Za-z] || ! $v =~ [0-9] ]]; then echo "  Minimal $min karakter, memuat huruf dan angka."; v=''; continue; fi
    read -r -s -p "Ulangi: " again; echo
    [[ $v == "$again" ]] || { echo "  Tidak sama."; v=''; }
  done
  printf -v "$var" %s "$v"
}
confirm() { # confirm "Pertanyaan" y|n [VAR environment]
  local def=${2:-n} preset=${3:-} v
  if [[ -n $preset && -n ${!preset:-} ]]; then [[ ${!preset} =~ ^(y|yes|true|1)$ ]]; return; fi
  if ! interactive; then [[ $def == y ]]; return; fi
  read -r -p "$1 [$([[ $def == y ]] && echo Y/t || echo y/T)]: " v; v=${v:-$def}
  [[ ${v,,} =~ ^(y|ya|yes)$ ]]
}
confirm_typed() { # tindakan destruktif: harus mengetik kata persis
  local v=${NC_CONFIRM:-}
  if [[ -z $v ]]; then interactive || die "Tindakan ini perlu konfirmasi (NC_CONFIRM=$2)."; read -r -p "$1 Ketik ${B}$2${N} untuk melanjutkan: " v; fi
  [[ $v == "$2" ]] || die "Dibatalkan. Tidak ada yang diubah."
}

DOMAIN_RE='^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$'
EMAIL_RE='^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'

backup_file() { [[ -e $1 ]] || return 0; local d; d="$BACKUP_DIR/files/$(date +%Y%m%d)"; mkdir -p "$d"; chmod 700 "$BACKUP_DIR"; cp -a "$1" "$d/$(tr / _ <<<"${1#/}").$(date +%H%M%S)"; log "BACKUP $1"; }
# Menulis file hanya bila isinya berubah; versi lama selalu dicadangkan. Isi dibaca dari stdin.
install_file() { # install_file tujuan mode [pemilik]
  local dst=$1 mode=$2 owner=${3:-root:root} tmp; tmp=$(mktemp)
  cat >"$tmp"
  if [[ -f $dst ]] && cmp -s "$tmp" "$dst"; then rm -f "$tmp"; else backup_file "$dst"; mkdir -p "$(dirname "$dst")"; install -m "$mode" "$tmp" "$dst"; rm -f "$tmp"; log "WRITE $dst"; fi
  chown "$owner" "$dst"; chmod "$mode" "$dst"
}
render() { # render template KEY=nilai ... → stdout
  local content kv; content=$(<"$INSTALLER_DIR/templates/$1"); shift
  for kv in "$@"; do content=${content//"{{${kv%%=*}}}"/"${kv#*=}"}; done
  if grep -q '{{[A-Z_]*}}' <<<"$content"; then die "Template belum lengkap: $(grep -o '{{[A-Z_]*}}' <<<"$content" | sort -u | tr '\n' ' ')"; fi
  printf '%s\n' "$content"
}
set_conf() { mkdir -p "$CONFIG_DIR"; touch "$INSTALL_CONF"; chmod 600 "$INSTALL_CONF"; sed -i "/^$1=/d" "$INSTALL_CONF"; printf '%s=%q\n' "$1" "$2" >>"$INSTALL_CONF"; }
load_conf() { if [[ -f $INSTALL_CONF ]]; then
    # shellcheck source=/dev/null
    . "$INSTALL_CONF"; fi; }
env_get() { [[ -f $ENV_FILE ]] || return 0; sed -n "s/^$1=//p" "$ENV_FILE" | tail -n1; }

apt_update_once() { [[ -n ${_APT_DONE:-} ]] || { run "Memperbarui daftar paket" apt-get update; _APT_DONE=1; }; }
apt_need() { # memasang hanya paket yang belum ada
  local p miss=(); for p in "$@"; do dpkg -s "$p" 2>/dev/null | grep -q '^Status: install ok installed' || miss+=("$p"); done
  (( ${#miss[@]} )) || return 0
  apt_update_once; run "Memasang ${miss[*]}" apt-get install -y --no-install-recommends "${miss[@]}"
}
apt_repo() { # apt_repo nama url_kunci "baris deb"
  local key="/etc/apt/keyrings/$1.gpg"
  [[ -f /etc/apt/sources.list.d/$1.list && -s $key ]] && return 0
  apt_need curl ca-certificates gnupg; install -d -m 755 /etc/apt/keyrings
  # Argumen ke-4 (opsional): sidik jari yang wajib cocok sebelum kunci dipercaya.
  local armored; armored=$(curl -fsSL --retry 3 "$2") || die "Kunci repositori $1 tidak dapat diunduh dari $2"
  [[ -z ${4:-} || $(key_fingerprint <<<"$armored") == "$4" ]] || die "Sidik jari kunci repositori $1 tidak cocok. Kunci tidak dipasang."
  gpg --dearmor --yes -o "$key" <<<"$armored" || die "Kunci repositori $1 tidak valid."
  chmod 644 "$key"; echo "deb [arch=$(dpkg --print-architecture) signed-by=$key] $3" >"/etc/apt/sources.list.d/$1.list"
  _APT_DONE=''; apt_update_once
}

key_fingerprint() { gpg --show-keys --with-colons 2>/dev/null | awk -F: '$1=="pub"{p=1} $1=="fpr"&&p{print $10; p=0}'; }

public_ip() { curl -fsS4 --max-time 8 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}'; }
domain_ready() { # domain harus mengarah ke mesin ini sebelum meminta sertifikat
  local ip; ip=$(getent ahostsv4 "$1" | awk 'NR==1{print $1}')
  [[ -n $ip && ( $ip == "$(public_ip)" || " $(hostname -I) " == *" $ip "* ) ]]
}
wait_http() { local _; for _ in $(seq 1 "${2:-30}"); do curl -fsS --noproxy '*' --max-time 3 "$1" >/dev/null 2>&1 && return 0; sleep 1; done; return 1; }

firewall_allow() { # aturan ditambahkan; firewall hanya diaktifkan setelah SSH dipastikan terbuka
  command -v ufw >/dev/null || apt_need ufw
  local port; port=$(sshd -T 2>/dev/null | awk '$1=="port"{print $2; exit}') || true
  ufw allow "${port:-22}/tcp" comment 'SSH' >>"$LOG_FILE" 2>&1
  local rule; for rule in "$@"; do ufw allow "$rule" >>"$LOG_FILE" 2>&1; done
  if ! ufw status | grep -q 'Status: active'; then
    if confirm "Aktifkan firewall ufw? Port SSH ${port:-22} sudah diizinkan" y NC_ENABLE_FIREWALL; then ufw --force enable >>"$LOG_FILE" 2>&1; ok "Firewall aktif"; else warn "Firewall belum aktif. Aktifkan nanti dengan: ufw enable"; fi
  fi
}
