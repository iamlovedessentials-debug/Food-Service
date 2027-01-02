import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import type {
  StockOpnameCategory,
  StockOpnameCountEntry,
  StockOpnameFinancial,
  StockOpnameItem,
} from '../types';
import { STOCK_OPNAME_CATEGORIES } from '../types';

export const TAX_MULTIPLIER = 1.1;
export const LOCATION_COLUMN_COUNT = 22;
export const LOCATION_COLUMNS: string[] = Array.from(
  { length: LOCATION_COLUMN_COUNT },
  (_, i) => `Location ${i + 1}`,
);

// Summary 15-column UI structure (with COGS Qty)
export const OPNAME_COLUMNS = [
  'SKU',
  'Inner',
  'Description',
  'Beginning',
  'Transfer In',
  'Transfer Out',
  'PO',
  'Inventory',
  'Qty',
  'Location',
  'Exp Date',
  'Ending Stock',
  'COGS Qty',
  'Cost',
  'Total Cost',
] as const;

// Full 36-column Excel template structure (Location split into 22 separate columns: Location 1..Location 22)
export const OPNAME_TEMPLATE_COLUMNS: string[] = [
  'SKU',
  'Inner',
  'Description',
  'Beginning',
  'Transfer In',
  'Transfer Out',
  'PO',
  'Inventory',
  'Qty',
  ...LOCATION_COLUMNS,
  'Exp Date',
  'Ending Stock',
  'COGS Qty',
  'Cost',
  'Total Cost',
];

export interface OpnameItemMetrics {
  endingStock: number;
  cogsQty: number;
  cogs: number;
  totalCost: number;
}

export function calcStockOpnameMetrics(params: {
  beginning: number;
  transferIn: number;
  transferOut: number;
  po: number;
  inventory?: number;
  qty: number;
  cost: number;
}): OpnameItemMetrics {
  const inventory = Number.isFinite(params.inventory) ? (params.inventory as number) : 0;
  const qty = Number.isFinite(params.qty) && params.qty >= 0 ? params.qty : 0;
  const cost = Number.isFinite(params.cost) && params.cost >= 0 ? params.cost : 0;

  // Automated formulas:
  // Ending Stock = physical counted Qty (consolidated across locations)
  // COGS Qty = Persediaan (Inventory) - Ending Stock
  // COGS (Rp) = COGS Qty * Cost (kept for Financial Report margin calculation)
  // Total Cost = Qty * Cost
  const endingStock = qty;
  const cogsQty = inventory - endingStock;
  const cogs = Math.round(cogsQty * cost);
  const totalCost = Math.round(qty * cost);

  return { endingStock, cogsQty, cogs, totalCost };
}

export interface FinancialMetrics {
  beginningStock: number;
  netSalesAfterTax: number;
  marginValue: number;
  marginPct: number;
}

export function calcFinancialMetrics(params: {
  inventory: number;
  po: number;
  rtv: number;
  transferIn: number;
  interdept: number;
  transferOut: number;
  cogs: number;
  netSalesAfterDiscount: number;
}): FinancialMetrics {
  const n = (v: number) => (Number.isFinite(v) ? v : 0);
  // Beginning Stock = Inventory + PO + Transfer In + Interdept - RTV - Transfer Out
  const beginningStock =
    n(params.inventory) +
    n(params.po) +
    n(params.transferIn) +
    n(params.interdept) -
    n(params.rtv) -
    n(params.transferOut);

  // Net Sales After Tax = Net Sales After Discount / 1.1
  const netSalesAfterTax = Math.round(n(params.netSalesAfterDiscount) / TAX_MULTIPLIER);

  // Margin Value = Net Sales After Tax - COGS
  const marginValue = Math.round(netSalesAfterTax - n(params.cogs));

  // Margin Percentage = (Margin Value / Net Sales After Tax) * 100%
  const marginPct =
    netSalesAfterTax > 0
      ? Math.round((marginValue / netSalesAfterTax) * 10000) / 100
      : 0;

  return { beginningStock, netSalesAfterTax, marginValue, marginPct };
}

export interface ParsedLocationCount {
  location: string;
  qty: number;
}

export interface ParsedOpnameRow {
  rowNo: number;
  sku: string;
  inner: string;
  description: string;
  beginning: number;
  transferIn: number;
  transferOut: number;
  po: number;
  inventory: number;
  qty: number;
  location: string;
  locationCounts?: ParsedLocationCount[];
  expDate?: string;
  cost: number;
}

export interface OpnameValidationError {
  rowNumber: number;
  column: string;
  message: string;
}

export interface OpnameParseResult {
  fileName: string;
  sheetName: string;
  headerRowNumber: number;
  detectedLocationColumns: number;
  validRows: ParsedOpnameRow[];
  errors: OpnameValidationError[];
  missingHeaders: string[];
}

export interface AllDeptOpnameParseResult {
  fileName: string;
  detectedMode: 'multi-sheet' | 'category-column' | 'unknown';
  sheetsRead: string[];
  rowsByCategory: Record<StockOpnameCategory, ParsedOpnameRow[]>;
  errorsByCategory: Record<StockOpnameCategory, OpnameValidationError[]>;
  unmappedErrors: OpnameValidationError[];
  totalValidRows: number;
  totalErrors: number;
}

const HEADER_ALIASES: Record<string, string[]> = {
  category: ['category', 'kategori', 'department', 'departemen', 'dept', 'seksi', 'section', 'divisi'],
  sku: ['sku', 'kode', 'kode sku', 'item code', 'plu', 'barcode', 'code'],
  inner: ['inner', 'pack', 'unit', 'kemasan', 'isi', 'uom', 'satuan'],
  description: ['description', 'deskripsi', 'nama barang', 'nama produk', 'item name', 'produk', 'nama'],
  beginning: ['beginning', 'beginning stock', 'stok awal', 'opening', 'opening stock', 'saldo awal', 'beg'],
  transferIn: ['transfer in', 'trf in', 'tf in', 'transfer masuk', 'mutasi masuk', 'in'],
  transferOut: ['transfer out', 'trf out', 'tf out', 'transfer keluar', 'mutasi keluar', 'out'],
  po: ['po', 'purchase order', 'order', 'pembelian', 'receiving'],
  inventory: ['inventory', 'book stock', 'stok sistem', 'inv', 'persediaan', 'stok buku'],
  qty: ['qty', 'quantity', 'jumlah', 'qty fisik', 'counted qty', 'physical qty', 'hasil hitung', 'total qty'],
  location: ['location', 'lokasi', 'area', 'rak', 'display', 'storage'],
  expDate: ['exp date', 'expired date', 'expiry date', 'exp', 'ed', 'tanggal kadaluarsa', 'kadaluarsa', 'tgl exp'],
  cost: ['cost', 'unit cost', 'harga modal', 'hpp', 'harga satuan', 'biaya', 'modal'],
};

export function normalizeOpnameCategory(raw: unknown): StockOpnameCategory | null {
  const s = String(raw ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!s) return null;
  if (s.includes('bakery') || s.includes('roti') || s.includes('bread') || s.includes('donut') || s === 'bky') {
    return 'Bakery';
  }
  if (s.includes('hot food') || s.includes('hotfood') || s.includes('siap saji') || s.includes('hot') || s === 'hfd') {
    return 'Hot Food';
  }
  if (s.includes('pack') || s.includes('kemas') || s.includes('packaging') || s === 'pk') {
    return 'Pack';
  }
  return null;
}

function normHeader(val: unknown): string {
  return String(val ?? '')
    .toLowerCase()
    .replace(/[_/()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNumberedLocationHeader(normalized: string): boolean {
  const m = normalized.match(/^(location|loc|lokasi|rak|slot)\s*(\d{1,2})$/);
  if (!m) return false;
  const n = Number(m[2]);
  return Number.isInteger(n) && n >= 1 && n <= LOCATION_COLUMN_COUNT;
}

function colLetter(n: number): string {
  let x = n;
  let out = '';
  while (x > 0) {
    const rem = (x - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

function parseExcelNumber(raw: unknown): { ok: boolean; value: number } {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: 0 };
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, value: 0 };
    return { ok: true, value: raw };
  }
  const str = String(raw)
    .trim()
    .replace(/rp/gi, '')
    .replace(/\s+/g, '');
  if (!str || str === '-') return { ok: true, value: 0 };

  // Handle Indonesian/US number separators safely
  let normalized = str;
  const hasComma = str.includes(',');
  const hasDot = str.includes('.');
  if (hasComma && hasDot) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      normalized = str.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = str.split(',');
    normalized = parts.length === 2 && parts[1].length <= 2 ? str.replace(',', '.') : str.replace(/,/g, '');
  } else if (hasDot) {
    const parts = str.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && !str.startsWith('0.'))) {
      normalized = str.replace(/\./g, '');
    }
  }
  const n = Number(normalized);
  if (!Number.isFinite(n)) return { ok: false, value: 0 };
  return { ok: true, value: n };
}

function parseExcelDate(raw: unknown): { ok: boolean; value?: string } {
  if (raw === null || raw === undefined || raw === '') return { ok: true, value: undefined };
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return { ok: true, value: `${y}-${m}-${d}` };
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y >= 2000 && parsed.y <= 2100) {
      return {
        ok: true,
        value: `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`,
      };
    }
  }
  const str = String(raw).trim();
  if (!str || str === '-') return { ok: true, value: undefined };

  // YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const dy = Number(m[3]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31 && y >= 2000 && y <= 2100) {
      return { ok: true, value: `${y}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}` };
    }
    return { ok: false };
  }
  // DD/MM/YYYY or DD-MM-YYYY
  m = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const dy = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31 && y >= 2000 && y <= 2100) {
      return { ok: true, value: `${y}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}` };
    }
    return { ok: false };
  }
  return { ok: false };
}

export async function parseStockOpnameExcel(file: File): Promise<OpnameParseResult> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    return {
      fileName: file.name,
      sheetName: '',
      headerRowNumber: 0,
      detectedLocationColumns: 0,
      validRows: [],
      errors: [{ rowNumber: 0, column: 'File', message: 'Format file harus .xlsx atau .xls.' }],
      missingHeaders: [],
    };
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetName =
    wb.SheetNames.find((n) => n.toLowerCase() !== 'panduan' && !n.toLowerCase().includes('guide')) ||
    wb.SheetNames[0];

  if (!sheetName) {
    return {
      fileName: file.name,
      sheetName: '',
      headerRowNumber: 0,
      detectedLocationColumns: 0,
      validRows: [],
      errors: [{ rowNumber: 0, column: 'Sheet', message: 'Workbook tidak memiliki sheet data.' }],
      missingHeaders: [],
    };
  }

  const ws = wb.Sheets[sheetName];
  const grid: unknown[][] = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  // Detect header row within first 15 rows
  let headerRowIdx = -1;
  let colMap: Record<string, number> = {};
  let locCols: Array<{ colIdx: number; label: string }> = [];

  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const row = grid[r] || [];
    const candidateMap: Record<string, number> = {};
    const candidateLocCols: Array<{ colIdx: number; label: string }> = [];

    row.forEach((cell, cIdx) => {
      const rawLabel = String(cell ?? '').trim();
      const h = normHeader(rawLabel);
      if (!h) return;

      if (isNumberedLocationHeader(h)) {
        candidateLocCols.push({ colIdx: cIdx, label: rawLabel.slice(0, 120) });
        return;
      }

      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (candidateMap[key] !== undefined) continue;
        if (aliases.includes(h)) {
          candidateMap[key] = cIdx;
        }
      }
    });

    if (candidateMap.sku !== undefined && candidateMap.description !== undefined) {
      headerRowIdx = r;
      colMap = candidateMap;

      // Also detect any renamed location columns sitting strictly between Qty and Exp Date
      if (
        candidateMap.qty !== undefined &&
        candidateMap.expDate !== undefined &&
        candidateMap.expDate - candidateMap.qty > 1
      ) {
        const usedCols = new Set(candidateLocCols.map((c) => c.colIdx));
        const betweenCols: Array<{ colIdx: number; label: string }> = [];
        for (let c = candidateMap.qty + 1; c < candidateMap.expDate; c++) {
          const rawLabel = String(row[c] ?? '').trim();
          const h = normHeader(rawLabel);
          // Skip legacy single 'location' column so it keeps working as text location
          if (
            !usedCols.has(c) &&
            c === candidateMap.location &&
            candidateMap.expDate - candidateMap.qty === 2 &&
            HEADER_ALIASES.location.includes(h)
          ) {
            continue;
          }
          const fallbackIdx = c - candidateMap.qty;
          betweenCols.push({
            colIdx: c,
            label: (rawLabel || `Location ${fallbackIdx}`).slice(0, 120),
          });
        }
        // Merge without duplicates and keep sheet order
        const merged = [...candidateLocCols, ...betweenCols];
        const seenIdx = new Set<number>();
        locCols = merged
          .filter((item) => {
            if (seenIdx.has(item.colIdx)) return false;
            seenIdx.add(item.colIdx);
            return true;
          })
          .sort((a, b) => a.colIdx - b.colIdx)
          .slice(0, LOCATION_COLUMN_COUNT);
      } else {
        locCols = candidateLocCols.slice(0, LOCATION_COLUMN_COUNT);
      }
      break;
    }
  }

  if (headerRowIdx === -1) {
    return {
      fileName: file.name,
      sheetName,
      headerRowNumber: 0,
      detectedLocationColumns: 0,
      validRows: [],
      errors: [
        {
          rowNumber: 0,
          column: 'Header',
          message:
            'Header kolom tidak ditemukan. Pastikan menggunakan template Excel (minimal kolom SKU dan Description).',
        },
      ],
      missingHeaders: ['SKU', 'Description'],
    };
  }

  const missingHeaders: string[] = [];
  if (colMap.sku === undefined) missingHeaders.push('SKU');
  if (colMap.description === undefined) missingHeaders.push('Description');
  if (colMap.cost === undefined) missingHeaders.push('Cost');

  const validRows: ParsedOpnameRow[] = [];
  const errors: OpnameValidationError[] = [];
  const seenSkus = new Set<string>();

  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const excelRowNo = r + 1;

    const skuRaw = String(row[colMap.sku] ?? '').trim();
    const descRaw = String(row[colMap.description] ?? '').trim();
    const lowerSku = skuRaw.toLowerCase();
    const lowerDesc = descRaw.toLowerCase();

    // Stop or skip summary/footer/blank rows
    if (!skuRaw && !descRaw) continue;
    if (
      lowerSku === 'total' ||
      lowerSku.startsWith('total ') ||
      lowerDesc.startsWith('total ') ||
      lowerSku === 'grand total' ||
      lowerDesc === 'grand total'
    ) {
      continue;
    }

    const rowErrors: OpnameValidationError[] = [];
    if (!skuRaw) {
      rowErrors.push({ rowNumber: excelRowNo, column: 'SKU', message: 'SKU wajib diisi.' });
    } else if (seenSkus.has(skuRaw.toUpperCase())) {
      rowErrors.push({
        rowNumber: excelRowNo,
        column: 'SKU',
        message: `SKU "${skuRaw}" duplikat dalam file Excel (gunakan 1 baris per SKU).`,
      });
    }
    if (!descRaw) {
      rowErrors.push({
        rowNumber: excelRowNo,
        column: 'Description',
        message: 'Description wajib diisi.',
      });
    }

    const numField = (key: string, label: string, allowNegative = false): number => {
      if (colMap[key] === undefined) return 0;
      const parsed = parseExcelNumber(row[colMap[key]]);
      if (!parsed.ok) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: label,
          message: `Nilai "${row[colMap[key]]}" bukan angka valid.`,
        });
        return 0;
      }
      if (!allowNegative && parsed.value < 0) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: label,
          message: 'Nilai tidak boleh negatif.',
        });
        return 0;
      }
      return parsed.value;
    };

    const beginning = numField('beginning', 'Beginning');
    const transferIn = numField('transferIn', 'Transfer In');
    const transferOut = numField('transferOut', 'Transfer Out');
    const po = numField('po', 'PO');
    const inventory = numField('inventory', 'Inventory');
    let qty = numField('qty', 'Qty');
    const cost = numField('cost', 'Cost');

    // Parse 22 separate location columns (or fewer if customized)
    const locationCounts: ParsedLocationCount[] = [];
    const textLocations: string[] = [];
    let hasNumericLocEntry = false;
    let locQtySum = 0;

    if (locCols.length > 0) {
      for (const lc of locCols) {
        const rawCell = row[lc.colIdx];
        if (rawCell === null || rawCell === undefined || String(rawCell).trim() === '') continue;

        const parsed = parseExcelNumber(rawCell);
        if (parsed.ok) {
          if (parsed.value < 0) {
            rowErrors.push({
              rowNumber: excelRowNo,
              column: lc.label,
              message: 'Nilai lokasi tidak boleh negatif.',
            });
            continue;
          }
          if (parsed.value > 0) {
            hasNumericLocEntry = true;
            locQtySum += parsed.value;
            locationCounts.push({ location: lc.label, qty: parsed.value });
          }
        } else {
          const textVal = String(rawCell).trim().slice(0, 120);
          if (textVal && textVal !== '-') {
            textLocations.push(textVal);
          }
        }
      }
    }

    if (hasNumericLocEntry) {
      // Sync Qty with sum of the 22 location columns (matches Excel =SUM formula)
      qty = locQtySum;
    }

    const combinedLocation =
      locationCounts.length > 0
        ? Array.from(new Set([...locationCounts.map((c) => c.location), ...textLocations]))
            .join(', ')
            .slice(0, 160)
        : textLocations.length > 0
          ? Array.from(new Set(textLocations)).join(', ').slice(0, 160)
          : colMap.location !== undefined
            ? String(row[colMap.location] ?? '').trim().slice(0, 160)
            : '';

    let expDate: string | undefined;
    if (colMap.expDate !== undefined) {
      const parsedDate = parseExcelDate(row[colMap.expDate]);
      if (!parsedDate.ok) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: 'Exp Date',
          message: `Format tanggal "${row[colMap.expDate]}" tidak valid (gunakan YYYY-MM-DD).`,
        });
      } else {
        expDate = parsedDate.value;
      }
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    seenSkus.add(skuRaw.toUpperCase());
    validRows.push({
      rowNo: validRows.length + 1,
      sku: skuRaw.slice(0, 64),
      inner: colMap.inner !== undefined ? String(row[colMap.inner] ?? '').trim().slice(0, 64) : '',
      description: descRaw.slice(0, 200),
      beginning,
      transferIn,
      transferOut,
      po,
      inventory,
      qty,
      location: combinedLocation,
      locationCounts: locationCounts.length > 0 ? locationCounts : undefined,
      expDate,
      cost,
    });
  }

  return {
    fileName: file.name,
    sheetName,
    headerRowNumber: headerRowIdx + 1,
    detectedLocationColumns: locCols.length,
    validRows,
    errors,
    missingHeaders,
  };
}

interface SheetRowWithCategory extends ParsedOpnameRow {
  rowCategory: StockOpnameCategory | null;
  excelRowNo: number;
}

function parseSingleOpnameSheet(
  ws: XLSX.WorkSheet,
  fallbackCategory: StockOpnameCategory | null,
): {
  headerFound: boolean;
  hasCategoryCol: boolean;
  rows: SheetRowWithCategory[];
  errors: OpnameValidationError[];
} {
  const grid: unknown[][] = XLSX.utils.sheet_to_json(ws, {
    header: 1,
    defval: '',
    raw: true,
  });

  let headerRowIdx = -1;
  let colMap: Record<string, number> = {};
  let locCols: Array<{ colIdx: number; label: string }> = [];

  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const row = grid[r] || [];
    const candidateMap: Record<string, number> = {};
    const candidateLocCols: Array<{ colIdx: number; label: string }> = [];

    row.forEach((cell, cIdx) => {
      const rawLabel = String(cell ?? '').trim();
      const h = normHeader(rawLabel);
      if (!h) return;
      if (isNumberedLocationHeader(h)) {
        candidateLocCols.push({ colIdx: cIdx, label: rawLabel.slice(0, 120) });
        return;
      }
      for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
        if (candidateMap[key] !== undefined) continue;
        if (aliases.includes(h)) {
          candidateMap[key] = cIdx;
        }
      }
    });

    if (candidateMap.sku !== undefined && candidateMap.description !== undefined) {
      headerRowIdx = r;
      colMap = candidateMap;

      if (
        candidateMap.qty !== undefined &&
        candidateMap.expDate !== undefined &&
        candidateMap.expDate - candidateMap.qty > 1
      ) {
        const usedCols = new Set(candidateLocCols.map((c) => c.colIdx));
        const betweenCols: Array<{ colIdx: number; label: string }> = [];
        for (let c = candidateMap.qty + 1; c < candidateMap.expDate; c++) {
          const rawLabel = String(row[c] ?? '').trim();
          const h = normHeader(rawLabel);
          if (
            !usedCols.has(c) &&
            c === candidateMap.location &&
            candidateMap.expDate - candidateMap.qty === 2 &&
            HEADER_ALIASES.location.includes(h)
          ) {
            continue;
          }
          betweenCols.push({
            colIdx: c,
            label: (rawLabel || `Location ${c - candidateMap.qty}`).slice(0, 120),
          });
        }
        const merged = [...candidateLocCols, ...betweenCols];
        const seenIdx = new Set<number>();
        locCols = merged
          .filter((item) => {
            if (seenIdx.has(item.colIdx)) return false;
            seenIdx.add(item.colIdx);
            return true;
          })
          .sort((a, b) => a.colIdx - b.colIdx)
          .slice(0, LOCATION_COLUMN_COUNT);
      } else {
        locCols = candidateLocCols.slice(0, LOCATION_COLUMN_COUNT);
      }
      break;
    }
  }

  if (headerRowIdx === -1) {
    return { headerFound: false, hasCategoryCol: false, rows: [], errors: [] };
  }

  const hasCategoryCol = colMap.category !== undefined;
  const rows: SheetRowWithCategory[] = [];
  const errors: OpnameValidationError[] = [];
  const seenKey = new Set<string>();

  for (let r = headerRowIdx + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const excelRowNo = r + 1;
    const skuRaw = String(row[colMap.sku] ?? '').trim();
    const descRaw = String(row[colMap.description] ?? '').trim();
    const lowerSku = skuRaw.toLowerCase();
    const lowerDesc = descRaw.toLowerCase();

    if (!skuRaw && !descRaw) continue;
    if (
      lowerSku === 'total' ||
      lowerSku.startsWith('total ') ||
      lowerDesc.startsWith('total ') ||
      lowerSku === 'grand total' ||
      lowerDesc === 'grand total'
    ) {
      continue;
    }

    const rowErrors: OpnameValidationError[] = [];
    const rowCategory =
      (hasCategoryCol ? normalizeOpnameCategory(row[colMap.category]) : null) || fallbackCategory;

    if (!rowCategory) {
      rowErrors.push({
        rowNumber: excelRowNo,
        column: hasCategoryCol ? 'Category' : 'Sheet',
        message: 'Kategori tidak dikenali (gunakan Bakery, Hot Food, atau Pack).',
      });
    }

    const dupKey = `${rowCategory || 'NONE'}__${skuRaw.toUpperCase()}`;
    if (!skuRaw) {
      rowErrors.push({ rowNumber: excelRowNo, column: 'SKU', message: 'SKU wajib diisi.' });
    } else if (seenKey.has(dupKey)) {
      rowErrors.push({
        rowNumber: excelRowNo,
        column: 'SKU',
        message: `SKU "${skuRaw}" duplikat dalam ${rowCategory || 'sheet ini'}.`,
      });
    }

    if (!descRaw) {
      rowErrors.push({ rowNumber: excelRowNo, column: 'Description', message: 'Description wajib diisi.' });
    }

    const numField = (key: string, label: string): number => {
      if (colMap[key] === undefined) return 0;
      const parsed = parseExcelNumber(row[colMap[key]]);
      if (!parsed.ok) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: label,
          message: `Nilai "${row[colMap[key]]}" bukan angka valid.`,
        });
        return 0;
      }
      if (parsed.value < 0) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: label,
          message: 'Nilai tidak boleh negatif.',
        });
        return 0;
      }
      return parsed.value;
    };

    const beginning = numField('beginning', 'Beginning');
    const transferIn = numField('transferIn', 'Transfer In');
    const transferOut = numField('transferOut', 'Transfer Out');
    const po = numField('po', 'PO');
    const inventory = numField('inventory', 'Inventory');
    let qty = numField('qty', 'Qty');
    const cost = numField('cost', 'Cost');

    const locationCounts: ParsedLocationCount[] = [];
    const textLocations: string[] = [];
    let hasNumericLocEntry = false;
    let locQtySum = 0;

    if (locCols.length > 0) {
      for (const lc of locCols) {
        const rawCell = row[lc.colIdx];
        if (rawCell === null || rawCell === undefined || String(rawCell).trim() === '') continue;
        const parsed = parseExcelNumber(rawCell);
        if (parsed.ok) {
          if (parsed.value < 0) {
            rowErrors.push({
              rowNumber: excelRowNo,
              column: lc.label,
              message: 'Nilai lokasi tidak boleh negatif.',
            });
            continue;
          }
          if (parsed.value > 0) {
            hasNumericLocEntry = true;
            locQtySum += parsed.value;
            locationCounts.push({ location: lc.label, qty: parsed.value });
          }
        } else {
          const textVal = String(rawCell).trim().slice(0, 120);
          if (textVal && textVal !== '-') textLocations.push(textVal);
        }
      }
    }

    if (hasNumericLocEntry) qty = locQtySum;

    const combinedLocation =
      locationCounts.length > 0
        ? Array.from(new Set([...locationCounts.map((c) => c.location), ...textLocations]))
            .join(', ')
            .slice(0, 160)
        : textLocations.length > 0
          ? Array.from(new Set(textLocations)).join(', ').slice(0, 160)
          : colMap.location !== undefined
            ? String(row[colMap.location] ?? '').trim().slice(0, 160)
            : '';

    let expDate: string | undefined;
    if (colMap.expDate !== undefined) {
      const parsedDate = parseExcelDate(row[colMap.expDate]);
      if (!parsedDate.ok) {
        rowErrors.push({
          rowNumber: excelRowNo,
          column: 'Exp Date',
          message: `Format tanggal "${row[colMap.expDate]}" tidak valid (gunakan YYYY-MM-DD).`,
        });
      } else {
        expDate = parsedDate.value;
      }
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }

    seenKey.add(dupKey);
    rows.push({
      rowNo: rows.length + 1,
      sku: skuRaw.slice(0, 64),
      inner: colMap.inner !== undefined ? String(row[colMap.inner] ?? '').trim().slice(0, 64) : '',
      description: descRaw.slice(0, 200),
      beginning,
      transferIn,
      transferOut,
      po,
      inventory,
      qty,
      location: combinedLocation,
      locationCounts: locationCounts.length > 0 ? locationCounts : undefined,
      expDate,
      cost,
      rowCategory,
      excelRowNo,
    });
  }

  return { headerFound: true, hasCategoryCol, rows, errors };
}

export async function parseAllDepartmentsStockOpnameExcel(
  file: File,
): Promise<AllDeptOpnameParseResult> {
  const emptyBuckets = (): Record<StockOpnameCategory, ParsedOpnameRow[]> => ({
    Bakery: [],
    'Hot Food': [],
    Pack: [],
  });
  const emptyErrors = (): Record<StockOpnameCategory, OpnameValidationError[]> => ({
    Bakery: [],
    'Hot Food': [],
    Pack: [],
  });

  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    return {
      fileName: file.name,
      detectedMode: 'unknown',
      sheetsRead: [],
      rowsByCategory: emptyBuckets(),
      errorsByCategory: emptyErrors(),
      unmappedErrors: [{ rowNumber: 0, column: 'File', message: 'Format file harus .xlsx atau .xls.' }],
      totalValidRows: 0,
      totalErrors: 1,
    };
  }

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const dataSheets = wb.SheetNames.filter((n) => {
    const l = n.toLowerCase();
    return !l.includes('panduan') && !l.includes('guide') && !l.includes('petunjuk');
  });

  const rowsByCategory = emptyBuckets();
  const errorsByCategory = emptyErrors();
  const unmappedErrors: OpnameValidationError[] = [];
  const sheetsRead: string[] = [];
  let sawCategoryCol = false;
  let sawDeptSheet = false;

  for (const sheetName of dataSheets) {
    const sheetCat = normalizeOpnameCategory(sheetName);
    const res = parseSingleOpnameSheet(wb.Sheets[sheetName], sheetCat);
    if (!res.headerFound) continue;

    sheetsRead.push(sheetName);
    if (res.hasCategoryCol) sawCategoryCol = true;
    if (sheetCat) sawDeptSheet = true;

    res.rows.forEach((r) => {
      const targetCat = r.rowCategory;
      if (!targetCat) {
        unmappedErrors.push({
          rowNumber: r.excelRowNo,
          column: sheetName,
          message: `SKU "${r.sku}" tidak memiliki departemen valid (Bakery / Hot Food / Pack).`,
        });
        return;
      }
      const { rowCategory: _rc, excelRowNo: _er, ...cleanRow } = r;
      void _rc;
      void _er;
      const bucket = rowsByCategory[targetCat];
      // Prevent duplicate SKU across multiple sheets targeting same category
      if (bucket.some((x) => x.sku.toUpperCase() === cleanRow.sku.toUpperCase())) {
        errorsByCategory[targetCat].push({
          rowNumber: r.excelRowNo,
          column: `SKU (${sheetName})`,
          message: `SKU "${cleanRow.sku}" duplikat di kategori ${targetCat}.`,
        });
        return;
      }
      bucket.push({ ...cleanRow, rowNo: bucket.length + 1 });
    });

    if (sheetCat) {
      errorsByCategory[sheetCat].push(
        ...res.errors.map((e) => ({ ...e, column: `${e.column} (${sheetName})` })),
      );
    } else {
      unmappedErrors.push(
        ...res.errors.map((e) => ({ ...e, column: `${e.column} (${sheetName})` })),
      );
    }
  }

  if (sheetsRead.length === 0) {
    unmappedErrors.push({
      rowNumber: 0,
      column: 'Template',
      message:
        'Tidak ditemukan sheet data yang valid. Gunakan "Template Semua Dept" (sheet Opname Bakery, Opname Hot Food, Opname Pack) atau sertakan kolom Category.',
    });
  }

  const totalValidRows = STOCK_OPNAME_CATEGORIES.reduce(
    (sum, cat) => sum + rowsByCategory[cat].length,
    0,
  );
  const totalErrors =
    unmappedErrors.length +
    STOCK_OPNAME_CATEGORIES.reduce((sum, cat) => sum + errorsByCategory[cat].length, 0);

  return {
    fileName: file.name,
    detectedMode: sawDeptSheet ? 'multi-sheet' : sawCategoryCol ? 'category-column' : 'unknown',
    sheetsRead,
    rowsByCategory,
    errorsByCategory,
    unmappedErrors,
    totalValidRows,
    totalErrors,
  };
}

// --- Shared Excel Styling Helpers ---
const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const MEDIUM_BOTTOM_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF0F172A' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'medium', color: { argb: 'FF0F172A' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const IDR_FMT = '"Rp "#,##0;-"Rp "#,##0;"Rp "0';
const NUM_FMT = '#,##0.##';

async function triggerExcelDownload(wb: ExcelJS.Workbook, fileName: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

const SAMPLE_ROWS_BY_CATEGORY: Record<StockOpnameCategory, Array<ParsedOpnameRow>> = {
  Bakery: [
    {
      rowNo: 1,
      sku: 'BKR-1001',
      inner: '12 pcs/tray',
      description: 'Roti Tawar Gandum',
      beginning: 24,
      transferIn: 6,
      transferOut: 2,
      po: 10,
      inventory: 38,
      qty: 18,
      location: 'Location 1, Location 2',
      locationCounts: [
        { location: 'Location 1', qty: 12 },
        { location: 'Location 2', qty: 6 },
      ],
      expDate: '2026-12-31',
      cost: 14500,
    },
    {
      rowNo: 2,
      sku: 'BKR-1002',
      inner: '6 pcs/box',
      description: 'Butter Croissant',
      beginning: 30,
      transferIn: 5,
      transferOut: 0,
      po: 15,
      inventory: 50,
      qty: 22,
      location: 'Location 1, Location 3',
      locationCounts: [
        { location: 'Location 1', qty: 14 },
        { location: 'Location 3', qty: 8 },
      ],
      expDate: '2026-12-31',
      cost: 9800,
    },
    {
      rowNo: 3,
      sku: 'BKR-1003',
      inner: '12 pcs/box',
      description: 'Donat Glaze Classic',
      beginning: 40,
      transferIn: 10,
      transferOut: 4,
      po: 20,
      inventory: 66,
      qty: 30,
      location: 'Location 1, Location 2, Location 4',
      locationCounts: [
        { location: 'Location 1', qty: 15 },
        { location: 'Location 2', qty: 10 },
        { location: 'Location 4', qty: 5 },
      ],
      expDate: '2026-12-31',
      cost: 6500,
    },
  ],
  'Hot Food': [
    {
      rowNo: 1,
      sku: 'HFD-2001',
      inner: '1 kg/pack',
      description: 'Ayam Panggang Rosemary',
      beginning: 18,
      transferIn: 4,
      transferOut: 1,
      po: 12,
      inventory: 33,
      qty: 14,
      location: 'Location 1, Location 2',
      locationCounts: [
        { location: 'Location 1', qty: 9 },
        { location: 'Location 2', qty: 5 },
      ],
      expDate: '2026-12-31',
      cost: 48000,
    },
    {
      rowNo: 2,
      sku: 'HFD-2002',
      inner: '10 pcs/pack',
      description: 'Chicken Katsu Bento',
      beginning: 25,
      transferIn: 5,
      transferOut: 2,
      po: 15,
      inventory: 43,
      qty: 19,
      location: 'Location 1, Location 5',
      locationCounts: [
        { location: 'Location 1', qty: 12 },
        { location: 'Location 5', qty: 7 },
      ],
      expDate: '2026-12-31',
      cost: 22500,
    },
  ],
  Pack: [
    {
      rowNo: 1,
      sku: 'PCK-3001',
      inner: '50 pcs/pack',
      description: 'Box Pastry Window M',
      beginning: 20,
      transferIn: 2,
      transferOut: 1,
      po: 10,
      inventory: 31,
      qty: 24,
      location: 'Location 1, Location 6',
      locationCounts: [
        { location: 'Location 1', qty: 16 },
        { location: 'Location 6', qty: 8 },
      ],
      expDate: '',
      cost: 35000,
    },
    {
      rowNo: 2,
      sku: 'PCK-3002',
      inner: '100 pcs/pack',
      description: 'Paper Bag Kraft Large',
      beginning: 15,
      transferIn: 3,
      transferOut: 0,
      po: 8,
      inventory: 26,
      qty: 20,
      location: 'Location 1',
      locationCounts: [{ location: 'Location 1', qty: 20 }],
      expDate: '',
      cost: 42000,
    },
  ],
};

// Shared sheet builder for single-department and all-departments Stock Opname templates
function buildOpnameTemplateSheet(wb: ExcelJS.Workbook, category: StockOpnameCategory) {
  const totalCols = OPNAME_TEMPLATE_COLUMNS.length; // 36 (A..AJ)
  const firstLocCol = 10; // J
  const lastLocCol = firstLocCol + LOCATION_COLUMN_COUNT - 1; // 31 (AE)
  const expCol = lastLocCol + 1; // 32 (AF)
  const endCol = expCol + 1; // 33 (AG)
  const cogsQtyCol = endCol + 1; // 34 (AH)
  const costCol = cogsQtyCol + 1; // 35 (AI)
  const totalCostCol = costCol + 1; // 36 (AJ)

  const lastLetter = colLetter(totalCols);
  const firstLocLetter = colLetter(firstLocCol); // J
  const lastLocLetter = colLetter(lastLocCol); // AE
  const invLetter = colLetter(8); // H
  const qtyLetter = colLetter(9); // I
  const endLetter = colLetter(endCol); // AG
  const costLetter = colLetter(costCol); // AI

  const sheetTitle = `Opname ${category}`;
  const ws = wb.addWorksheet(sheetTitle, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 5 }],
  });

  // Banner
  ws.mergeCells(`A1:${lastLetter}1`);
  const t = ws.getCell('A1');
  t.value = `TEMPLATE STOCK OPNAME — ${category.toUpperCase()} (22 KOLOM LOKASI)`;
  t.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFE5C158' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  t.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${lastLetter}2`);
  const s = ws.getCell('A2');
  s.value =
    'Isi jumlah fisik per lokasi di kolom Location 1 – Location 22 (header boleh diganti nama lokasi asli) & Exp Date. Qty, Ending Stock, COGS Qty (= Persediaan − Ending Stock), dan Total Cost dihitung otomatis oleh rumus.';
  s.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFE2E8F0' } };
  s.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  s.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 20;

  ws.getRow(3).height = 8;

  // Legend row (Row 4)
  ws.mergeCells(4, 1, 4, 8);
  const l1 = ws.getCell(4, 1);
  l1.value = 'DATA MASTER / MUTASI (Diimpor dari Excel)';
  l1.font = { size: 9, bold: true, color: { argb: 'FF0F172A' } };
  l1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  l1.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getCell(4, 9).value = 'AUTO SUM';
  ws.getCell(4, 9).font = { size: 8.5, bold: true, color: { argb: 'FF0C4A6E' } };
  ws.getCell(4, 9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
  ws.getCell(4, 9).alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(4, firstLocCol, 4, expCol);
  const l2 = ws.getCell(4, firstLocCol);
  l2.value = 'INPUT OPNAME — 22 KOLOM LOKASI TERPISAH (Location 1 – Location 22) & EXP DATE';
  l2.font = { size: 9, bold: true, color: { argb: 'FF78350F' } };
  l2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
  l2.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.mergeCells(4, endCol, 4, totalCostCol);
  const l3 = ws.getCell(4, endCol);
  l3.value = 'OTOMATIS / RUMUS & HARGA';
  l3.font = { size: 9, bold: true, color: { argb: 'FF0C4A6E' } };
  l3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0F2FE' } };
  l3.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(4).height = 20;

  // Header row (Row 5)
  const hdr = ws.getRow(5);
  OPNAME_TEMPLATE_COLUMNS.forEach((colName, idx) => {
    const colNum = idx + 1;
    const c = hdr.getCell(colNum);
    c.value = colName;
    const isEditable = colNum >= firstLocCol && colNum <= expCol;
    const isFormula = colNum === 9 || colNum === endCol || colNum === cogsQtyCol || colNum === totalCostCol;
    c.font = {
      name: 'Calibri',
      size: 9.5,
      bold: true,
      color: { argb: isEditable ? 'FF78350F' : isFormula ? 'FF0C4A6E' : 'FFFFFFFF' },
    };
    c.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isEditable ? 'FFFDE68A' : isFormula ? 'FFBAE6FD' : 'FF0F172A' },
    };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = THIN_BORDER;
  });
  hdr.height = 28;

  // Set widths for all 36 columns
  [14, 14, 30, 11, 11, 11, 10, 12, 11].forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });
  for (let c = firstLocCol; c <= lastLocCol; c++) {
    ws.getColumn(c).width = 11.5;
  }
  ws.getColumn(expCol).width = 13.5;
  ws.getColumn(endCol).width = 13;
  ws.getColumn(cogsQtyCol).width = 12;
  ws.getColumn(costCol).width = 15;
  ws.getColumn(totalCostCol).width = 17;

  // Sample rows with live formulas across 22 location columns
  const samples = SAMPLE_ROWS_BY_CATEGORY[category];
  samples.forEach((row, i) => {
    const rIdx = 6 + i;
    const r = ws.getRow(rIdx);
    r.getCell(1).value = row.sku;
    r.getCell(2).value = row.inner;
    r.getCell(3).value = row.description;
    r.getCell(4).value = row.beginning;
    r.getCell(5).value = row.transferIn;
    r.getCell(6).value = row.transferOut;
    r.getCell(7).value = row.po;
    r.getCell(8).value = row.inventory;
    // Qty = SUM of Location 1..Location 22
    r.getCell(9).value = { formula: `SUM(${firstLocLetter}${rIdx}:${lastLocLetter}${rIdx})` };

    // Populate matching sample counts into the 22 separate location columns
    (row.locationCounts || []).forEach((lc) => {
      const locIdx = LOCATION_COLUMNS.findIndex((name) => name.toLowerCase() === lc.location.toLowerCase());
      if (locIdx >= 0) {
        r.getCell(firstLocCol + locIdx).value = lc.qty;
      }
    });

    r.getCell(expCol).value = row.expDate || '';
    r.getCell(endCol).value = { formula: `${qtyLetter}${rIdx}` }; // Ending Stock = Qty
    r.getCell(cogsQtyCol).value = { formula: `${invLetter}${rIdx}-${endLetter}${rIdx}` }; // COGS Qty = Persediaan (Inventory) - Ending Stock
    r.getCell(costCol).value = row.cost;
    r.getCell(totalCostCol).value = { formula: `${qtyLetter}${rIdx}*${costLetter}${rIdx}` }; // Total Cost

    for (let col = 1; col <= totalCols; col++) {
      const cell = r.getCell(col);
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (col >= firstLocCol && col <= expCol) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      } else if (col === 9 || col === endCol || col === cogsQtyCol) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F9FF' } };
      } else if (i % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }

      if (col === costCol || col === totalCostCol) {
        cell.numFmt = IDR_FMT;
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (
        (col >= 4 && col <= lastLocCol) ||
        col === endCol ||
        col === cogsQtyCol
      ) {
        cell.numFmt = NUM_FMT;
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (col === 1 || col === 2 || col === expCol) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }
    r.height = 20;
  });

  // Totals Row
  const totalRowIdx = 6 + samples.length;
  const tr = ws.getRow(totalRowIdx);
  ws.mergeCells(totalRowIdx, 1, totalRowIdx, 3);
  tr.getCell(1).value = 'TOTAL';
  tr.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };

  for (let col = 4; col <= totalCols; col++) {
    if (col === expCol || col === costCol) continue;
    const l = colLetter(col);
    const c = tr.getCell(col);
    c.value = { formula: `SUM(${l}6:${l}${totalRowIdx - 1})` };
    c.numFmt = col === totalCostCol ? IDR_FMT : NUM_FMT;
    c.alignment = { horizontal: 'right', vertical: 'middle' };
  }
  for (let col = 1; col <= totalCols; col++) {
    const cell = tr.getCell(col);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
    cell.border = MEDIUM_BOTTOM_BORDER;
  }
  tr.height = 24;

  return ws;
}

function appendOpnameGuideSheet(wb: ExcelJS.Workbook, modeLabel: string) {
  const guide = wb.addWorksheet('Panduan');
  guide.getColumn(1).width = 26;
  guide.getColumn(2).width = 74;
  guide.mergeCells('A1:B1');
  const gt = guide.getCell('A1');
  gt.value = 'PANDUAN PENGISIAN TEMPLATE STOCK OPNAME';
  gt.font = { size: 13, bold: true, color: { argb: 'FFE5C158' } };
  gt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  gt.alignment = { horizontal: 'center', vertical: 'middle' };
  guide.getRow(1).height = 26;

  const instructions: Array<[string, string]> = [
    ['Kolom Wajib', 'SKU, Description, dan Cost wajib diisi dengan benar.'],
    [
      '22 Kolom Lokasi Terpisah',
      'Kolom Location dibagi menjadi 22 kolom terpisah (Location 1 s/d Location 22). Isi angka jumlah fisik di masing-masing kolom lokasi. Anda juga dapat mengganti nama header Location 1..22 dengan nama lokasi asli toko—sistem otomatis membacanya saat diunggah.',
    ],
    ['Baris Contoh', 'Hapus atau ganti baris contoh sebelum mengunggah data asli.'],
    ['Format Exp Date', 'Gunakan format YYYY-MM-DD (contoh: 2026-12-31) atau kosongkan bila tidak berlaku.'],
    [
      'Rumus Otomatis',
      'Qty = SUM(Location 1 : Location 22) | Ending Stock = Qty | COGS Qty = Inventory (Persediaan) − Ending Stock | Total Cost = Qty × Cost.',
    ],
    [
      'Input Mobile / Multi-Lokasi',
      'Setelah diunggah, karyawan juga dapat memakai pop-up Stock Opname di HP untuk mengisi Qty, Location, dan Exp Date. Semua lokasi otomatis digabungkan.',
    ],
    ['Cakupan Departemen', modeLabel],
  ];
  instructions.forEach(([k, v], i) => {
    const r = guide.getRow(3 + i);
    r.getCell(1).value = k;
    r.getCell(1).font = { bold: true };
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    r.getCell(2).value = v;
    r.getCell(2).alignment = { wrapText: true, vertical: 'middle' };
    r.getCell(1).border = THIN_BORDER;
    r.getCell(2).border = THIN_BORDER;
    r.height = 28;
  });
}

// --- 1a. Downloadable Single-Category Template ---
export async function downloadStockOpnameTemplate(category: StockOpnameCategory) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Service Management System';
  wb.created = new Date();
  buildOpnameTemplateSheet(wb, category);
  appendOpnameGuideSheet(
    wb,
    `Template ini khusus kategori ${category}. Untuk mengunggah semua departemen sekaligus, gunakan tombol "Template Semua Dept".`,
  );
  const safeCat = category.replace(/\s+/g, '_');
  await triggerExcelDownload(wb, `Template_Stock_Opname_${safeCat}.xlsx`);
}

// --- 1b. Downloadable Unified All-Departments Template (Bakery, Hot Food, Pack in 1 file) ---
export async function downloadAllDepartmentsOpnameTemplate() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Service Management System';
  wb.created = new Date();
  STOCK_OPNAME_CATEGORIES.forEach((cat) => {
    buildOpnameTemplateSheet(wb, cat);
  });
  appendOpnameGuideSheet(
    wb,
    'File ini berisi 3 sheet departemen (Opname Bakery, Opname Hot Food, Opname Pack). Cukup isi lalu unggah 1 file ini lewat tombol "Upload Semua Dept" untuk mengisi seluruh departemen sekaligus.',
  );
  await triggerExcelDownload(wb, 'Template_Stock_Opname_Semua_Departemen.xlsx');
}

// Map all distinct locations present in exported countEntries/items onto the 22 location columns
function buildExportLocationSlots(
  items: StockOpnameItem[],
  countEntries: StockOpnameCountEntry[],
): { slotHeaders: string[]; locationToSlot: Map<string, number> } {
  const slotHeaders = [...LOCATION_COLUMNS];
  const locationToSlot = new Map<string, number>();
  const usedSlots = new Set<number>();

  // 1. Collect all unique location labels in this export
  const customLocations: string[] = [];
  const seenLower = new Set<string>();
  const registerLoc = (raw: string) => {
    const loc = raw.trim();
    if (!loc) return;
    const key = loc.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);

    const m = key.match(/^(location|loc|lokasi)\s*(\d{1,2})$/);
    if (m) {
      const idx = Number(m[2]) - 1;
      if (idx >= 0 && idx < LOCATION_COLUMN_COUNT) {
        locationToSlot.set(key, idx);
        usedSlots.add(idx);
        return;
      }
    }
    customLocations.push(loc);
  };

  countEntries.forEach((e) => registerLoc(e.location));
  items.forEach((it) => {
    if (!countEntries.some((e) => e.itemId === it.id) && it.location) {
      const firstLoc = it.location.split(',')[0] || '';
      registerLoc(firstLoc);
    }
  });

  // 2. Assign custom location names (e.g. "Display Bakery", "Chiller") into free slots
  let nextFree = 0;
  for (const loc of customLocations) {
    while (nextFree < LOCATION_COLUMN_COUNT && usedSlots.has(nextFree)) {
      nextFree++;
    }
    if (nextFree >= LOCATION_COLUMN_COUNT) break;
    slotHeaders[nextFree] = loc;
    locationToSlot.set(loc.toLowerCase(), nextFree);
    usedSlots.add(nextFree);
    nextFree++;
  }

  return { slotHeaders, locationToSlot };
}

// --- 2. Export Category or Consolidated Multi-Sheet Workbook (with 22 Location Columns & COGS Qty) ---
export async function exportStockOpnameExcel(params: {
  title: string;
  fileName: string;
  items: StockOpnameItem[];
  countEntries: StockOpnameCountEntry[];
  financials: StockOpnameFinancial[];
  periodMonth: string;
  includeCategoryCol?: boolean;
  filterSummary?: string;
}) {
  const {
    title,
    fileName,
    items,
    countEntries,
    financials,
    periodMonth,
    includeCategoryCol = true,
    filterSummary = 'Semua Data',
  } = params;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Service Management System';
  wb.created = new Date();

  const { slotHeaders, locationToSlot } = buildExportLocationSlots(items, countEntries);
  const extraCols = includeCategoryCol ? 2 : 0; // Category + Opname Date
  const totalCols = OPNAME_TEMPLATE_COLUMNS.length + extraCols;

  const firstLocCol = extraCols + 10;
  const lastLocCol = firstLocCol + LOCATION_COLUMN_COUNT - 1;
  const expCol = lastLocCol + 1;
  const endCol = expCol + 1;
  const cogsQtyCol = endCol + 1;
  const costCol = cogsQtyCol + 1;
  const totalCostCol = costCol + 1;

  const ws = wb.addWorksheet('Stock Opname', {
    views: [{ state: 'frozen', xSplit: extraCols + 3, ySplit: 6 }],
  });

  // Title banner
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFE5C158' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  ws.mergeCells(2, 1, 2, totalCols);
  const subCell = ws.getCell(2, 1);
  subCell.value = `Filter: ${filterSummary}  ·  Diekspor: ${new Date().toLocaleString('id-ID')}  ·  Total SKU: ${items.length}`;
  subCell.font = { name: 'Calibri', size: 9.5, color: { argb: 'FFE2E8F0' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 20;

  // Quick KPI strip on row 3
  const totalQty = items.reduce((s, x) => s + x.qty, 0);
  const totalCost = items.reduce((s, x) => s + x.totalCost, 0);
  const totalCogsQty = items.reduce((s, x) => s + (x.inventory - x.endingStock), 0);
  ws.getRow(3).values = [
    'Total SKU',
    items.length,
    '',
    'Total Qty / Ending Stock',
    totalQty,
    '',
    'Total Cost',
    totalCost,
    '',
    'Total COGS Qty',
    totalCogsQty,
  ];
  ws.getCell(3, 5).numFmt = NUM_FMT;
  ws.getCell(3, 8).numFmt = IDR_FMT;
  ws.getCell(3, 11).numFmt = NUM_FMT;
  ws.getRow(3).height = 20;
  for (let c = 1; c <= totalCols; c++) {
    const cell = ws.getCell(3, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.font = { name: 'Calibri', size: 9.5, bold: [1, 2, 4, 5, 7, 8, 10, 11].includes(c) };
  }
  ws.getRow(4).height = 6;
  ws.getRow(5).height = 6;

  // Column widths
  const baseWidths = includeCategoryCol ? [12, 12] : [];
  const prefixWidths = [14, 13, 30, 11, 11, 11, 10, 12, 11];
  const locWidths = Array.from({ length: LOCATION_COLUMN_COUNT }, () => 12);
  const tailWidths = [13, 13, 12, 15, 17];
  [...baseWidths, ...prefixWidths, ...locWidths, ...tailWidths].forEach((w, idx) => {
    ws.getColumn(idx + 1).width = w;
  });

  // Header row (Row 6)
  const headers = [
    ...(includeCategoryCol ? ['Category', 'Opname Date'] : []),
    'SKU',
    'Inner',
    'Description',
    'Beginning',
    'Transfer In',
    'Transfer Out',
    'PO',
    'Inventory',
    'Qty',
    ...slotHeaders,
    'Exp Date',
    'Ending Stock',
    'COGS Qty',
    'Cost',
    'Total Cost',
  ];
  const hdr = ws.getRow(6);
  headers.forEach((h, idx) => {
    const colNum = idx + 1;
    const c = hdr.getCell(colNum);
    const isEditable = colNum >= firstLocCol && colNum <= expCol;
    const isFormula =
      colNum === extraCols + 9 || colNum === endCol || colNum === cogsQtyCol || colNum === totalCostCol;
    c.value = h;
    c.font = {
      name: 'Calibri',
      size: 9.5,
      bold: true,
      color: { argb: isEditable ? 'FF78350F' : isFormula ? 'FF0C4A6E' : 'FFFFFFFF' },
    };
    c.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: isEditable ? 'FFFDE68A' : isFormula ? 'FFBAE6FD' : 'FF0F172A' },
    };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = THIN_BORDER;
  });
  hdr.height = 28;

  // Group count entries by itemId for fast lookup
  const entriesByItem = new Map<string, StockOpnameCountEntry[]>();
  countEntries.forEach((e) => {
    const list = entriesByItem.get(e.itemId) || [];
    list.push(e);
    entriesByItem.set(e.itemId, list);
  });

  const cInv = colLetter(extraCols + 8);
  const cQty = colLetter(extraCols + 9);
  const cFirstLoc = colLetter(firstLocCol);
  const cLastLoc = colLetter(lastLocCol);
  const cEnd = colLetter(endCol);
  const cCost = colLetter(costCol);

  // Data rows
  const firstDataRow = 7;
  items.forEach((it, idx) => {
    const rIdx = firstDataRow + idx;
    const r = ws.getRow(rIdx);
    let col = 1;
    if (includeCategoryCol) {
      r.getCell(col++).value = it.category;
      r.getCell(col++).value = it.opnameDate;
    }
    r.getCell(col++).value = it.sku;
    r.getCell(col++).value = it.inner || '';
    r.getCell(col++).value = it.description;
    r.getCell(col++).value = it.beginning;
    r.getCell(col++).value = it.transferIn;
    r.getCell(col++).value = it.transferOut;
    r.getCell(col++).value = it.po;
    r.getCell(col++).value = it.inventory;

    const itemEntries = entriesByItem.get(it.id) || [];
    const slotTotals = new Array<number>(LOCATION_COLUMN_COUNT).fill(0);
    if (itemEntries.length > 0) {
      itemEntries.forEach((entry) => {
        const sIdx = locationToSlot.get(entry.location.trim().toLowerCase());
        if (sIdx !== undefined && sIdx >= 0 && sIdx < LOCATION_COLUMN_COUNT) {
          slotTotals[sIdx] += Number.isFinite(entry.qty) ? entry.qty : 0;
        }
      });
    } else if (it.qty > 0) {
      const firstLoc = (it.location || '').split(',')[0].trim().toLowerCase();
      const sIdx = firstLoc ? locationToSlot.get(firstLoc) : undefined;
      slotTotals[sIdx !== undefined ? sIdx : 0] = it.qty;
    }

    const slotSum = slotTotals.reduce((a, b) => a + b, 0);
    // Keep Qty as live SUM across the 22 location columns if quantities fit within those slots
    if (slotSum > 0 || it.qty === 0) {
      r.getCell(extraCols + 9).value = { formula: `SUM(${cFirstLoc}${rIdx}:${cLastLoc}${rIdx})` };
    } else {
      r.getCell(extraCols + 9).value = it.qty;
    }

    for (let s = 0; s < LOCATION_COLUMN_COUNT; s++) {
      if (slotTotals[s] > 0) {
        r.getCell(firstLocCol + s).value = slotTotals[s];
      }
    }

    r.getCell(expCol).value = it.expDate || '';
    r.getCell(endCol).value = { formula: `${cQty}${rIdx}` }; // Ending Stock
    r.getCell(cogsQtyCol).value = { formula: `${cInv}${rIdx}-${cEnd}${rIdx}` }; // COGS Qty = Persediaan - Ending Stock
    r.getCell(costCol).value = it.cost;
    r.getCell(totalCostCol).value = { formula: `${cQty}${rIdx}*${cCost}${rIdx}` }; // Total Cost

    for (let c = 1; c <= totalCols; c++) {
      const cell = r.getCell(c);
      cell.border = THIN_BORDER;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      if (c >= firstLocCol && c <= expCol) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
      } else if (c === extraCols + 9 || c === endCol || c === cogsQtyCol) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F9FF' } };
      } else if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }

      if (c === costCol || c === totalCostCol) {
        cell.numFmt = IDR_FMT;
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (
        (c >= extraCols + 4 && c <= lastLocCol) ||
        c === endCol ||
        c === cogsQtyCol
      ) {
        cell.numFmt = NUM_FMT;
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else if (c <= extraCols + 2 || c === expCol) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }
    r.height = 19;
  });

  // Footer totals row
  const lastDataRow = firstDataRow + items.length - 1;
  if (items.length > 0) {
    const tr = ws.getRow(lastDataRow + 1);
    ws.mergeCells(lastDataRow + 1, 1, lastDataRow + 1, extraCols + 3);
    tr.getCell(1).value = `TOTAL KESELURUHAN (${items.length} SKU)`;
    tr.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };

    for (let c = extraCols + 4; c <= totalCols; c++) {
      if (c === expCol || c === costCol) continue;
      const l = colLetter(c);
      const cell = tr.getCell(c);
      cell.value = { formula: `SUM(${l}${firstDataRow}:${l}${lastDataRow})` };
      cell.numFmt = c === totalCostCol ? IDR_FMT : NUM_FMT;
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
    }
    for (let c = 1; c <= totalCols; c++) {
      const cell = tr.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
      cell.border = MEDIUM_BOTTOM_BORDER;
    }
    tr.height = 24;
  }

  // Sheet 2: Rincian Per Lokasi
  const wsLoc = wb.addWorksheet('Detail Per Lokasi', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  wsLoc.mergeCells('A1:I1');
  const lt = wsLoc.getCell('A1');
  lt.value = 'RINCIAN INPUT STOCK OPNAME PER LOKASI';
  lt.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFE5C158' } };
  lt.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  lt.alignment = { vertical: 'middle', horizontal: 'center' };
  wsLoc.getRow(1).height = 26;

  const locHeaders = ['No', 'Category', 'Opname Date', 'SKU', 'Description', 'Location', 'Qty', 'Exp Date', 'Input Oleh'];
  wsLoc.getRow(3).values = locHeaders;
  [6, 12, 13, 15, 30, 22, 11, 13, 20].forEach((w, idx) => {
    wsLoc.getColumn(idx + 1).width = w;
  });
  wsLoc.getRow(3).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  });
  wsLoc.getRow(3).height = 22;

  countEntries.forEach((e, idx) => {
    const r = wsLoc.getRow(4 + idx);
    r.values = [
      idx + 1,
      e.category,
      e.opnameDate,
      e.sku,
      e.description,
      e.location,
      e.qty,
      e.expDate || '-',
      e.createdByName,
    ];
    r.getCell(7).numFmt = NUM_FMT;
    r.eachCell((cell, cNum) => {
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: cNum === 7 ? 'right' : [1, 2, 3, 4, 8].includes(cNum) ? 'center' : 'left',
      };
    });
  });

  // Sheet 3: Laporan Keuangan (Live Excel Formulas!)
  const wsFin = wb.addWorksheet('Laporan Keuangan', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  wsFin.mergeCells('A1:P1');
  const ft = wsFin.getCell('A1');
  ft.value = `LAPORAN KEUANGAN & MARGIN STOCK OPNAME — PERIODE ${periodMonth}`;
  ft.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFE5C158' } };
  ft.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  ft.alignment = { vertical: 'middle', horizontal: 'center' };
  wsFin.getRow(1).height = 28;

  const finHeaders = [
    'Category',
    'Inventory',
    'PO',
    'RTV',
    'Transfer In',
    'Interdept',
    'Transfer Out',
    'Beginning Stock',
    'Ending Stock (Qty)',
    'Ending Stock (Rp)',
    'COGS Qty',
    'COGS (Rp)',
    'Net Sales After Discount',
    'Net Sales After Tax (÷1.1)',
    'Margin Value',
    'Margin %',
  ];

  wsFin.getRow(3).values = finHeaders;
  [14, 15, 15, 14, 14, 14, 14, 17, 15, 17, 13, 17, 20, 20, 17, 12].forEach((w, idx) => {
    wsFin.getColumn(idx + 1).width = w;
  });
  wsFin.getRow(3).eachCell((cell) => {
    cell.font = { bold: true, size: 9.5, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = THIN_BORDER;
  });
  wsFin.getRow(3).height = 28;

  STOCK_OPNAME_CATEGORIES.forEach((cat, idx) => {
    const rIdx = 4 + idx;
    const saved = financials.find((f) => f.category === cat && f.periodMonth === periodMonth);
    const catItems = items.filter((i) => i.category === cat);
    const endQty = catItems.reduce((s, i) => s + i.endingStock, 0);
    const endVal = catItems.reduce((s, i) => s + i.totalCost, 0);
    const catCogsQty = catItems.reduce((s, i) => s + (i.inventory - i.endingStock), 0);
    const catCogs = catItems.reduce(
      (s, i) => s + Math.round((i.inventory - i.endingStock) * i.cost),
      0,
    );

    const r = wsFin.getRow(rIdx);
    r.getCell(1).value = cat;
    r.getCell(2).value = saved?.inventory ?? 0;
    r.getCell(3).value = saved?.po ?? 0;
    r.getCell(4).value = saved?.rtv ?? 0;
    r.getCell(5).value = saved?.transferIn ?? 0;
    r.getCell(6).value = saved?.interdept ?? 0;
    r.getCell(7).value = saved?.transferOut ?? 0;
    // Beginning Stock = Inventory + PO + Transfer In + Interdept - RTV - Transfer Out
    r.getCell(8).value = { formula: `B${rIdx}+C${rIdx}+E${rIdx}+F${rIdx}-D${rIdx}-G${rIdx}` };
    r.getCell(9).value = endQty;
    r.getCell(10).value = endVal;
    r.getCell(11).value = catCogsQty;
    r.getCell(12).value = catCogs;
    r.getCell(13).value = saved?.netSalesAfterDiscount ?? 0;
    // Net Sales After Tax = Net Sales After Discount / 1.1
    r.getCell(14).value = { formula: `M${rIdx}/1.1` };
    // Margin Value = Net Sales After Tax - COGS (Rp)
    r.getCell(15).value = { formula: `N${rIdx}-L${rIdx}` };
    // Margin Percentage = (Margin Value / Net Sales After Tax)
    r.getCell(16).value = { formula: `IF(N${rIdx}>0,O${rIdx}/N${rIdx},0)` };

    for (let c = 1; c <= 16; c++) {
      const cell = r.getCell(c);
      cell.border = THIN_BORDER;
      if (c === 1) {
        cell.font = { bold: true };
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      } else if (c === 9 || c === 11) {
        cell.numFmt = NUM_FMT;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else if (c === 16) {
        cell.numFmt = '0.00%';
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        cell.numFmt = IDR_FMT;
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
      }
    }
    r.height = 22;
  });

  // Total financial row (Row 7)
  const fr = wsFin.getRow(7);
  fr.getCell(1).value = 'TOTAL';
  for (let c = 2; c <= 15; c++) {
    const l = colLetter(c);
    fr.getCell(c).value = { formula: `SUM(${l}4:${l}6)` };
    fr.getCell(c).numFmt = c === 9 || c === 11 ? NUM_FMT : IDR_FMT;
    fr.getCell(c).alignment = { horizontal: 'right', vertical: 'middle' };
  }
  fr.getCell(16).value = { formula: 'IF(N7>0,O7/N7,0)' };
  fr.getCell(16).numFmt = '0.00%';
  fr.getCell(16).alignment = { horizontal: 'right', vertical: 'middle' };
  for (let c = 1; c <= 16; c++) {
    const cell = fr.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.font = { bold: true, color: { argb: 'FFE5C158' } };
    cell.border = MEDIUM_BOTTOM_BORDER;
  }
  fr.height = 24;

  await triggerExcelDownload(wb, fileName);
}
