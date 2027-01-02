import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import type { SalesRecord, SalesSection } from '../types';
import { daysInMonth, normalizeExcelDate } from './format';

export interface ParsedSalesBaselineRow {
  rowNum: number;
  date: string;
  departmentSection: SalesSection;
  dailyBudget: number;
  salesLastYear: number;
  salesLastMonth: number;
  actualSales?: number;
  existingId?: string;
  existingActual?: number;
  error?: string;
}

function parseExcelMoney(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const cleaned = String(val)
    .replace(/rp/gi, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(\D|$))/g, '')
    .replace(/,(?=\d{3}(\D|$))/g, '')
    .replace(/,/g, '.')
    .replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function normalizeSalesSection(raw: unknown): SalesSection | null {
  const s = String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!s) return null;
  if (s.includes('bakery') || s.includes('roti') || s.includes('bread') || s === 'bky' || s === 'bk') {
    return 'Bakery';
  }
  if (
    s.includes('hot food') ||
    s.includes('hotfood') ||
    s.includes('hot') ||
    s.includes('hfd') ||
    s === 'hf' ||
    s.includes('siap saji')
  ) {
    return 'Hot Food';
  }
  return null;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nop: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
};

function parseFlexibleSalesDate(val: unknown): string | null {
  const direct = normalizeExcelDate(val);
  if (direct) return direct;
  const s = String(val ?? '').trim().toLowerCase().replace(/,/g, ' ');
  const m = s.match(/^(\d{1,2})[\s\-/]+([a-z]{3,9})[\s\-/]+(\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_NAME_MAP[m[2]];
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    if (month && day >= 1 && day <= 31 && year >= 2000) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return null;
}

function buildEffectiveHeaders(matrix: unknown[][], headerIdx: number): string[] {
  const row = matrix[headerIdx] || [];
  const prevRow = headerIdx > 0 ? matrix[headerIdx - 1] || [] : [];
  const maxCols = Math.max(row.length, prevRow.length);

  // Carry forward merged group headers (e.g. C3:E3 = "BAKERY", F3:H3 = "HOT FOOD")
  const expandedGroup: string[] = [];
  let lastGroup = '';
  for (let c = 0; c < maxCols; c++) {
    const rawGroup = String(prevRow[c] ?? '').trim();
    if (rawGroup) {
      const grpLower = rawGroup.toLowerCase();
      if (
        grpLower.includes('bakery') ||
        grpLower.includes('hot food') ||
        grpLower.includes('hotfood') ||
        grpLower.includes('food service') ||
        grpLower.includes('tanggal')
      ) {
        lastGroup = rawGroup;
      } else {
        lastGroup = '';
      }
    }
    expandedGroup[c] = lastGroup;
  }

  return Array.from({ length: maxCols }, (_, c) => {
    const h = String(row[c] ?? '').trim();
    const g = expandedGroup[c] || '';
    const combined =
      g && !h.toLowerCase().includes('bakery') && !h.toLowerCase().includes('hot food') && !h.toLowerCase().includes('food service')
        ? `${g} ${h}`
        : h;
    return combined.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  });
}

function hasAnyValue(values: unknown[]): boolean {
  return values.some((v) => v !== null && v !== undefined && String(v).trim() !== '');
}

export async function downloadSalesKpiTemplate(
  monthISO: string,
  existingRecords: SalesRecord[] = [],
): Promise<void> {
  const [yStr, mStr] = monthISO.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || new Date().getMonth() + 1;
  const totalDays = daysInMonth(year, month);
  const monthPrefix = `${year}-${String(month).padStart(2, '0')}`;

  const lookup = new Map<string, SalesRecord>();
  existingRecords.forEach((r) => {
    if (r.date.startsWith(monthPrefix)) {
      lookup.set(`${r.date}_${r.departmentSection}`, r);
    }
  });

  const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
    new Date(year, month - 1, 1),
  );

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Service Management System';
  wb.created = new Date();

  const ws = wb.addWorksheet('Target Sales KPI', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 5, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
    },
  });

  const widths = [15, 11, 18, 18, 18, 18, 18, 18, 18, 18, 18];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
  const moneyFmt = '#,##0';

  // Row 1: Title Banner
  ws.mergeCells('A1:K1');
  const title = ws.getCell('A1');
  title.value = `TEMPLATE SALES KPI GABUNGAN (BAKERY & HOT FOOD) — ${monthName.toUpperCase()}`;
  title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFE5C158' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  title.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  // Row 2: Subtitle
  ws.mergeCells('A2:K2');
  const sub = ws.getCell('A2');
  sub.value =
    '1 file ini untuk Bakery & Hot Food sekaligus. Unggah sekali lewat "Impor Excel" maka data otomatis masuk ke masing-masing departemen & dihitung sebagai Food Service.';
  sub.font = { name: 'Calibri', size: 9.5, color: { argb: 'FFE2E8F0' } };
  sub.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  sub.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 20;

  // Row 3: Group headers
  ws.mergeCells('A3:B3');
  const gDate = ws.getCell('A3');
  gDate.value = 'TANGGAL';
  gDate.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  gDate.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  gDate.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells('C3:E3');
  const gBakery = ws.getCell('C3');
  gBakery.value = 'BAKERY';
  gBakery.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF78350F' } };
  gBakery.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  gBakery.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells('F3:H3');
  const gHotFood = ws.getCell('F3');
  gHotFood.value = 'HOT FOOD';
  gHotFood.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF1E3A8A' } };
  gHotFood.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
  gHotFood.alignment = { vertical: 'middle', horizontal: 'center' };

  ws.mergeCells('I3:K3');
  const gFS = ws.getCell('I3');
  gFS.value = 'FOOD SERVICE (OTOMATIS)';
  gFS.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF065F46' } };
  gFS.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
  gFS.alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 1; c <= 11; c++) ws.getCell(3, c).border = thinBorder;
  ws.getRow(3).height = 22;

  // Row 4: Exact import column headers
  const headers = [
    'Tanggal (YYYY-MM-DD)',
    'Hari',
    'Bakery - Budget',
    'Bakery - Tahun Lalu (LY)',
    'Bakery - Bulan Lalu (LM)',
    'Hot Food - Budget',
    'Hot Food - Tahun Lalu (LY)',
    'Hot Food - Bulan Lalu (LM)',
    'Food Service - Budget',
    'Food Service - LY',
    'Food Service - LM',
  ];
  headers.forEach((h, i) => {
    const cell = ws.getCell(4, i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });
  ws.getRow(4).height = 28;

  // Row 5: Hint row
  const hints = [
    'Jangan ubah format',
    'Otomatis',
    'Input angka Rp',
    'Input angka Rp',
    'Input angka Rp',
    'Input angka Rp',
    'Input angka Rp',
    'Input angka Rp',
    'Rumus otomatis',
    'Rumus otomatis',
    'Rumus otomatis',
  ];
  hints.forEach((h, i) => {
    const cell = ws.getCell(5, i + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 8, italic: true, color: { argb: 'FF64748B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });
  ws.getRow(5).height = 16;

  // Data rows: one row per calendar date of selected month
  const firstDataRow = 6;
  for (let d = 1; d <= totalDays; d++) {
    const rowIdx = firstDataRow + d - 1;
    const dateISO = `${monthPrefix}-${String(d).padStart(2, '0')}`;
    const localDate = new Date(year, month - 1, d);
    const dayIdx = localDate.getDay();
    const isWeekend = dayIdx === 0 || dayIdx === 6;
    const dayName = new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(localDate);
    const zebra = isWeekend ? 'FFFEF9C3' : d % 2 === 0 ? 'FFF8FAFC' : 'FFFFFFFF';

    const bk = lookup.get(`${dateISO}_Bakery`);
    const hf = lookup.get(`${dateISO}_Hot Food`);

    const cDate = ws.getCell(rowIdx, 1);
    cDate.value = dateISO;
    cDate.alignment = { vertical: 'middle', horizontal: 'center' };
    cDate.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    cDate.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebra } };
    cDate.border = thinBorder;

    const cDay = ws.getCell(rowIdx, 2);
    cDay.value = dayName;
    cDay.alignment = { vertical: 'middle', horizontal: 'center' };
    cDay.font = {
      name: 'Calibri',
      size: 9.5,
      color: { argb: isWeekend ? 'FFB45309' : 'FF475569' },
      bold: isWeekend,
    };
    cDay.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebra } };
    cDay.border = thinBorder;

    const inputVals: Array<number | null> = [
      bk ? bk.dailyBudget : null,
      bk ? bk.salesLastYear : null,
      bk && typeof bk.salesLastMonth === 'number' ? bk.salesLastMonth : null,
      hf ? hf.dailyBudget : null,
      hf ? hf.salesLastYear : null,
      hf && typeof hf.salesLastMonth === 'number' ? hf.salesLastMonth : null,
    ];
    inputVals.forEach((v, idx) => {
      const cell = ws.getCell(rowIdx, 3 + idx);
      cell.value = v;
      cell.numFmt = moneyFmt;
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF0F172A' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebra } };
      cell.border = thinBorder;
    });

    const autoFormulas = [
      { formula: `C${rowIdx}+F${rowIdx}` },
      { formula: `D${rowIdx}+G${rowIdx}` },
      { formula: `E${rowIdx}+H${rowIdx}` },
    ];
    autoFormulas.forEach((f, idx) => {
      const cell = ws.getCell(rowIdx, 9 + idx);
      cell.value = f;
      cell.numFmt = moneyFmt;
      cell.alignment = { vertical: 'middle', horizontal: 'right' };
      cell.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF065F46' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECFDF5' } };
      cell.border = thinBorder;
    });

    ws.getRow(rowIdx).height = 20;
  }

  // Footer total row
  const lastDataRow = firstDataRow + totalDays - 1;
  const totalRow = lastDataRow + 1;
  ws.mergeCells(totalRow, 1, totalRow, 2);
  const tLbl = ws.getCell(totalRow, 1);
  tLbl.value = `TOTAL ${monthName.toUpperCase()}`;
  tLbl.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
  tLbl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  tLbl.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getCell(totalRow, 1).border = thinBorder;
  ws.getCell(totalRow, 2).border = thinBorder;

  for (let c = 3; c <= 11; c++) {
    const colLetter = String.fromCharCode(64 + c);
    const cell = ws.getCell(totalRow, c);
    cell.value = { formula: `SUM(${colLetter}${firstDataRow}:${colLetter}${lastDataRow})` };
    cell.numFmt = moneyFmt;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'right' };
    cell.border = thinBorder;
  }
  ws.getRow(totalRow).height = 24;

  // Sheet 2: Guide
  const wsGuide = wb.addWorksheet('Panduan');
  wsGuide.getColumn(1).width = 6;
  wsGuide.getColumn(2).width = 88;
  wsGuide.mergeCells('A1:B1');
  const gTitle = wsGuide.getCell('A1');
  gTitle.value = 'PANDUAN IMPOR TARGET SALES KPI';
  gTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFE5C158' } };
  gTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  gTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  wsGuide.getRow(1).height = 26;

  const steps = [
    '1 FILE UNTUK SEMUA DEPARTEMEN: Sheet "Target Sales KPI" memuat kolom Bakery (C–E) dan Hot Food (F–H) sekaligus.',
    'Isi kolom Budget, Tahun Lalu (LY), dan Bulan Lalu (LM) untuk masing-masing departemen dalam Rupiah penuh (tanpa singkatan juta).',
    'Kolom Food Service (I–K) dan baris TOTAL di bagian bawah dihitung otomatis oleh rumus Excel — tidak perlu diubah atau diisi.',
    'Simpan file (.xlsx), lalu klik "Impor Excel" pada menu KPI Penjualan. Satu kali unggah otomatis mengisi data Bakery dan Hot Food ke departemennya masing-masing.',
    'Proses impor TIDAK menghapus nilai Aktual Penjualan Harian yang sudah diinput di aplikasi. Jika salah satu departemen belum diisi, departemen lainnya tetap tersinkronisasi normal.',
  ];
  steps.forEach((text, idx) => {
    const r = wsGuide.getRow(3 + idx);
    r.getCell(1).value = idx + 1;
    r.getCell(1).font = { bold: true };
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    r.getCell(2).value = text;
    r.getCell(2).alignment = { wrapText: true, vertical: 'middle' };
    r.height = 28;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Template_Sales_KPI_Bakery_HotFood_${monthPrefix}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function parseSalesBaselineExcel(
  file: File,
  existingRecords: SalesRecord[],
): Promise<ParsedSalesBaselineRow[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: true });
  const dataSheets = wb.SheetNames.filter((name) => {
    const lower = name.toLowerCase();
    return !lower.includes('panduan') && !lower.includes('guide') && !lower.includes('petunjuk');
  });
  if (dataSheets.length === 0) {
    throw new Error('File Excel tidak memiliki sheet yang dapat dibaca.');
  }

  const existingByKey = new Map<string, SalesRecord>();
  existingRecords.forEach((r) => {
    existingByKey.set(`${r.date}_${r.departmentSection}`, r);
  });

  const parsed: ParsedSalesBaselineRow[] = [];
  const seenKeys = new Set<string>();
  let recognizedAnySheet = false;

  const pushCandidate = (
    rowNum: number,
    date: string,
    dept: SalesSection,
    budget: number,
    ly: number,
    lm: number,
    rawHasData: boolean,
    actualSales?: number,
  ) => {
    if (!rawHasData) return;
    const key = `${date}_${dept}`;
    const existing = existingByKey.get(key);
    let error: string | undefined;
    if (seenKeys.has(key)) {
      error = 'Duplikat tanggal & departemen di dalam file.';
    } else {
      seenKeys.add(key);
    }
    parsed.push({
      rowNum,
      date,
      departmentSection: dept,
      dailyBudget: budget,
      salesLastYear: ly,
      salesLastMonth: lm,
      actualSales,
      existingId: existing?.id,
      existingActual: existing?.salesThisYear,
      error,
    });
  };

  for (const sheetName of dataSheets) {
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true });
    const sheetDeptFallback = normalizeSalesSection(sheetName);

    let headerIdx = -1;
    for (let r = 0; r < Math.min(matrix.length, 15); r++) {
      const row = (matrix[r] || []).map((c) => String(c ?? '').toLowerCase());
      const hasDate = row.some((c) => c.includes('tanggal') || c.includes('date') || c.includes('tgl'));
      const hasBaseline = row.some(
        (c) =>
          c.includes('budget') ||
          c.includes('target') ||
          c.includes('tahun lalu') ||
          c.includes('last year') ||
          c.includes('bulan lalu') ||
          c.includes('last month') ||
          c.includes('actual') ||
          c.includes('aktual'),
      );
      if (hasDate && hasBaseline) {
        headerIdx = r;
        break;
      }
    }

    if (headerIdx === -1) continue;
    recognizedAnySheet = true;

    const headerCells = buildEffectiveHeaders(matrix, headerIdx);
    const dateCol = headerCells.findIndex(
      (c) => c.includes('tanggal') || c.includes('date') || c === 'tgl' || c.endsWith(' tgl'),
    );
    if (dateCol === -1) continue;

    const isBakery = (c: string) => c.includes('bakery') || c.includes('roti') || c.startsWith('bky ') || c.includes(' bky ');
    const isHotFood = (c: string) =>
      c.includes('hot food') || c.includes('hotfood') || c.includes('hfd') || c.startsWith('hf ') || c.includes(' hf ');
    const isBudget = (c: string) => c.includes('budget') || c.includes('target');
    const isLy = (c: string) => c.includes('tahun lalu') || c.includes('last year') || c === 'ly' || c.endsWith(' ly');
    const isLm = (c: string) => c.includes('bulan lalu') || c.includes('last month') || c === 'lm' || c.endsWith(' lm');
    const isActual = (c: string) =>
      c.includes('actual') || c.includes('aktual') || c.includes('realisasi') || c.includes('penjualan hari');

    // Detect side-by-side unified template (Bakery & Hot Food columns on one sheet, ignoring Food Service auto cols)
    const bkBudgetCol = headerCells.findIndex((c) => isBakery(c) && isBudget(c));
    const bkLyCol = headerCells.findIndex((c) => isBakery(c) && isLy(c));
    const bkLmCol = headerCells.findIndex((c) => isBakery(c) && isLm(c));
    const bkActCol = headerCells.findIndex((c) => isBakery(c) && isActual(c));

    const hfBudgetCol = headerCells.findIndex((c) => isHotFood(c) && isBudget(c));
    const hfLyCol = headerCells.findIndex((c) => isHotFood(c) && isLy(c));
    const hfLmCol = headerCells.findIndex((c) => isHotFood(c) && isLm(c));
    const hfActCol = headerCells.findIndex((c) => isHotFood(c) && isActual(c));

    const hasSideBySideBakery = [bkBudgetCol, bkLyCol, bkLmCol, bkActCol].some((idx) => idx !== -1);
    const hasSideBySideHotFood = [hfBudgetCol, hfLyCol, hfLmCol, hfActCol].some((idx) => idx !== -1);

    if (hasSideBySideBakery || hasSideBySideHotFood) {
      for (let r = headerIdx + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        const firstCell = String(row[dateCol] ?? '').trim();
        const firstLower = firstCell.toLowerCase();
        if (!firstCell || firstLower.includes('jangan ubah') || firstLower.includes('contoh')) continue;
        if (firstLower.startsWith('total') || firstLower.startsWith('grand total')) break;

        const dateISO = parseFlexibleSalesDate(row[dateCol]);
        if (!dateISO) continue;

        if (hasSideBySideBakery) {
          const bRaw = bkBudgetCol !== -1 ? row[bkBudgetCol] : '';
          const lyRaw = bkLyCol !== -1 ? row[bkLyCol] : '';
          const lmRaw = bkLmCol !== -1 ? row[bkLmCol] : '';
          const actRaw = bkActCol !== -1 ? row[bkActCol] : '';
          const hasAct = bkActCol !== -1 && hasAnyValue([actRaw]);
          pushCandidate(
            r + 1,
            dateISO,
            'Bakery',
            parseExcelMoney(bRaw),
            parseExcelMoney(lyRaw),
            parseExcelMoney(lmRaw),
            hasAnyValue([bRaw, lyRaw, lmRaw, actRaw]),
            hasAct ? parseExcelMoney(actRaw) : undefined,
          );
        }

        if (hasSideBySideHotFood) {
          const bRaw = hfBudgetCol !== -1 ? row[hfBudgetCol] : '';
          const lyRaw = hfLyCol !== -1 ? row[hfLyCol] : '';
          const lmRaw = hfLmCol !== -1 ? row[hfLmCol] : '';
          const actRaw = hfActCol !== -1 ? row[hfActCol] : '';
          const hasAct = hfActCol !== -1 && hasAnyValue([actRaw]);
          pushCandidate(
            r + 1,
            dateISO,
            'Hot Food',
            parseExcelMoney(bRaw),
            parseExcelMoney(lyRaw),
            parseExcelMoney(lmRaw),
            hasAnyValue([bRaw, lyRaw, lmRaw, actRaw]),
            hasAct ? parseExcelMoney(actRaw) : undefined,
          );
        }
      }
    } else {
      // Vertical flat format OR department-named sheet tab (e.g. sheet "Bakery" / sheet "Hot Food")
      const deptCol = headerCells.findIndex(
        (c) => c.includes('departemen') || c.includes('dept') || c.includes('seksi') || c.includes('section') || c.includes('kategori'),
      );
      const budgetCol = headerCells.findIndex((c) => isBudget(c));
      const lyCol = headerCells.findIndex((c) => isLy(c));
      const lmCol = headerCells.findIndex((c) => isLm(c));
      const actCol = headerCells.findIndex((c) => isActual(c));

      for (let r = headerIdx + 1; r < matrix.length; r++) {
        const row = matrix[r] || [];
        const firstCell = String(row[dateCol] ?? '').trim();
        const firstLower = firstCell.toLowerCase();
        if (!firstCell || firstLower.includes('jangan ubah') || firstLower.includes('contoh')) continue;
        if (firstLower.startsWith('total') || firstLower.startsWith('grand total')) break;

        const dateISO = parseFlexibleSalesDate(row[dateCol]);
        if (!dateISO) continue;
        const dept =
          (deptCol !== -1 ? normalizeSalesSection(row[deptCol]) : null) || sheetDeptFallback;
        if (!dept) {
          parsed.push({
            rowNum: r + 1,
            date: dateISO,
            departmentSection: 'Bakery',
            dailyBudget: 0,
            salesLastYear: 0,
            salesLastMonth: 0,
            error: `Departemen "${String(deptCol !== -1 ? row[deptCol] ?? '-' : sheetName)}" tidak dikenali (gunakan Bakery atau Hot Food).`,
          });
          continue;
        }
        const bRaw = budgetCol !== -1 ? row[budgetCol] : '';
        const lyRaw = lyCol !== -1 ? row[lyCol] : '';
        const lmRaw = lmCol !== -1 ? row[lmCol] : '';
        const actRaw = actCol !== -1 ? row[actCol] : '';
        const hasAct = actCol !== -1 && hasAnyValue([actRaw]);
        pushCandidate(
          r + 1,
          dateISO,
          dept,
          parseExcelMoney(bRaw),
          parseExcelMoney(lyRaw),
          parseExcelMoney(lmRaw),
          hasAnyValue([bRaw, lyRaw, lmRaw, actRaw]),
          hasAct ? parseExcelMoney(actRaw) : undefined,
        );
      }
    }
  }

  if (!recognizedAnySheet) {
    throw new Error('Header template tidak dikenali. Gunakan "Template Excel" resmi dari menu KPI Penjualan.');
  }

  return parsed;
}
