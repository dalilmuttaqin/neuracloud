#!/usr/bin/env bash
# Memasang panel: MySQL, Redis, Nginx, backend, worker, frontend. Aman dijalankan ulang.
# shellcheck source=lib/common.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

NODE_MAJOR=24
ver_ge() { [[ $(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n1) == "$2" ]]; }

install_node() {
  if command -v node >/dev/null && ver_ge "$(node -p process.versions.node)" 22.12.0; then ok "Node.js $(node -v) sudah ada"; return; fi
  apt_repo nodesource https://deb.nodesource.com/gpgkey/nodesource.gpg.key "https://deb.nodesource.com/node_$NODE_MAJOR.x nodistro main"
  run "Memasang Node.js $NODE_MAJOR LTS" apt-get install -y nodejs
  ok "Node.js $(node -v)"
}
install_redis() {
  if ! command -v redis-server >/dev/null; then
    # Ubuntu 22.04 menyediakan Redis 6.0, sedangkan panel memerlukan 6.2 ke atas.
    apt_update_once
    ver_ge "$(apt-cache policy redis-server | awk '/Candidate/{print $2}' | sed 's/^[0-9]*://')" 6.2 || apt_repo redis https://packages.redis.io/keys/deb "https://packages.redis.io/deb $(lsb_release -cs) main" 7D18B3118601AE8E7164060C1DAFBC586C45B649
    run "Memasang Redis" apt-get install -y redis-server
  fi
  ver_ge "$(redis-server --version | sed -E 's/.*v=([0-9.]+).*/\1/')" 6.2 || die "Redis yang terpasang lebih lama dari 6.2. Perbarui Redis lalu jalankan installer lagi."
  # BullMQ kehilangan job bila Redis boleh membuang key.
  local conf=/etc/redis/redis.conf
  if [[ -f $conf ]] && ! grep -q '^# NeuraCloud' $conf; then
    backup_file $conf
    printf '\n# NeuraCloud\nmaxmemory-policy noeviction\nappendonly yes\n' >>$conf
    systemctl restart redis-server
  fi
  systemctl enable --now redis-server >>"$LOG_FILE" 2>&1
  redis-cli ${REDIS_PASSWORD:+-a "$REDIS_PASSWORD" --no-auth-warning} ping | grep -q PONG || die "Redis tidak merespons."
  ok "Redis siap"
}
install_mysql() {
  apt_need mysql-server
  systemctl enable --now mysql >>"$LOG_FILE" 2>&1
  mysql -e 'SELECT 1' >/dev/null 2>&1 || die "Tidak dapat masuk ke MySQL sebagai root lewat socket. Pastikan 'sudo mysql' berfungsi."
  ver_ge "$(mysql -Nse 'SELECT VERSION()' | cut -d- -f1)" 8.0.16 || die "Diperlukan MySQL 8.0.16 ke atas."
  DB_PASSWORD=$(env_get DB_PASSWORD); [[ -n $DB_PASSWORD ]] || DB_PASSWORD=$(openssl rand -hex 24)
  mysql <<SQL
CREATE DATABASE IF NOT EXISTS neuracloud CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'neuracloud'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
ALTER USER 'neuracloud'@'127.0.0.1' IDENTIFIED BY '$DB_PASSWORD';
GRANT ALL PRIVILEGES ON neuracloud.* TO 'neuracloud'@'127.0.0.1';
SQL
  ok "Database dan user MySQL siap"
}

write_env() {
  local scheme=https; [[ $USE_SSL == yes ]] || scheme=http
  mkdir -p "$CONFIG_DIR"
  id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
  install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$DATA_DIR"
  if [[ ! -f $ENV_FILE ]]; then
    # Rahasia dibuat sekali. Pengulangan installer tidak pernah menggantinya.
    sed -e "s|^APP_KEY=.*|APP_KEY=$(openssl rand -hex 32)|" -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 48)|" \
        -e "s|^JWT_REFRESH_SECRET=.*|JWT_REFRESH_SECRET=$(openssl rand -hex 48)|" "$SOURCE_DIR/backend/.env.example" | install_file "$ENV_FILE" 640 "root:$APP_USER"
  else
    backup_file "$ENV_FILE"
  fi
  put() { if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >>"$ENV_FILE"; fi; }
  put APP_ENV production; put DB_PASSWORD "$DB_PASSWORD"; put STORAGE_PATH "$DATA_DIR"
  put APP_URL "$scheme://$SITE_DOMAIN"; put FRONTEND_URL "$scheme://$PANEL_DOMAIN"; put API_URL "$scheme://$API_DOMAIN"
  put CORS_ORIGINS "$scheme://$SITE_DOMAIN,$scheme://www.$SITE_DOMAIN"
  # Cookie Secure tidak akan tersimpan lewat HTTP biasa.
  [[ $USE_SSL == yes ]] || { put APP_ENV development; warn "SSL belum aktif, panel berjalan dalam mode HTTP sementara. Jangan terima customer sebelum SSL aktif."; }
  chown "root:$APP_USER" "$ENV_FILE"; chmod 640 "$ENV_FILE"
  ok "Konfigurasi: $ENV_FILE"
}

# Rilis dibangun di folder terpisah, baru dialihkan setelah semuanya berhasil.
build_release() {
  local scheme=https; [[ $USE_SSL == yes ]] || scheme=http
  RELEASE="$APP_ROOT/releases/$(date +%Y%m%d%H%M%S)"
  mkdir -p "$RELEASE"
  tar -C "$SOURCE_DIR" --exclude=node_modules --exclude=dist --exclude=.git --exclude='.env*' -cf - . | tar -C "$RELEASE" -xf -
  cp "$SOURCE_DIR/backend/.env.example" "$RELEASE/backend/"
  run "Memasang dependency backend" npm --prefix "$RELEASE/backend" ci --omit=dev --no-audit --no-fund
  run "Memasang dependency frontend" npm --prefix "$RELEASE/frontend" ci --no-audit --no-fund
  run "Membangun frontend" env VITE_API_URL="$scheme://$API_DOMAIN/api" VITE_PANEL_URL="$scheme://$PANEL_DOMAIN" VITE_SITE_URL="$scheme://$SITE_DOMAIN" npm --prefix "$RELEASE/frontend" run build
  rm -rf "$RELEASE/frontend/node_modules"
  chown -R root:root "$RELEASE"; chmod -R go-w "$RELEASE"; chmod 755 "$APP_ROOT" "$APP_ROOT/releases" "$RELEASE"
  ok "Rilis ${RELEASE##*/} siap"
}
app_cli() { ( cd "$1/backend" && ENV_FILE=$ENV_FILE node "src/cli/$2" "${@:3}" ); }
migrate_release() { run "Menjalankan migration" app_cli "$RELEASE" migrate.js up; run "Mengisi data awal" app_cli "$RELEASE" seed.js; }
activate_release() {
  PREVIOUS=$(readlink -f "$APP_ROOT/current" 2>/dev/null || true)
  ln -sfn "$RELEASE" "$APP_ROOT/current.new"; mv -Tf "$APP_ROOT/current.new" "$APP_ROOT/current"
  # Simpan tiga rilis terakhir
  find "$APP_ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort | head -n -3 | while read -r old; do [[ $old == "$PREVIOUS" ]] || rm -rf "$old"; done
}
install_services() {
  local s; for s in api worker; do render "neuracloud-$s.service" USER="$APP_USER" ROOT="$APP_ROOT" ENV_FILE="$ENV_FILE" DATA="$DATA_DIR" NODE="$(command -v node)" | install_file "/etc/systemd/system/neuracloud-$s.service" 644; done
  systemctl daemon-reload; systemctl enable neuracloud-api neuracloud-worker >>"$LOG_FILE" 2>&1
}
restart_services() {
  systemctl restart neuracloud-api neuracloud-worker
  wait_http "http://127.0.0.1:$(env_get PORT)/health/ready" 40 || { journalctl -u neuracloud-api -n 25 --no-pager >&2 2>/dev/null || true; return 1; }
}

ssl_block() { printf '    ssl_certificate /etc/letsencrypt/live/%s/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/%s/privkey.pem;\n    ssl_protocols TLSv1.2 TLSv1.3;\n    ssl_session_cache shared:neuracloud:10m;' "$1" "$1"; }
LISTEN_HTTP='    listen 80;' LISTEN_HTTPS='    listen 443 ssl;'
# Banyak VPS mematikan IPv6; Nginx menolak menyala bila diminta memakainya.
if [[ -s /proc/net/if_inet6 ]]; then LISTEN_HTTP+=$'\n    listen [::]:80;' LISTEN_HTTPS+=$'\n    listen [::]:443 ssl;'; fi
site() { install_file "/etc/nginx/sites-available/$1" 644; ln -sfn "/etc/nginx/sites-available/$1" "/etc/nginx/sites-enabled/$1"; }
configure_nginx() { # configure_nginx http|https
  local listen=$LISTEN_HTTP ssl='' scheme=http ws=ws hsts='' names="$SITE_DOMAIN www.$SITE_DOMAIN $PANEL_DOMAIN"
  if [[ $1 == https ]]; then listen=$LISTEN_HTTPS ssl=$(ssl_block "$SITE_DOMAIN") scheme=https ws=wss hsts='add_header Strict-Transport-Security "max-age=31536000" always;'; fi
  render nginx-headers.conf SCHEME=$scheme WS_SCHEME=$ws API_DOMAIN="$API_DOMAIN" HSTS="$hsts" | install_file /etc/nginx/snippets/neuracloud-headers.conf 644
  render nginx-web.conf LISTEN="$listen" SERVER_NAMES="$names" SSL="$ssl" ROOT="$APP_ROOT" | site neuracloud-web.conf
  render nginx-api.conf LISTEN="$listen" API_DOMAIN="$API_DOMAIN" SSL="$ssl" PORT="$(env_get PORT)" | site neuracloud-api.conf
  if [[ $1 == https ]]; then render nginx-redirect.conf LISTEN="$LISTEN_HTTP" SERVER_NAMES="$names $API_DOMAIN" | site neuracloud-redirect.conf; else rm -f /etc/nginx/sites-enabled/neuracloud-redirect.conf; fi
  if [[ -L /etc/nginx/sites-enabled/default ]]; then rm -f /etc/nginx/sites-enabled/default; log "Situs bawaan Nginx dinonaktifkan"; fi
  nginx -t >>"$LOG_FILE" 2>&1 || { nginx -t >&2 || true; die "Konfigurasi Nginx tidak valid. Versi sebelumnya ada di $BACKUP_DIR/files"; }
  systemctl enable nginx >>"$LOG_FILE" 2>&1; systemctl reload-or-restart nginx
  ok "Nginx dikonfigurasi ($1)"
}
decide_ssl() {
  mkdir -p /var/www/letsencrypt
  if [[ -f /etc/letsencrypt/live/$SITE_DOMAIN/fullchain.pem ]]; then USE_SSL=yes; return; fi
  USE_SSL=no; local d
  for d in "$SITE_DOMAIN" "$PANEL_DOMAIN" "$API_DOMAIN"; do domain_ready "$d" || { warn "$d belum mengarah ke $(public_ip). Tambahkan DNS record A, lalu jalankan menu Repair untuk mengaktifkan SSL."; return 0; }; done
  apt_need certbot
  # Nginx sementara khusus tantangan ACME
  render nginx-redirect.conf LISTEN="$LISTEN_HTTP" SERVER_NAMES="$SITE_DOMAIN www.$SITE_DOMAIN $PANEL_DOMAIN $API_DOMAIN" | site neuracloud-redirect.conf
  rm -f /etc/nginx/sites-enabled/neuracloud-web.conf /etc/nginx/sites-enabled/neuracloud-api.conf /etc/nginx/sites-enabled/default
  systemctl reload-or-restart nginx
  local args=(-d "$SITE_DOMAIN" -d "$PANEL_DOMAIN" -d "$API_DOMAIN"); domain_ready "www.$SITE_DOMAIN" && args+=(-d "www.$SITE_DOMAIN")
  if certbot certonly --webroot -w /var/www/letsencrypt --cert-name "$SITE_DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" --deploy-hook 'systemctl reload nginx' "${args[@]}" >>"$LOG_FILE" 2>&1; then USE_SSL=yes; ok "Sertifikat SSL terbit"; else warn "Let's Encrypt gagal menerbitkan sertifikat. Lihat $LOG_FILE. Panel dipasang lewat HTTP dulu."; fi
}

install_phpmyadmin() {
  ask NC_PMA "phpMyAdmin: 1) lewat SSH tunnel saja (disarankan)  2) subdomain  3) tidak dipasang" 1 '^[123]$' "Pilih 1, 2, atau 3."
  [[ $NC_PMA == 3 ]] && { rm -f /etc/nginx/sites-enabled/neuracloud-pma.conf; return 0; }
  echo 'phpmyadmin phpmyadmin/dbconfig-install boolean false' | debconf-set-selections
  echo 'phpmyadmin phpmyadmin/reconfigure-webserver multiselect ' | debconf-set-selections
  apt_need php-fpm php-mysql php-mbstring php-xml phpmyadmin apache2-utils
  local sock; sock=$(find /run/php -name 'php*-fpm.sock' 2>/dev/null | sort -V | tail -n1); [[ -n $sock ]] || sock="/run/php/php$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')-fpm.sock"
  install_file /etc/phpmyadmin/conf.d/neuracloud.php 640 root:www-data <<'PHP'
<?php
// Akun root MySQL tidak boleh masuk lewat web, dan server lain tidak boleh dipilih.
$cfg['Servers'][1]['AllowRoot'] = false;
$cfg['Servers'][1]['AllowNoPassword'] = false;
$cfg['AllowArbitraryServer'] = false;
$cfg['LoginCookieValidity'] = 1800;
PHP
  local pass=''
  if [[ ! -s /etc/nginx/neuracloud-pma.htpasswd ]]; then
    pass=$(openssl rand -base64 18 | tr -d '/+=')
    htpasswd -bcB /etc/nginx/neuracloud-pma.htpasswd neuracloud "$pass" >>"$LOG_FILE" 2>&1 <<<'' || die "htpasswd gagal"
    chown root:www-data /etc/nginx/neuracloud-pma.htpasswd; chmod 640 /etc/nginx/neuracloud-pma.htpasswd
    printf 'Basic auth phpMyAdmin\nuser: neuracloud\npassword: %s\n' "$pass" | install_file "$CONFIG_DIR/phpmyadmin.txt" 600
  fi
  if [[ $NC_PMA == 1 ]]; then
    render nginx-phpmyadmin.conf LISTEN='    listen 127.0.0.1:8081;' PMA_NAME=localhost SSL='' ACCESS='' PHP_SOCKET="$sock" | site neuracloud-pma.conf
    ok "phpMyAdmin: jalankan 'ssh -L 8081:127.0.0.1:8081 user@server' lalu buka http://localhost:8081"
  else
    [[ $USE_SSL == yes ]] || { warn "phpMyAdmin di subdomain memerlukan SSL. Lewati dulu, aktifkan lewat Repair setelah SSL siap."; return 0; }
    ask PMA_DOMAIN "Subdomain phpMyAdmin" "db.$SITE_DOMAIN" "$DOMAIN_RE" "Domain tidak valid."
    ask PMA_ALLOW "IP yang boleh mengakses (pisahkan spasi)" "" '^[0-9a-fA-F.:/ ]+$' "Isi minimal satu alamat IP Anda."
    domain_ready "$PMA_DOMAIN" || { warn "$PMA_DOMAIN belum mengarah ke server ini. phpMyAdmin dilewati."; return 0; }
    render nginx-redirect.conf LISTEN="$LISTEN_HTTP" SERVER_NAMES="$PMA_DOMAIN" | site neuracloud-pma-redirect.conf; systemctl reload nginx
    run "Sertifikat phpMyAdmin" certbot certonly --webroot -w /var/www/letsencrypt --non-interactive --agree-tos -m "$ADMIN_EMAIL" -d "$PMA_DOMAIN"
    local ip acl=''; for ip in $PMA_ALLOW; do acl+="    allow $ip;"$'\n'; done; acl+='    deny all;'
    render nginx-phpmyadmin.conf LISTEN="$LISTEN_HTTPS" PMA_NAME="$PMA_DOMAIN" SSL="$(ssl_block "$PMA_DOMAIN")" ACCESS="$acl" PHP_SOCKET="$sock" | site neuracloud-pma.conf
    ok "phpMyAdmin: https://$PMA_DOMAIN"
  fi
  systemctl enable --now "$(basename "${sock%.sock}")" >>"$LOG_FILE" 2>&1 || true
  nginx -t >>"$LOG_FILE" 2>&1 || die "Konfigurasi phpMyAdmin untuk Nginx tidak valid."
  systemctl reload nginx
  [[ -z $pass ]] || info "Password basic auth tersimpan di $CONFIG_DIR/phpmyadmin.txt. Masuk ke MySQL memakai user 'neuracloud' (password di $ENV_FILE)."
}
panel_questions() {
  load_conf
  ask SITE_DOMAIN "Domain website" neuracloud.web.id "$DOMAIN_RE" "Domain tidak valid."
  ask PANEL_DOMAIN "Domain panel" "panel.$SITE_DOMAIN" "$DOMAIN_RE" "Domain tidak valid."
  ask API_DOMAIN "Domain API" "api.$SITE_DOMAIN" "$DOMAIN_RE" "Domain tidak valid."
  ask ADMIN_EMAIL "Email super admin (juga untuk Let's Encrypt)" "" "$EMAIL_RE" "Email tidak valid."
  local k; for k in SITE_DOMAIN PANEL_DOMAIN API_DOMAIN ADMIN_EMAIL; do set_conf "$k" "${!k}"; done
}
create_admin() {
  [[ $(mysql -Nse "SELECT COUNT(*) FROM neuracloud.users u JOIN neuracloud.roles r ON r.id = u.role_id WHERE r.name = 'super_admin'") == 0 ]] || { ok "Super admin sudah ada"; return 0; }
  ask ADMIN_NAME "Nama super admin" Administrator '^.{2,100}$' "Nama 2-100 karakter."
  ask_secret ADMIN_PASSWORD "Password super admin" 10
  export ADMIN_EMAIL ADMIN_NAME ADMIN_PASSWORD
  run "Membuat super admin" app_cli "$RELEASE" create-admin.js
  unset ADMIN_PASSWORD
}

panel_install() {
  local free; free=$(df --output=avail -m /opt 2>/dev/null | tail -n1 || echo 99999)
  (( free > 4000 )) || die "Ruang disk di /opt kurang dari 4 GB."
  (( $(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo) >= 1800 )) || warn "RAM kurang dari 2 GB. Build frontend dapat gagal; tambahkan swap bila terjadi."
  panel_questions
  apt_need curl ca-certificates gnupg openssl tar lsb-release cron
  install_node; install_mysql; apt_need nginx; install_redis
  decide_ssl; write_env; build_release; migrate_release; create_admin; activate_release; install_services
  if ! restart_services; then die "Backend tidak sehat setelah dinyalakan. Cek: journalctl -u neuracloud-api -n 100"; fi
  if [[ $USE_SSL == yes ]]; then configure_nginx https; else configure_nginx http; fi
  install_phpmyadmin
  firewall_allow 80/tcp 443/tcp
  printf '#!/bin/sh\nexec bash %s/current/installer/backup.sh --quiet\n' "$APP_ROOT" | install_file /etc/cron.daily/neuracloud-backup 755
  sleep 3; echo; app_cli "$APP_ROOT/current" health.js || warn "Ada komponen yang belum sehat."
  local scheme=http; [[ $USE_SSL == yes ]] && scheme=https
  echo; ok "Panel terpasang"
  echo "  Website : $scheme://$SITE_DOMAIN"; echo "  Panel   : $scheme://$PANEL_DOMAIN"; echo "  API     : $scheme://$API_DOMAIN/api"; echo "  Masuk   : $ADMIN_EMAIL"
  echo "  Simpan salinan $ENV_FILE di tempat aman. APP_KEY di dalamnya diperlukan untuk memulihkan backup."
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then require_root; require_os; panel_install; fi
