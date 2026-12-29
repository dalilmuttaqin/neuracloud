const COLORS = { 30: '#7d92ae', 31: '#ff8a98', 32: '#7ee8b8', 33: '#ffd76a', 34: '#8cc4ff', 35: '#d9b3ff', 36: '#79e7f7', 37: '#e7f0fa', 90: '#8da2bd', 91: '#ff9ca8', 92: '#9af2ca', 93: '#ffe28f', 94: '#a8d3ff', 95: '#e6caff', 96: '#a0f0fb', 97: '#ffffff' };

/** Mengubah kode warna ANSI menjadi potongan teks bergaya. Tidak pernah menghasilkan HTML. */
export function parseAnsi(text) {
  const out = [];
  let color = null, bold = false, last = 0;
  // eslint-disable-next-line no-control-regex
  const re = /\u001b\[([0-9;]*)([A-Za-z])/g;
  const add = (t) => t && out.push({ text: t, color, bold });
  for (let m; (m = re.exec(text));) {
    add(text.slice(last, m.index));
    last = re.lastIndex;
    if (m[2] !== 'm') continue;
    const codes = m[1].split(';').map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i];
      if (c === 0) { color = null; bold = false; } else if (c === 1) bold = true; else if (c === 22) bold = false; else if (c === 39) color = null;
      else if (COLORS[c]) color = COLORS[c];
      else if (c === 38 && codes[i + 1] === 2) { const [r, g, b] = codes.slice(i + 2, i + 5); if ([r, g, b].every((v) => v >= 0 && v <= 255)) color = `rgb(${r},${g},${b})`; i += 4; } else if (c === 38 || c === 48) i += codes[i + 1] === 2 ? 4 : 2;
    }
  }
  add(text.slice(last));
  return out;
}
