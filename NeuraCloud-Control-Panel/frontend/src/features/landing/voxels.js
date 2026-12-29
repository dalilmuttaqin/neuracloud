/**
 * Diorama "pulau server" buatan NeuraCloud: tambang di bawah, ladang di tengah, dan rak server
 * yang sedang dibangun di puncak. Semua balok dihasilkan kode, tanpa aset gim.
 */
const C = { rock: '#5d7799', rock2: '#4b6486', deep: '#34496a', quartz: '#eef5fc', quartz2: '#d5e3f1', soil: '#7a5238', soil2: '#684530', wheat: '#ffcf4a', stalk: '#c9a63a', leaf: '#3fc49a', leaf2: '#2fa983', water: '#35cdf7', chrome: '#c4d3e2', navy: '#14264a', navy2: '#1c3563', wood: '#b98552', lamp: '#ffe28f', crystal: '#4fe9ff' };
const N = 14;
const rnd = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

export function buildIsland() {
  const solid = [], glow = [], leds = [];
  const put = (x, y, z, c, s = 1) => solid.push([x - N / 2 + 0.5, y, z - N / 2 + 0.5, c, s]);
  const lit = (x, y, z, c, s = 1) => glow.push([x - N / 2 + 0.5, y, z - N / 2 + 0.5, c, s]);
  // Badan pulau: tebal di atas lalu mengecil ke bawah. Sisi depan dibuka sebagai rongga tambang.
  const mine = (x, y, z) => y >= -4 && y <= -2 && z >= 8 && x >= 3 && x <= 11 && !(y === -2 && (x === 3 || x === 11));
  const inside = (x, y, z) => { const k = y < -5 ? (-y - 5) * 1.25 + rnd(x, 1, z) * 1.4 : 0; return x >= k && z >= k && x <= N - 1 - k && z <= N - 1 - k && y <= 0 && y >= -9; };
  for (let y = -9; y <= 0; y++) for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) {
    if (!inside(x, y, z) || mine(x, y, z)) continue;
    const open = (a, b, c) => !inside(a, b, c) || mine(a, b, c);
    if (!(open(x + 1, y, z) || open(x, y, z + 1) || open(x, y + 1, z) || open(x - 1, y, z))) continue;
    const r = rnd(x, y, z);
    if (y === 0) { if (z > 7 && x < 8) put(x, y, z, r > 0.5 ? C.soil : C.soil2); else if (x > 7 && z > 7) put(x, y, z, r > 0.4 ? C.leaf : C.leaf2); else put(x, y, z, (x + z) % 2 ? C.quartz : C.quartz2); }
    else if (y < -1 && r > 0.955) lit(x, y, z, r > 0.97 ? C.crystal : '#ffc933');
    else put(x, y, z, y < -5 ? (r > 0.5 ? C.deep : C.rock2) : r > 0.5 ? C.rock : C.rock2);
  }
  // Tambang: penyangga kayu, urat kristal, rel, dan lentera
  for (const x of [4, 7, 10]) { put(x, -3, 13, C.wood, [0.45, 3, 0.45]); }
  put(7, -1.75, 13, C.wood, [7, 0.45, 0.5]);
  for (const [x, y, z] of [[4, -4, 9], [5, -4, 8], [4, -3, 8], [5, -4, 9], [10, -4, 8], [9, -4, 8], [10, -3, 8], [6, -4, 8]]) lit(x, y, z, C.crystal, 0.9);
  lit(5.5, -2.1, 12.8, C.lamp, 0.42); lit(8.5, -2.1, 12.8, C.lamp, 0.42);
  put(9.4, -4.05, 11.6, C.chrome, [1.5, 0.75, 1.1]); lit(9.4, -3.6, 11.6, C.crystal, [1.15, 0.35, 0.8]);
  // Ladang
  for (let x = 1; x < 7; x++) for (let z = 9; z < 13; z++) {
    if (x === 4) { put(x, 0.06, z, C.water); continue; }
    const h = 0.7 + rnd(x, 3, z) * 0.4;
    put(x, 0.5 + h / 2, z, C.stalk, [0.16, h, 0.16]); put(x, 0.5 + h, z, C.wheat, [0.42, 0.55, 0.42]);
  }
  // Pohon
  put(12, 1.6, 9, C.wood, [0.7, 2.4, 0.7]);
  for (let x = 11; x <= 13; x++) for (let z = 8; z <= 10; z++) for (let y = 3; y <= 4; y++) if (!(y === 4 && x !== 12 && z !== 9)) put(x, y, z, rnd(x, y, z) > 0.5 ? C.leaf : C.leaf2);
  // Rak server; rak terakhir masih dibangun
  [[1, 1, 6], [5, 1, 7], [9, 1, 3]].forEach(([x0, z0, h], k) => {
    for (let y = 1; y <= h; y++) for (let x = x0; x < x0 + 3; x++) for (let z = z0; z < z0 + 3; z++) {
      const front = z === z0 + 2, cap = y === h && k < 2;
      if (!front && !cap && x > x0 && x < x0 + 2 && z > z0) continue;
      put(x, y, z, cap ? C.chrome : (x === x0 || x === x0 + 2) && front ? C.chrome : y % 2 ? C.navy : C.navy2);
      if (front && !cap && x === x0 + 1) for (let i = 0; i < 3; i++) leds.push([x - N / 2 + 0.2 + i * 0.3, y, z - N / 2 + 1.03, rnd(x + i, y, z)]);
    }
  });
  put(12.2, 2.9, 4.35, C.wood, [0.28, 4.8, 0.28]); put(8.8, 2.9, 4.35, C.wood, [0.28, 4.8, 0.28]);
  put(10.5, 3.35, 4.35, C.wood, [4.2, 0.3, 1.1]);
  put(12, 0.9, 6, C.navy2, 0.8); put(12, 1.7, 6, C.navy, 0.8); put(11, 0.9, 6, C.chrome, 0.8);
  return { solid, glow, leds };
}
