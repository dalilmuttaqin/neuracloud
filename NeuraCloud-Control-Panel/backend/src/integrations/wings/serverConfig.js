import { env } from '../../config/env.js';
import { parseJson } from '../../config/database.js';
import { DEFAULT_STARTUP } from '../../models/server.js';
import { installScript } from './installScripts.js';

const AIKAR = '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1';

export const startupOf = (server) => ({ ...DEFAULT_STARTUP, ...parseJson(server.startup, {}) });

/** Heap disisakan ruang untuk metaspace, thread, dan buffer agar container tidak kena OOM kill. */
export const heapMb = (memory) => Math.max(512, Math.floor(memory - Math.max(256, memory * 0.12)));

export function startupCommand(server) {
  const s = startupOf(server);
  const flags = s.jvmPreset === 'aikar' ? ` ${AIKAR}` : '';
  // Forge 1.17+ dijalankan lewat unix_args.txt, versi lama memakai jar.
  const launch = server.software_slug === 'forge'
    ? '$( [[ ! -f unix_args.txt ]] && printf %s "-jar server.jar" || printf %s "@unix_args.txt" )'
    : '-jar server.jar';
  return `java -Xms128M -Xmx${heapMb(server.memory_mb)}M${flags} -Dterminal.jline=false -Dterminal.ansi=true ${launch} nogui`;
}

/** Struktur yang dibaca Wings lewat GET /api/remote/servers/:uuid */
export function wingsServerPayload(server, allocation) {
  const s = startupOf(server);
  const invocation = startupCommand(server);
  const java = s.javaVersion || server.java_version;
  const port = allocation.port;
  return {
    settings: {
      uuid: server.uuid,
      meta: { name: server.name, description: '' },
      suspended: server.status === 'suspended',
      invocation,
      skip_egg_scripts: false,
      environment: { STARTUP: invocation, SERVER_JARFILE: 'server.jar', MINECRAFT_VERSION: server.mc_version, TZ: env.APP_TIMEZONE },
      labels: { 'id.neuracloud.server': server.short_id },
      allocations: { force_outgoing_ip: false, default: { ip: allocation.ip, port }, mappings: { [allocation.ip]: [port] } },
      build: { memory_limit: server.memory_mb, swap: 0, io_weight: 500, cpu_limit: server.cpu_percent, disk_space: server.disk_mb, threads: '', oom_disabled: false },
      crash_detection_enabled: s.crashDetection !== false,
      mounts: [],
      egg: { id: server.software_uuid, file_denylist: [] },
      container: { image: `ghcr.io/pterodactyl/yolks:java_${java}` },
    },
    process_configuration: {
      startup: { done: [')! For help, type '], user_interaction: [], strip_ansi: false },
      stop: { type: 'command', value: 'stop' },
      configs: [{
        file: 'server.properties',
        parser: 'properties',
        replace: [
          { match: 'server-ip', replace_with: '0.0.0.0' },
          { match: 'server-port', replace_with: String(port) },
          { match: 'query.port', replace_with: String(port) },
        ],
      }],
    },
  };
}

export const wingsInstallPayload = (server) => installScript(server);

/** Isi /etc/pterodactyl/config.yml, dikirim hanya lewat proses enrolment node. */
export function wingsNodeConfig(node, token) {
  return {
    debug: false,
    app_name: env.APP_NAME,
    uuid: node.uuid,
    token_id: node.token_id,
    token,
    api: {
      host: '0.0.0.0',
      port: node.daemon_port,
      ssl: {
        enabled: node.scheme === 'https',
        cert: `/etc/letsencrypt/live/${node.fqdn}/fullchain.pem`,
        key: `/etc/letsencrypt/live/${node.fqdn}/privkey.pem`,
      },
      upload_limit: 1024,
      disable_remote_download: true,
    },
    system: {
      root_directory: '/var/lib/pterodactyl',
      data: '/var/lib/pterodactyl/volumes',
      backup_directory: '/var/lib/pterodactyl/backups',
      sftp: { bind_address: '0.0.0.0', bind_port: node.sftp_port },
    },
    allowed_mounts: [],
    allowed_origins: [new URL(env.API_URL).origin],
    remote: env.API_URL,
  };
}
