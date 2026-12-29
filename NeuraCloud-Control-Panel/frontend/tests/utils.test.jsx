import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AreaChart } from '../src/components/Chart.jsx';
import { DataTable, Status } from '../src/components/ui.jsx';
import { parseAnsi } from '../src/features/server/ansi.js';
import { bytes, cores, duration, rupiah } from '../src/utils/format.js';
import { SERVER_STATUS } from '../src/utils/labels.js';
import { MemoryRouter } from 'react-router-dom';

describe('format', () => {
  it('angka dan satuan', () => { expect(rupiah(1250000)).toBe('Rp1.250.000'); expect(bytes(0)).toBe('0 B'); expect(bytes(1536 * 1048576)).toBe('1,5 GB'); expect(cores(150)).toBe('1,5 vCPU'); expect(duration(3_900_000)).toBe('1 jam 5 mnt'); });
});
describe('ANSI console', () => {
  it('mengurai warna dan membuang kode kontrol', () => { expect(parseAnsi('\u001b[1;32mOK\u001b[0m x\u001b[K')).toEqual([{ text: 'OK', color: '#7ee8b8', bold: true }, { text: ' x', color: null, bold: false }]); });
  it('truecolor hanya menerima angka yang sah', () => expect(parseAnsi('\u001b[38;2;1;2;999mx')[0].color).toBeNull());
  it('HTML tetap menjadi teks biasa', () => expect(parseAnsi('<img src=x onerror=alert(1)>')[0].text).toBe('<img src=x onerror=alert(1)>'));
});
describe('komponen', () => {
  it('status tak dikenal tidak membuat halaman gagal', () => { render(<Status map={SERVER_STATUS} value="baru" />); expect(screen.getByText('baru')).toBeTruthy(); });
  it('tabel kosong menampilkan empty state', () => { render(<MemoryRouter><DataTable columns={[]} rows={[]} rowKey={vi.fn()} /></MemoryRouter>); expect(screen.getByText('Belum ada data')).toBeTruthy(); });
  it('grafik menangani data yang belum cukup', () => { render(<AreaChart data={[]} format={String} label="CPU" />); expect(screen.getByText(/belum cukup/)).toBeTruthy(); });
});
