/**
 * Skrip instalasi yang dijalankan Wings di container sekali pakai (/mnt/server = data server).
 * Nilai versi sudah divalidasi terhadap tabel software_versions; pola di bawah adalah pengaman kedua
 * karena nilainya masuk ke skrip shell.
 */
const UA = 'NeuraCloud-Panel/1.0 (https://neuracloud.web.id)';

const header = (version) => `#!/bin/bash
set -euo pipefail
MC_VERSION='${version}'
fetch() { curl -fsSL --retry 4 --retry-delay 3 --connect-timeout 20 -A '${UA}' "$@"; }
fail() { echo "[NeuraCloud] GAGAL: $1" >&2; exit 1; }
need() { command -v curl >/dev/null && command -v jq >/dev/null || { apt-get update -qq; apt-get install -y -qq curl jq ca-certificates "$@" >/dev/null; }; }
need
mkdir -p /mnt/server && cd /mnt/server
echo "[NeuraCloud] Memasang server Minecraft $MC_VERSION"
`;

const footer = `
[ -s server.jar ] || [ -e unix_args.txt ] || fail 'server.jar tidak ditemukan setelah instalasi'
# EULA disetujui customer pada formulir order.
echo 'eula=true' > eula.txt
[ -f server.properties ] || printf 'motd=Server Minecraft di NeuraCloud\\nmax-players=20\\n' > server.properties
echo '[NeuraCloud] Instalasi selesai'
`;

const bodies = {
  vanilla: `
MANIFEST=$(fetch https://piston-meta.mojang.com/mc/game/version_manifest_v2.json)
URL=$(echo "$MANIFEST" | jq -r --arg v "$MC_VERSION" '.versions[] | select(.id == $v) | .url')
[ -n "$URL" ] || fail 'versi tidak tersedia di Mojang'
META=$(fetch "$URL")
JAR=$(echo "$META" | jq -r '.downloads.server.url // empty')
SHA=$(echo "$META" | jq -r '.downloads.server.sha1 // empty')
[ -n "$JAR" ] || fail 'Mojang tidak menyediakan server untuk versi ini'
fetch -o server.jar.new "$JAR"
echo "$SHA  server.jar.new" | sha1sum -c - || fail 'checksum tidak cocok'
mv server.jar.new server.jar
`,
  paper: `
BUILDS=$(fetch "https://fill.papermc.io/v3/projects/paper/versions/$MC_VERSION/builds")
BUILD=$(echo "$BUILDS" | jq -c '[.[] | select(.channel == "STABLE")][0] // .[0] // empty')
[ -n "$BUILD" ] || fail 'belum ada build Paper untuk versi ini'
JAR=$(echo "$BUILD" | jq -r '.downloads."server:default".url')
SHA=$(echo "$BUILD" | jq -r '.downloads."server:default".checksums.sha256')
fetch -o server.jar.new "$JAR"
echo "$SHA  server.jar.new" | sha256sum -c - || fail 'checksum tidak cocok'
mv server.jar.new server.jar
`,
  purpur: `
META=$(fetch "https://api.purpurmc.org/v2/purpur/$MC_VERSION/latest")
BUILD=$(echo "$META" | jq -r '.build // empty')
MD5=$(echo "$META" | jq -r '.md5 // empty')
[ -n "$BUILD" ] || fail 'belum ada build Purpur untuk versi ini'
fetch -o server.jar.new "https://api.purpurmc.org/v2/purpur/$MC_VERSION/$BUILD/download"
[ -z "$MD5" ] || echo "$MD5  server.jar.new" | md5sum -c - || fail 'checksum tidak cocok'
mv server.jar.new server.jar
`,
  fabric: `
LOADER=$(fetch "https://meta.fabricmc.net/v2/versions/loader/$MC_VERSION" | jq -r '[.[] | select(.loader.stable)][0].loader.version // .[0].loader.version // empty')
INSTALLER=$(fetch https://meta.fabricmc.net/v2/versions/installer | jq -r '[.[] | select(.stable)][0].version // .[0].version')
[ -n "$LOADER" ] || fail 'Fabric belum mendukung versi ini'
fetch -o server.jar.new "https://meta.fabricmc.net/v2/versions/loader/$MC_VERSION/$LOADER/$INSTALLER/server/jar"
mv server.jar.new server.jar
`,
  forge: `
PROMOS=$(fetch https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json)
FORGE=$(echo "$PROMOS" | jq -r --arg v "$MC_VERSION" '.promos[$v + "-recommended"] // .promos[$v + "-latest"] // empty')
[ -n "$FORGE" ] || fail 'Forge belum mendukung versi ini'
FULL="$MC_VERSION-$FORGE"
fetch -o installer.jar "https://maven.minecraftforge.net/net/minecraftforge/forge/$FULL/forge-$FULL-installer.jar"
rm -rf libraries/net/minecraftforge/forge unix_args.txt
java -jar installer.jar --installServer >/tmp/forge.log 2>&1 || { tail -30 /tmp/forge.log; fail 'installer Forge berhenti'; }
rm -f installer.jar installer.jar.log
ARGS=$(find libraries/net/minecraftforge/forge -name unix_args.txt 2>/dev/null | head -n1 || true)
if [ -n "$ARGS" ]; then
  ln -sf "$ARGS" unix_args.txt
else
  JAR=$(find . -maxdepth 1 -name "forge-$FULL*.jar" | head -n1)
  [ -n "$JAR" ] || fail 'jar Forge tidak ditemukan'
  mv "$JAR" server.jar
fi
`,
  spigot: `
apt-get update -qq && apt-get install -y -qq git >/dev/null
mkdir -p /tmp/build && cd /tmp/build
fetch -o BuildTools.jar https://hub.spigotmc.org/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar
echo '[NeuraCloud] Mengompilasi Spigot, proses ini memakan waktu 5-15 menit'
java -Xmx1024M -jar BuildTools.jar --rev "$MC_VERSION" --final-name spigot.jar || fail 'BuildTools gagal mengompilasi versi ini'
cp spigot.jar /mnt/server/server.jar
cd /mnt/server
`,
};

export function installScript(server) {
  const body = bodies[server.software_slug];
  if (!body) throw new Error(`Software ${server.software_slug} tidak memiliki skrip instalasi`);
  if (!/^[0-9A-Za-z._-]{1,32}$/.test(server.mc_version)) throw new Error('Versi Minecraft tidak valid');
  // Image Temurin untuk Java 16 sudah tidak dirawat; Java 17 dapat menjalankan installer versi tersebut.
  const image = server.install_image.replace('{java}', String(server.java_version === 16 ? 17 : server.java_version));
  return { container_image: image, entrypoint: 'bash', script: header(server.mc_version) + body + footer };
}
