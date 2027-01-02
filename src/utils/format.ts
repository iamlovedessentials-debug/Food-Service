import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  SHIFT_DISPLAY_ID,
  SHIFT_LABELS_ID,
  SHIFT_OPTIONS,
  SHIFT_SHORT_ID,
  type Employee,
  type EmployeeHighlight,
  type EvaluationScores,
  type PerformanceCategory,
  type RawMaterialItem,
  type ShiftCategory,
  type WorkSchedule,
} from '../types';

export const SECTION_ORDER: Record<string, number> = {
  'Food Service Management': 0,
  'Bread and Donut': 1,
  Cake: 2,
  Pastry: 3,
  'Hot Food': 4,
};

export function getPositionRank(title: string): number {
  const t = (title || '').toLowerCase();
  if (t.includes('manager') || t.includes('manajer') || t.includes('head') || t.includes('direktur')) {
    return 0;
  }
  if (t.includes('supervisor') || t.includes('spv') || t.includes('koordinator') || t.includes('lead')) {
    return 1;
  }
  if (t.includes('senior') || t.includes('specialist')) {
    return 2;
  }
  return 3;
}

export function formatIDR(value: number, compact = false): string {
  if (!Number.isFinite(value)) return 'Rp 0';
  if (compact) {
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    if (abs >= 1_000_000_000) {
      return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
    }
    if (abs >= 1_000_000) {
      return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')} jt`;
    }
    if (abs >= 1_000) {
      return `${sign}Rp ${(abs / 1_000).toFixed(0)} rb`;
    }
  }
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatPct(value: number, showSign = false): string {
  if (!Number.isFinite(value)) return '0,0%';
  const prefix = showSign && value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(1).replace('.', ',')}%`;
}

export function formatDateID(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTimeID(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthISO(): string {
  return todayISO().slice(0, 7);
}

export function daysBetweenInclusive(start: string, end: string): number {
  const s = new Date(`${start}T00:00:00`);
  const e = new Date(`${end}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(1, diff + 1);
}

// Exact required KPI formulas (backward-compatible with 3-arg callers)
export function calcSalesMetrics(
  salesThisYear: number,
  dailyBudget: number,
  salesLastYear: number,
  salesLastMonth = 0,
) {
  const salesVsBudget = salesThisYear - dailyBudget;
  const budgetAchievement = dailyBudget > 0 ? (salesThisYear / dailyBudget) * 100 : 0;
  const budgetVariancePct = dailyBudget > 0 ? ((salesThisYear - dailyBudget) / dailyBudget) * 100 : 0;
  const salesVsLastYear = salesThisYear - salesLastYear;
  const salesGrowth = salesLastYear > 0 ? ((salesThisYear - salesLastYear) / salesLastYear) * 100 : 0;
  const salesVsLastMonth = salesThisYear - salesLastMonth;
  const salesGrowthMoM = salesLastMonth > 0 ? ((salesThisYear - salesLastMonth) / salesLastMonth) * 100 : 0;
  return {
    salesVsBudget,
    budgetAchievement,
    budgetVariancePct,
    salesVsLastYear,
    salesGrowth,
    salesVsLastMonth,
    salesGrowthMoM,
  };
}

export function calcEvaluationAverage(scores: EvaluationScores): number {
  const values = [
    scores.discipline,
    scores.responsibility,
    scores.teamwork,
    scores.productivity,
    scores.jobKnowledge,
    scores.initiative,
    scores.leadership,
  ];
  const sum = values.reduce((acc, v) => acc + Number(v || 0), 0);
  return Math.round((sum / values.length) * 10) / 10;
}

export function getPerformanceCategory(score: number): PerformanceCategory {
  if (score >= 90) return 'Excellent';
  if (score >= 80) return 'Very Good';
  if (score >= 70) return 'Good';
  if (score >= 60) return 'Fair';
  return 'Needs Improvement';
}

export function getInitials(name: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function safeImageUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function makeSafeDocId(prefix: string, raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
  return `${prefix}_${cleaned}`;
}

export function exportToExcel(filename: string, sheetName: string, rows: Record<string, string | number>[]) {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 30));
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportToCSV(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportToPDF(
  filename: string,
  title: string,
  subtitle: string,
  columns: string[],
  rows: (string | number)[][],
) {
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFillColor(11, 17, 32);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 28, 'F');
  doc.setTextColor(212, 175, 55);
  doc.setFontSize(14);
  doc.text(title, 14, 13);
  doc.setTextColor(226, 232, 240);
  doc.setFontSize(9);
  doc.text(subtitle, 14, 21);

  autoTable(doc, {
    head: [columns],
    body: rows,
    startY: 34,
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [17, 24, 39], textColor: [212, 175, 55] },
    alternateRowStyles: { fillColor: [241, 245, 249] },
  });

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export interface MultiReportSheet {
  sheetName: string;
  title: string;
  rows: Record<string, string | number>[];
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const base = raw
    .replace(/[/\\?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 27) || 'Laporan';
  let name = base;
  let counter = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` ${counter}`;
    name = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    counter++;
  }
  used.add(name.toLowerCase());
  return name;
}

export function exportAllReportsToExcel(filename: string, sheets: MultiReportSheet[]) {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  const summaryName = sanitizeSheetName('Ringkasan Laporan', usedNames);
  const summaryRows = sheets.map((s, idx) => ({
    No: idx + 1,
    'Nama Laporan': s.title,
    'Jumlah Baris': s.rows.length,
    Status: s.rows.length > 0 ? 'Tersedia' : 'Tidak ada data',
  }));
  const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, summaryWs, summaryName);

  for (const sheet of sheets) {
    const safeName = sanitizeSheetName(sheet.sheetName, usedNames);
    const data =
      sheet.rows.length > 0
        ? sheet.rows
        : [{ Informasi: 'Tidak ada data yang sesuai dengan filter laporan.' }];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportAllReportsToPDF(
  filename: string,
  mainTitle: string,
  subtitle: string,
  sections: MultiReportSheet[],
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const drawHeader = (heading: string, sub: string) => {
    doc.setFillColor(11, 17, 32);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(212, 175, 55);
    doc.setFontSize(14);
    doc.text(heading, 14, 12);
    doc.setTextColor(226, 232, 240);
    doc.setFontSize(9);
    doc.text(sub, 14, 20);
  };

  // Page 1: Cover / Index Table
  drawHeader(mainTitle, subtitle);
  autoTable(doc, {
    head: [['No', 'Nama Laporan', 'Jumlah Baris', 'Status']],
    body: sections.map((s, idx) => [
      idx + 1,
      s.title,
      s.rows.length,
      s.rows.length > 0 ? 'Tersedia' : 'Kosong',
    ]),
    startY: 34,
    styles: { fontSize: 9, cellPadding: 3.5 },
    headStyles: { fillColor: [17, 24, 39], textColor: [212, 175, 55] },
    alternateRowStyles: { fillColor: [241, 245, 249] },
  });

  // Subsequent pages: one clean section per report
  sections.forEach((section, idx) => {
    doc.addPage('a4', 'landscape');
    drawHeader(
      `${idx + 1}. ${section.title}`,
      `${subtitle} · ${section.rows.length} baris`,
    );
    if (section.rows.length === 0) {
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(10);
      doc.text('Tidak ada data yang sesuai dengan filter pada laporan ini.', 14, 40);
      return;
    }
    const cols = Object.keys(section.rows[0]);
    const body = section.rows.map((r) => cols.map((c) => String(r[c] ?? '-')));
    autoTable(doc, {
      head: [cols],
      body,
      startY: 32,
      styles: { fontSize: 7.5, cellPadding: 2.5, overflow: 'linebreak' },
      headStyles: { fillColor: [17, 24, 39], textColor: [212, 175, 55] },
      alternateRowStyles: { fillColor: [241, 245, 249] },
      margin: { bottom: 14 },
    });
  });

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setTextColor(148, 163, 184);
    doc.setFontSize(8);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - 36, pageHeight - 6);
  }

  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}

export interface RawMaterialStatus {
  isOutOfStock: boolean;
  isLowStock: boolean;
  isOverstock: boolean;
  daysToExpiry: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  hasAlert: boolean;
  labels: string[];
}

export function getRawMaterialStatus(item: RawMaterialItem): RawMaterialStatus {
  const isOutOfStock = item.currentStock <= 0;
  const isLowStock = item.currentStock <= item.minStock;
  const isOverstock = item.maxStock > 0 && item.currentStock > item.maxStock;

  let daysToExpiry: number | null = null;
  if (item.expiryDate && /^\d{4}-\d{2}-\d{2}$/.test(item.expiryDate)) {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const exp = new Date(`${item.expiryDate}T00:00:00`);
    if (!Number.isNaN(exp.getTime())) {
      daysToExpiry = Math.round((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    }
  }

  const warnWindow = Math.max(1, item.warningDaysBeforeExpiry || 14);
  const isExpired = daysToExpiry !== null && daysToExpiry < 0;
  const isExpiringSoon = daysToExpiry !== null && daysToExpiry >= 0 && daysToExpiry <= warnWindow;

  const labels: string[] = [];
  if (isExpired) labels.push('Kadaluarsa');
  else if (isExpiringSoon) labels.push('Mendekati ED');
  if (isOutOfStock) labels.push('Habis');
  else if (isLowStock) labels.push('Stok Minimum');
  if (isOverstock) labels.push('Overstock');
  if (labels.length === 0) labels.push('Normal');

  return {
    isOutOfStock,
    isLowStock,
    isOverstock,
    daysToExpiry,
    isExpired,
    isExpiringSoon,
    hasAlert: isOutOfStock || isLowStock || isOverstock || isExpired || isExpiringSoon,
    labels,
  };
}

export function normalizeExcelDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed && parsed.y >= 2000 && parsed.m >= 1 && parsed.m <= 12 && parsed.d >= 1 && parsed.d <= 31) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(value).trim();
  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 2000 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

export function normalizeShiftValue(raw: unknown): ShiftCategory | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s === '1 rte' || s === '1rte' || s === 'rte 1' || s === 'rte1') return '1 RTE';
  if (s === '2 rte' || s === '2rte' || s === 'rte 2' || s === 'rte2') return '2 RTE';
  if (s === '1 bake' || s === '1bake' || s === 'bake 1' || s === 'bake1') return '1 BAKE';
  if (
    s === 'middle bake' ||
    s === 'middlebake' ||
    s === 'm bake' ||
    s === 'mbake' ||
    s === 'm-bake' ||
    s === 'mid bake' ||
    s === 'midbake'
  ) {
    return 'MIDDLE BAKE';
  }
  if (s === '2 bake' || s === '2bake' || s === 'bake 2' || s === 'bake2') return '2 BAKE';
  if (s === 'op' || s === 'opening' || s === 'op (opening)' || s.includes('opening')) return 'OP (OPENING)';
  if (s === 'duty 1' || s === 'duty1' || s === 'd1') return 'DUTY 1';
  if (s === 'duty 2' || s === 'duty2' || s === 'd2') return 'DUTY 2';
  if (s === 'cl' || s === 'closing' || s === 'cl (closing)' || s.includes('closing')) return 'CL';
  if (s === 'm cns' || s === 'mcns' || s === 'm-cns' || s.includes('cns')) return 'M CNS';
  if (s === 'mcu' || s.includes('medical check')) return 'MCU';
  if (s === 'p' || s.includes('pagi') || s.includes('morning') || s.includes('04:00')) {
    return 'Morning Shift';
  }
  if (s === 'm' || s === 'mid' || s.includes('middle') || s.includes('tengah') || s.includes('09:00')) {
    return 'Middle Shift';
  }
  if (s === 's' || s === 'a' || s.includes('siang') || s.includes('sore') || s.includes('afternoon') || s.includes('13:00')) {
    return 'Afternoon Shift';
  }
  if (s === 'al' || s.includes('cuti') || s.includes('annual') || s === 'leave') {
    return 'Annual Leave';
  }
  if (s === 'o' || s === 'do' || s.includes('day off') || s.includes('off') || s.includes('libur')) {
    return 'Day Off';
  }
  return null;
}

export interface ScheduleTemplateOptions {
  employees: Employee[];
  dates: string[];
  viewMode: 'week' | 'month';
  schedules?: WorkSchedule[];
  sectionFilter?: string;
}

const EXCEL_SHIFT_COLORS: Record<
  ShiftCategory,
  { bg: string; fg: string; label: string }
> = {
  'Morning Shift': { bg: 'FFE0F2FE', fg: 'FF0369A1', label: 'P' },
  'Middle Shift': { bg: 'FFFEF3C7', fg: 'FF92400E', label: 'M' },
  'Afternoon Shift': { bg: 'FFE0E7FF', fg: 'FF3730A3', label: 'S' },
  '1 RTE': { bg: 'FFFEF3C7', fg: 'FFB45309', label: '1 RTE' },
  '2 RTE': { bg: 'FFFFEDD5', fg: 'FFC2410C', label: '2 RTE' },
  '1 BAKE': { bg: 'FFCFFAFE', fg: 'FF0E7490', label: '1 BAKE' },
  'MIDDLE BAKE': { bg: 'FFEDE9FE', fg: 'FF5B21B6', label: 'M BAKE' },
  '2 BAKE': { bg: 'FFF3E8FF', fg: 'FF7E22CE', label: '2 BAKE' },
  'OP (OPENING)': { bg: 'FFD1FAE5', fg: 'FF065F46', label: 'OP' },
  'DUTY 1': { bg: 'FFCCFBF1', fg: 'FF115E59', label: 'DUTY 1' },
  'DUTY 2': { bg: 'FFDBEAFE', fg: 'FF1E40AF', label: 'DUTY 2' },
  CL: { bg: 'FFFFE4E6', fg: 'FF9F1239', label: 'CL' },
  'M CNS': { bg: 'FFFEF9C3', fg: 'FF854D0E', label: 'M CNS' },
  MCU: { bg: 'FFFAE8FF', fg: 'FF86198F', label: 'MCU' },
  'Day Off': { bg: 'FFE2E8F0', fg: 'FF334155', label: 'O' },
  'Annual Leave': { bg: 'FFECFCCB', fg: 'FF3F6212', label: 'AL' },
};

function colIndexToLetter(col1Based: number): string {
  let n = col1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export async function downloadScheduleTemplate(options: ScheduleTemplateOptions): Promise<void> {
  const { employees, dates, viewMode, schedules = [], sectionFilter = 'ALL' } = options;
  const activeDates = dates.length > 0 ? dates : [todayISO()];
  const totalCols = 4 + activeDates.length;
  const lastColLetter = colIndexToLetter(totalCols);

  const activeEmps = employees
    .filter((e) => e.isActive)
    .filter((e) => (sectionFilter === 'ALL' ? true : e.departmentSection === sectionFilter))
    .sort((a, b) => {
      const secA = SECTION_ORDER[a.departmentSection] ?? 99;
      const secB = SECTION_ORDER[b.departmentSection] ?? 99;
      if (secA !== secB) return secA - secB;
      const cmpSec = (a.departmentSection || '').localeCompare(b.departmentSection || '', 'id');
      if (cmpSec !== 0) return cmpSec;
      const rankA = getPositionRank(a.jobPosition);
      const rankB = getPositionRank(b.jobPosition);
      if (rankA !== rankB) return rankA - rankB;
      const cmpPos = (a.jobPosition || '').localeCompare(b.jobPosition || '', 'id');
      if (cmpPos !== 0) return cmpPos;
      return (a.fullName || '').localeCompare(b.fullName || '', 'id');
    });

  const scheduleLookup = new Map<string, WorkSchedule>();
  schedules.forEach((s) => scheduleLookup.set(`${s.employeeId}_${s.date}`, s));

  const grouped = new Map<string, Employee[]>();
  activeEmps.forEach((emp) => {
    const list = grouped.get(emp.departmentSection);
    if (list) list.push(emp);
    else grouped.set(emp.departmentSection, [emp]);
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Food Service Management System';
  wb.created = new Date();

  const ws = wb.addWorksheet('Jadwal Kerja', {
    views: [{ state: 'frozen', xSplit: 4, ySplit: 6, showGridLines: true }],
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 },
    },
  });

  ws.getColumn(1).width = 13; // ID Karyawan
  ws.getColumn(2).width = 24; // Nama Karyawan
  ws.getColumn(3).width = 22; // Jabatan
  ws.getColumn(4).width = 22; // Seksi
  activeDates.forEach((_, idx) => {
    ws.getColumn(5 + idx).width = viewMode === 'month' ? 6.5 : 10.5;
  });

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  // Row 1: Title Banner
  ws.mergeCells(1, 1, 1, totalCols);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = 'JADWAL KERJA HARIAN — FOOD SERVICE';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFE5C158' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(1).height = 30;

  // Row 2: Period Subtitle
  const periodLabel =
    viewMode === 'week'
      ? `${activeDates[0]} s/d ${activeDates[activeDates.length - 1]} (Mingguan)`
      : `${new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
          new Date(`${activeDates[0]}T00:00:00`),
        )} (Bulanan)`;
  ws.mergeCells(2, 1, 2, totalCols);
  const subCell = ws.getCell(2, 1);
  subCell.value = `Periode: ${periodLabel}  ·  Kode: P, M, S, 1 RTE, 2 RTE, 1 BAKE, M BAKE, 2 BAKE, OP, DUTY 1, DUTY 2, CL, M CNS, MCU, O, AL`;
  subCell.font = { name: 'Calibri', size: 10, color: { argb: 'FFE2E8F0' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'center' };
  ws.getRow(2).height = 20;

  // Rows 3–4: Color-coded Shift Legend (split evenly across 2 rows to fit weekly width safely)
  const legendItems = SHIFT_OPTIONS.map((shift) => {
    const style = EXCEL_SHIFT_COLORS[shift];
    return {
      text: `${SHIFT_SHORT_ID[shift]} = ${SHIFT_LABELS_ID[shift]}`,
      bg: style.bg,
      fg: style.fg,
    };
  });
  const renderLegendRow = (rowNum: number, items: typeof legendItems) => {
    if (items.length === 0) return;
    const baseSpan = Math.floor(totalCols / items.length);
    let cursorCol = 1;
    items.forEach((item, idx) => {
      const span = idx === items.length - 1 ? totalCols - cursorCol + 1 : Math.max(1, baseSpan);
      const endCol = Math.min(totalCols, cursorCol + span - 1);
      if (endCol > cursorCol) {
        ws.mergeCells(rowNum, cursorCol, rowNum, endCol);
      }
      const c = ws.getCell(rowNum, cursorCol);
      c.value = item.text;
      c.font = { name: 'Calibri', size: 8, bold: true, color: { argb: item.fg } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: item.bg } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      c.border = thinBorder;
      cursorCol = endCol + 1;
    });
    ws.getRow(rowNum).height = 22;
  };
  const mid = Math.ceil(legendItems.length / 2);
  renderLegendRow(3, legendItems.slice(0, mid));
  renderLegendRow(4, legendItems.slice(mid));

  // Rows 5–6: Table Headers (exact mirror of app)
  const fixedHeaders = ['ID Karyawan', 'Nama Karyawan', 'Jabatan', 'Seksi'];
  fixedHeaders.forEach((label, idx) => {
    const col = idx + 1;
    ws.mergeCells(5, col, 6, col);
    const cell = ws.getCell(5, col);
    cell.value = label;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: col === 1 ? 'center' : 'left', wrapText: true };
    cell.border = thinBorder;
    ws.getCell(6, col).border = thinBorder;
  });

  const todayStr = todayISO();
  activeDates.forEach((dateStr, idx) => {
    const col = 5 + idx;
    const [y, m, d] = dateStr.split('-').map(Number);
    const localDate = new Date(y, m - 1, d);
    const dayIdx = localDate.getDay();
    const isWeekend = dayIdx === 0 || dayIdx === 6;
    const isToday = dateStr === todayStr;
    const dayShort = new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(localDate);

    const headerBg = isToday ? 'FFD4AF37' : isWeekend ? 'FF334155' : 'FF0F172A';
    const headerFg = isToday ? 'FF0F172A' : isWeekend ? 'FFFDE68A' : 'FFFFFFFF';

    const dayCell = ws.getCell(5, col);
    dayCell.value = dayShort;
    dayCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: headerFg } };
    dayCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerBg } };
    dayCell.alignment = { vertical: 'middle', horizontal: 'center' };
    dayCell.border = thinBorder;

    const dateCell = ws.getCell(6, col);
    dateCell.value = new Date(Date.UTC(y, m - 1, d));
    dateCell.numFmt = viewMode === 'month' ? 'dd' : 'dd/mm';
    dateCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: headerFg } };
    dateCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: headerBg } };
    dateCell.alignment = { vertical: 'middle', horizontal: 'center' };
    dateCell.border = thinBorder;
  });
  ws.getRow(5).height = 19;
  ws.getRow(6).height = 19;

  // Body rows grouped by Section, sorted highest -> lowest position
  let rowPtr = 7;
  const firstDataRow = 7;
  const employeeRowIndices: number[] = [];

  if (grouped.size === 0) {
    ws.mergeCells(rowPtr, 1, rowPtr, totalCols);
    const secCell = ws.getCell(rowPtr, 1);
    secCell.value = 'Bread and Donut (contoh)';
    secCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
    secCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    secCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(rowPtr).height = 20;
    rowPtr++;

    const exValues = ['FS-1001', 'Contoh Nama Karyawan', 'Staff', 'Bread and Donut'];
    exValues.forEach((v, i) => {
      const c = ws.getCell(rowPtr, i + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      c.border = thinBorder;
      c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'center' : 'left' };
    });
    activeDates.forEach((_, dIdx) => {
      const c = ws.getCell(rowPtr, 5 + dIdx);
      c.value = dIdx === 6 ? 'O' : 'P';
      c.border = thinBorder;
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.font = { name: 'Calibri', size: 10, bold: true };
    });
    employeeRowIndices.push(rowPtr);
    ws.getRow(rowPtr).height = 21;
    rowPtr++;
  } else {
    for (const [sectionName, sectionEmps] of grouped.entries()) {
      ws.mergeCells(rowPtr, 1, rowPtr, totalCols);
      const secCell = ws.getCell(rowPtr, 1);
      secCell.value = `${sectionName} (${sectionEmps.length} karyawan)`;
      secCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFE5C158' } };
      secCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
      secCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      for (let col = 1; col <= totalCols; col++) {
        ws.getCell(rowPtr, col).border = thinBorder;
      }
      ws.getRow(rowPtr).height = 21;
      rowPtr++;

      sectionEmps.forEach((emp, empIdx) => {
        const zebraBg = empIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
        const rowValues = [
          emp.employeeCode,
          emp.fullName,
          emp.jobPosition || '-',
          emp.departmentSection,
        ];
        rowValues.forEach((val, i) => {
          const c = ws.getCell(rowPtr, i + 1);
          c.value = val;
          c.font = {
            name: 'Calibri',
            size: i === 1 ? 10 : 9,
            bold: i === 1,
            color: { argb: i === 0 ? 'FF475569' : i === 1 ? 'FF0F172A' : 'FF475569' },
          };
          c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
          c.alignment = { vertical: 'middle', horizontal: i === 0 ? 'center' : 'left' };
          c.border = thinBorder;
        });

        activeDates.forEach((dateStr, dIdx) => {
          const col = 5 + dIdx;
          const existing = scheduleLookup.get(`${emp.id}_${dateStr}`);
          const st = existing ? EXCEL_SHIFT_COLORS[existing.shift] : undefined;
          const code = existing ? SHIFT_SHORT_ID[existing.shift] || '' : '';
          const c = ws.getCell(rowPtr, col);
          c.value = code || null;
          c.alignment = { vertical: 'middle', horizontal: 'center' };
          c.border = thinBorder;
          if (st) {
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
            c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: st.fg } };
          } else {
            c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: zebraBg } };
            c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
          }
          c.dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"P,M,S,1 RTE,2 RTE,1 BAKE,M BAKE,2 BAKE,OP,DUTY 1,DUTY 2,CL,M CNS,MCU,O,AL"'],
            showErrorMessage: true,
            errorStyle: 'information',
            errorTitle: 'Kode Shift',
            error: 'Gunakan kode: P, M, S, 1 RTE, 2 RTE, 1 BAKE, M BAKE, 2 BAKE, OP, DUTY 1, DUTY 2, CL, M CNS, MCU, O, atau AL.',
            showInputMessage: true,
            promptTitle: 'Pilih Shift',
            prompt: 'P/1 RTE/1 BAKE · M/M BAKE · S/2 RTE/2 BAKE · OP · DUTY 1 · DUTY 2 · CL · M CNS · MCU · O · AL',
          };
        });

        employeeRowIndices.push(rowPtr);
        ws.getRow(rowPtr).height = 21;
        rowPtr++;
      });
    }
  }

  const lastDataRow = rowPtr - 1;

  if (lastDataRow >= firstDataRow) {
    const matrixRef = `E${firstDataRow}:${lastColLetter}${lastDataRow}`;
    ws.addConditionalFormatting({
      ref: matrixRef,
      rules: SHIFT_OPTIONS.map((shift, idx) => {
        const st = EXCEL_SHIFT_COLORS[shift];
        return {
          type: 'cellIs',
          priority: idx + 1,
          operator: 'equal',
          formulae: [`"${st.label}"`],
          style: {
            fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: st.bg } },
            font: { bold: true, color: { argb: st.fg } },
          },
        };
      }),
    });
  }

  ws.getRow(rowPtr).height = 8;
  rowPtr++;

  // Live daily COUNTIF totals for each shift
  if (employeeRowIndices.length > 0) {
    ws.mergeCells(rowPtr, 1, rowPtr, totalCols);
    const sumHdr = ws.getCell(rowPtr, 1);
    sumHdr.value = 'RINGKASAN JUMLAH KARYAWAN PER SHIFT (OTOMATIS)';
    sumHdr.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF0F172A' } };
    sumHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    sumHdr.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    for (let col = 1; col <= totalCols; col++) {
      ws.getCell(rowPtr, col).border = thinBorder;
    }
    ws.getRow(rowPtr).height = 19;
    rowPtr++;

    SHIFT_OPTIONS.forEach((shift) => {
      const st = EXCEL_SHIFT_COLORS[shift];
      ws.mergeCells(rowPtr, 1, rowPtr, 4);
      const lblCell = ws.getCell(rowPtr, 1);
      lblCell.value = `Total ${SHIFT_DISPLAY_ID[shift]}`;
      lblCell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: st.fg } };
      lblCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
      lblCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      for (let col = 1; col <= 4; col++) {
        ws.getCell(rowPtr, col).border = thinBorder;
      }

      activeDates.forEach((_, dIdx) => {
        const col = 5 + dIdx;
        const colLetter = colIndexToLetter(col);
        const c = ws.getCell(rowPtr, col);
        c.value = {
          formula: `COUNTIF(${colLetter}${firstDataRow}:${colLetter}${lastDataRow},"${st.label}")`,
        };
        c.font = { name: 'Calibri', size: 9, bold: true, color: { argb: st.fg } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });
      ws.getRow(rowPtr).height = 18;
      rowPtr++;
    });
  }

  // Sheet 2: Panduan Pengisian
  const wsGuide = wb.addWorksheet('Panduan');
  wsGuide.getColumn(1).width = 16;
  wsGuide.getColumn(2).width = 28;
  wsGuide.getColumn(3).width = 32;
  wsGuide.getColumn(4).width = 44;

  wsGuide.mergeCells('A1:D1');
  const gTitle = wsGuide.getCell('A1');
  gTitle.value = 'PANDUAN PENGISIAN TEMPLATE JADWAL KERJA';
  gTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFE5C158' } };
  gTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
  gTitle.alignment = { vertical: 'middle', horizontal: 'center' };
  wsGuide.getRow(1).height = 26;

  wsGuide.getRow(3).values = ['Kode Shift', 'Nama Tampilan', 'Jam Kerja / Keterangan', 'Catatan'];
  wsGuide.getRow(3).eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } };
    c.border = thinBorder;
    c.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  SHIFT_OPTIONS.forEach((shift, idx) => {
    const r = wsGuide.getRow(4 + idx);
    const st = EXCEL_SHIFT_COLORS[shift];
    r.values = [
      SHIFT_SHORT_ID[shift],
      SHIFT_DISPLAY_ID[shift],
      SHIFT_LABELS_ID[shift],
      `Ketik "${SHIFT_SHORT_ID[shift]}" atau pilih dari dropdown`,
    ];
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.bg } };
    r.getCell(1).font = { bold: true, color: { argb: st.fg } };
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    r.eachCell((c) => {
      c.border = thinBorder;
    });
  });

  const tipsStart = 4 + SHIFT_OPTIONS.length + 2;
  wsGuide.mergeCells(`A${tipsStart}:D${tipsStart}`);
  const tipsHdr = wsGuide.getCell(`A${tipsStart}`);
  tipsHdr.value = 'LANGKAH PENGGUNAAN';
  tipsHdr.font = { bold: true, color: { argb: 'FF0F172A' } };
  tipsHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  const tips = [
    '1. Buka sheet "Jadwal Kerja". Tata letak baris dan kolom sama persis dengan tampilan di aplikasi (dikelompokkan per Seksi dari jabatan tertinggi ke terendah).',
    '2. Klik sel pada tanggal yang diinginkan lalu pilih kode shift dari dropdown (lihat tabel kode shift di atas). Warna sel akan otomatis berubah.',
    '3. Sel yang dikosongkan akan dilewati saat proses impor sehingga aman bila hanya ingin mengisi sebagian tanggal.',
    '4. Jangan mengubah baris header tanggal (baris 5–6) maupun kolom ID Karyawan agar sistem dapat menyinkronkan data dengan akurat.',
    '5. Simpan file Excel (.xlsx), lalu klik tombol "Impor Excel" pada menu Jadwal Kerja di aplikasi untuk melihat pratinjau dan menyinkronkan.',
    '6. Baris "Ringkasan Jumlah Karyawan per Shift" di bagian bawah terhitung otomatis dengan rumus Excel dan akan diabaikan saat impor.',
  ];
  tips.forEach((t, i) => {
    const rIdx = tipsStart + 1 + i;
    wsGuide.mergeCells(`A${rIdx}:D${rIdx}`);
    const cell = wsGuide.getCell(`A${rIdx}`);
    cell.value = t;
    cell.alignment = { wrapText: true, vertical: 'middle' };
    wsGuide.getRow(rIdx).height = 24;
  });

  const fileName =
    viewMode === 'week'
      ? `Template_Jadwal_Mingguan_${activeDates[0]}_sd_${activeDates[activeDates.length - 1]}.xlsx`
      : `Template_Jadwal_Bulanan_${activeDates[0].slice(0, 7)}.xlsx`;

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function monthLabelID(periodMonth: string): string {
  const names = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  const m = periodMonth.split('-');
  if (m.length === 2) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < 12) return `${names[idx]} ${m[0]}`;
  }
  return periodMonth;
}

export function formatDayMonthID(month: number, day: number): string {
  const names = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  return `${String(day).padStart(2, '0')} ${names[Math.max(0, Math.min(11, month - 1))]}`;
}

export function daysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

export interface UpcomingBirthdayItem {
  employee: EmployeeHighlight;
  daysUntil: number;
  birthMonth: number;
  birthDay: number;
  isToday: boolean;
}

export function getUpcomingBirthdays(
  highlights: EmployeeHighlight[],
  withinDays = 30,
): UpcomingBirthdayItem[] {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const items: UpcomingBirthdayItem[] = [];

  for (const h of highlights) {
    if (!h.isActive || !h.birthMonth || !h.birthDay) continue;
    const m = h.birthMonth;
    const dThisYear = Math.min(h.birthDay, daysInMonth(today.getFullYear(), m));
    let next = new Date(today.getFullYear(), m - 1, dThisYear);
    if (next.getTime() < today.getTime()) {
      const nextYear = today.getFullYear() + 1;
      const dNextYear = Math.min(h.birthDay, daysInMonth(nextYear, m));
      next = new Date(nextYear, m - 1, dNextYear);
    }
    const diffDays = Math.round((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays <= withinDays) {
      items.push({
        employee: h,
        daysUntil: diffDays,
        birthMonth: h.birthMonth,
        birthDay: h.birthDay,
        isToday: diffDays === 0,
      });
    }
  }

  return items.sort((a, b) => a.daysUntil - b.daysUntil || a.employee.fullName.localeCompare(b.employee.fullName));
}

export interface ExpiringContractItem {
  employee: EmployeeHighlight;
  startDate: string;
  expiryDate: string;
  daysRemaining: number;
  yearsCount: number;
}

export function getExpiringContractsThisMonth(
  highlights: EmployeeHighlight[],
): ExpiringContractItem[] {
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  const today = new Date(curYear, now.getMonth(), now.getDate());
  const items: ExpiringContractItem[] = [];

  for (const h of highlights) {
    if (!h.isActive || h.employmentStatus !== 'Kontrak' || !h.startDate) continue;
    const parts = h.startDate.split('-');
    if (parts.length !== 3) continue;
    const startYear = Number(parts[0]);
    const startMonth = Number(parts[1]);
    const startDay = Number(parts[2]);
    if (!startYear || !startMonth || !startDay) continue;
    // Reference contracts started in a previous year with anniversary/expiry in the current month
    if (startYear < curYear && startMonth === curMonth) {
      const safeDay = Math.min(startDay, daysInMonth(curYear, curMonth));
      const expiryObj = new Date(curYear, curMonth - 1, safeDay);
      const diffDays = Math.round((expiryObj.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      const expiryDate = `${curYear}-${String(curMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
      items.push({
        employee: h,
        startDate: h.startDate,
        expiryDate,
        daysRemaining: diffDays,
        yearsCount: curYear - startYear,
      });
    }
  }

  return items.sort((a, b) => a.daysRemaining - b.daysRemaining || a.employee.fullName.localeCompare(b.employee.fullName));
}

export const USER_ID_AUTH_DOMAIN = 'foodservice.app';

export function normalizeUserId(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export function isValidUserId(raw: string): boolean {
  const cleaned = normalizeUserId(raw);
  return /^[a-z0-9._-]{3,32}$/.test(cleaned);
}

export function userIdToAuthEmail(raw: string): string {
  const cleaned = normalizeUserId(raw);
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned}@${USER_ID_AUTH_DOMAIN}`;
}

export function extractUserIdFromAuthEmail(email?: string): string {
  if (!email) return '';
  const lower = email.toLowerCase();
  const suffix = `@${USER_ID_AUTH_DOMAIN}`;
  return lower.endsWith(suffix) ? lower.slice(0, -suffix.length) : '';
}

export async function compressImageFile(
  file: File,
  options: {
    mode?: 'square' | 'landscape' | 'contain';
    maxWidth?: number;
    maxHeight?: number;
    maxChars?: number;
    maxFileBytes?: number;
    initialQuality?: number;
    preserveAlpha?: boolean;
  } = {},
): Promise<string> {
  const {
    mode = 'landscape',
    maxWidth = 1200,
    maxHeight = 720,
    maxChars = 320000,
    maxFileBytes = 8 * 1024 * 1024,
    initialQuality = 0.82,
    preserveAlpha = false,
  } = options;

  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Format file tidak didukung. Gunakan JPG, PNG, atau WebP.');
  }
  if (file.size > maxFileBytes) {
    throw new Error(`Ukuran file maksimal ${Math.round(maxFileBytes / (1024 * 1024))} MB.`);
  }

  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File gambar tidak valid.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Gagal memproses gambar.'));
          return;
        }

        if (mode === 'square') {
          const size = maxWidth;
          canvas.width = size;
          canvas.height = size;
          const minSide = Math.min(img.width, img.height);
          const sx = (img.width - minSide) / 2;
          const sy = (img.height - minSide) / 2;
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        } else if (mode === 'contain') {
          const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        } else {
          const ratio = Math.min(1, maxWidth / img.width, maxHeight / img.height);
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }

        const outMime = preserveAlpha && file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        let quality = initialQuality;
        let result = outMime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
        if (result.length > maxChars && outMime === 'image/png') {
          result = canvas.toDataURL('image/webp', quality);
        }
        while (result.length > maxChars && quality > 0.35) {
          quality -= 0.1;
          result = canvas.toDataURL('image/jpeg', quality);
        }
        if (result.length > maxChars) {
          // Downscale slightly if still over budget
          const shrinkCanvas = document.createElement('canvas');
          shrinkCanvas.width = Math.max(320, Math.round(canvas.width * 0.72));
          shrinkCanvas.height = Math.max(200, Math.round(canvas.height * 0.72));
          const sctx = shrinkCanvas.getContext('2d');
          if (sctx) {
            sctx.drawImage(canvas, 0, 0, shrinkCanvas.width, shrinkCanvas.height);
            result = shrinkCanvas.toDataURL('image/jpeg', 0.68);
          }
        }
        if (result.length > maxChars + 20000) {
          reject(new Error('Ukuran foto setelah kompresi masih terlalu besar. Pilih gambar lebih kecil.'));
          return;
        }
        resolve(result);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function safeMediaUrl(url?: string, kind: 'image' | 'video' = 'image'): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (kind === 'image') {
    if (/^(\/src\/assets\/|https?:\/\/|data:image\/(jpeg|jpg|png|webp);base64,)/i.test(trimmed)) {
      return trimmed;
    }
    return '';
  }
  if (/^(https?:\/\/|data:video\/(mp4|webm|ogg|quicktime);base64,)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

export function parseYouTubeEmbedUrl(url?: string): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const match = trimmed.match(
    /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
  );
  if (!match) return null;
  return `https://www.youtube.com/embed/${match[1]}`;
}

export function readVideoFileAsDataUrl(file: File, maxBytes = 600 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('video/')) {
      reject(new Error('Pilih file video yang valid (MP4, WebM, atau MOV).'));
      return;
    }
    const allowed = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime'];
    if (!allowed.includes(file.type.toLowerCase())) {
      reject(new Error('Format video tidak didukung. Gunakan MP4, WebM, OGG, atau MOV.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(
        new Error(
          `Ukuran video terlalu besar (${(file.size / 1024).toFixed(0)} KB). Untuk unggah langsung, maksimal ${Math.round(
            maxBytes / 1024,
          )} KB, atau gunakan tautan URL video (YouTube/MP4).`,
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file video.'));
    reader.onload = () => {
      const result = String(reader.result || '');
      if (result.length > 845000) {
        reject(
          new Error(
            'Ukuran video setelah konversi melebihi batas penyimpanan langsung. Pilih klip yang lebih singkat atau masukkan tautan video.',
          ),
        );
        return;
      }
      resolve(result);
    };
    reader.readAsDataURL(file);
  });
}
