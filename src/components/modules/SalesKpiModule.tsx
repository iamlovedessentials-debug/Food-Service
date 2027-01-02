import React, { useMemo, useRef, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from 'recharts';
import {
  Plus,
  Download,
  Upload,
  FileSpreadsheet,
  FileText,
  Trash2,
  Pencil,
  Share2,
  Copy,
  MessageCircle,
  AlertCircle,
  CheckCircle2,
  Image as ImageIcon,
} from 'lucide-react';
import {
  COMBINED_SALES_LABEL,
  SALES_SECTIONS,
  type SalesRecord,
  type SalesSection,
  type UserAccount,
} from '../../types';
import {
  calcSalesMetrics,
  daysInMonth,
  exportToExcel,
  exportToPDF,
  formatDateID,
  formatIDR,
  formatPct,
  monthLabelID,
  todayISO,
} from '../../utils/format';
import {
  batchUpsertSalesRecords,
  logAudit,
  removeDocument,
  saveDocument,
} from '../../lib/firestoreService';
import {
  downloadSalesKpiTemplate,
  parseSalesBaselineExcel,
  type ParsedSalesBaselineRow,
} from '../../utils/salesKpiExcel';
import {
  buildWhatsAppSummaryText,
  dataUrlToFile,
  renderSalesShareCardDataUrl,
  type SalesSharePayload,
  type ShareBucket,
  type ShareCardMode,
} from '../../utils/salesShareCard';
import {
  ConfirmDialog,
  EmptyState,
  InputField,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';

interface SalesKpiProps {
  user: UserAccount;
  salesRecords: SalesRecord[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type PeriodFilter = 'mtd' | 'daily' | 'weekly' | 'yearly';

function prevMonthSameDayISO(dateISO: string): string | null {
  const parts = dateISO.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  const [y, m, d] = parts;
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const maxD = daysInMonth(py, pm);
  return `${py}-${String(pm).padStart(2, '0')}-${String(Math.min(d, maxD)).padStart(2, '0')}`;
}

function fmtSignedIDR(value: number, compact = true): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${formatIDR(value, compact)}`;
}

export function SalesKpiModule({ user, salesRecords, onRefresh, notify }: SalesKpiProps) {
  const isMgrOrAdmin = user.role === 'admin' || user.role === 'department_manager';
  const canInputSales = isMgrOrAdmin || user.role === 'supervisor';

  const [period, setPeriod] = useState<PeriodFilter>('mtd');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | SalesSection>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [trendViewMode, setTrendViewMode] = useState<'total' | 'dept'>('total');

  // CRUD modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SalesRecord | null>(null);
  const [deleting, setDeleting] = useState<SalesRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [actualOnlyFocus, setActualOnlyFocus] = useState(false);
  const actualInputRef = useRef<HTMLInputElement | null>(null);

  // Excel import modal
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importRows, setImportRows] = useState<ParsedSalesBaselineRow[]>([]);
  const [importing, setImporting] = useState(false);

  // WhatsApp share modal
  const [shareOpen, setShareOpen] = useState(false);
  const [shareMode, setShareMode] = useState<ShareCardMode>('combined');
  const [sharing, setSharing] = useState(false);

  const [form, setForm] = useState({
    date: todayISO(),
    departmentSection: 'Bakery' as SalesSection,
    dailyBudget: '',
    salesThisYear: '',
    salesLastYear: '',
    salesLastMonth: '',
    notes: '',
  });

  // Quick lookup for prior-month fallback when salesLastMonth was not explicitly entered
  const recordByDateDept = useMemo(() => {
    const map = new Map<string, SalesRecord>();
    salesRecords.forEach((r) => {
      map.set(`${r.date}_${r.departmentSection}`, r);
    });
    return map;
  }, [salesRecords]);

  const getEffectiveLastMonth = (rec: SalesRecord): number => {
    if (typeof rec.salesLastMonth === 'number' && rec.salesLastMonth > 0) {
      return rec.salesLastMonth;
    }
    const prevDate = prevMonthSameDayISO(rec.date);
    if (!prevDate) return 0;
    const prev = recordByDateDept.get(`${prevDate}_${rec.departmentSection}`);
    return prev ? prev.salesThisYear : 0;
  };

  const monthPrefix = selectedDate.slice(0, 7);
  const mtdStart = `${monthPrefix}-01`;
  const mtdRangeLabel = `${formatDateID(mtdStart)} – ${formatDateID(selectedDate)}`;
  const currentMonthLabel = monthLabelID(monthPrefix);

  const mtdRecords = useMemo(
    () => salesRecords.filter((r) => r.date >= mtdStart && r.date <= selectedDate),
    [salesRecords, mtdStart, selectedDate],
  );

  const dailyRecords = useMemo(
    () => salesRecords.filter((r) => r.date === selectedDate),
    [salesRecords, selectedDate],
  );

  const periodRecords = useMemo(() => {
    const refDate = new Date(`${selectedDate}T00:00:00`);
    const refYear = refDate.getFullYear();

    return salesRecords.filter((r) => {
      if (period === 'daily') return r.date === selectedDate;
      if (period === 'mtd') return r.date >= mtdStart && r.date <= selectedDate;
      if (period === 'weekly') {
        const d = new Date(`${r.date}T00:00:00`);
        const diffDays = (refDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 6;
      }
      return r.date.startsWith(String(refYear));
    });
  }, [salesRecords, period, selectedDate, mtdStart]);

  const filteredRecords = useMemo(
    () =>
      periodRecords
        .filter((r) => sectionFilter === 'ALL' || r.departmentSection === sectionFilter)
        .sort((a, b) => b.date.localeCompare(a.date) || a.departmentSection.localeCompare(b.departmentSection)),
    [periodRecords, sectionFilter],
  );

  const computeBucket = (label: string, rows: SalesRecord[], combinedActual: number): ShareBucket & {
    daysCount: number;
    dailyAvg: number;
    bestDate: string;
    bestValue: number;
    hasBaselineOnly: boolean;
  } => {
    const budget = rows.reduce((s, r) => s + r.dailyBudget, 0);
    const actual = rows.reduce((s, r) => s + r.salesThisYear, 0);
    const lastYear = rows.reduce((s, r) => s + r.salesLastYear, 0);
    const lastMonth = rows.reduce((s, r) => s + getEffectiveLastMonth(r), 0);
    const m = calcSalesMetrics(actual, budget, lastYear, lastMonth);

    const byDate = new Map<string, number>();
    rows.forEach((r) => {
      byDate.set(r.date, (byDate.get(r.date) || 0) + r.salesThisYear);
    });
    const daysWithActual = Array.from(byDate.values()).filter((v) => v > 0).length;
    const dailyAvg = daysWithActual > 0 ? actual / daysWithActual : 0;

    let bestDate = '';
    let bestValue = 0;
    byDate.forEach((val, dt) => {
      if (val > bestValue) {
        bestValue = val;
        bestDate = dt;
      }
    });

    const sharePct = combinedActual > 0 ? (actual / combinedActual) * 100 : 0;
    return {
      label,
      budget,
      actual,
      lastYear,
      lastMonth,
      achievementPct: m.budgetAchievement,
      varBudget: m.salesVsBudget,
      varBudgetPct: m.budgetVariancePct,
      varLY: m.salesVsLastYear,
      growthYoY: m.salesGrowth,
      varLM: m.salesVsLastMonth,
      growthMoM: m.salesGrowthMoM,
      sharePct,
      daysCount: daysWithActual,
      dailyAvg,
      bestDate,
      bestValue,
      hasBaselineOnly: budget > 0 && actual === 0,
    };
  };

  // MTD scorecards (always separated Bakery vs Hot Food + combined Food Service)
  const mtdStats = useMemo(() => {
    const bkRows = mtdRecords.filter((r) => r.departmentSection === 'Bakery');
    const hfRows = mtdRecords.filter((r) => r.departmentSection === 'Hot Food');
    const allRows = [...bkRows, ...hfRows];
    const combinedActual = allRows.reduce((s, r) => s + r.salesThisYear, 0);
    return {
      bakery: computeBucket('Bakery', bkRows, combinedActual),
      hotFood: computeBucket('Hot Food', hfRows, combinedActual),
      foodService: computeBucket(COMBINED_SALES_LABEL, allRows, combinedActual),
    };
  }, [mtdRecords, recordByDateDept]);

  // Daily scorecards for selectedDate
  const dailyStats = useMemo(() => {
    const bkRows = dailyRecords.filter((r) => r.departmentSection === 'Bakery');
    const hfRows = dailyRecords.filter((r) => r.departmentSection === 'Hot Food');
    const allRows = [...bkRows, ...hfRows];
    const combinedActual = allRows.reduce((s, r) => s + r.salesThisYear, 0);
    return {
      bakery: computeBucket('Bakery', bkRows, combinedActual),
      hotFood: computeBucket('Hot Food', hfRows, combinedActual),
      foodService: computeBucket(COMBINED_SALES_LABEL, allRows, combinedActual),
    };
  }, [dailyRecords, recordByDateDept]);

  // Chart 1: MTD Comparison Bar Chart (Budget, Last Year, Last Month, Actual across depts)
  const mtdComparisonChart = useMemo(
    () => [
      {
        departemen: 'Bakery',
        Budget: Math.round(mtdStats.bakery.budget / 1_000_000),
        'Last Year': Math.round(mtdStats.bakery.lastYear / 1_000_000),
        'Last Month': Math.round(mtdStats.bakery.lastMonth / 1_000_000),
        Actual: Math.round(mtdStats.bakery.actual / 1_000_000),
      },
      {
        departemen: 'Hot Food',
        Budget: Math.round(mtdStats.hotFood.budget / 1_000_000),
        'Last Year': Math.round(mtdStats.hotFood.lastYear / 1_000_000),
        'Last Month': Math.round(mtdStats.hotFood.lastMonth / 1_000_000),
        Actual: Math.round(mtdStats.hotFood.actual / 1_000_000),
      },
      {
        departemen: COMBINED_SALES_LABEL,
        Budget: Math.round(mtdStats.foodService.budget / 1_000_000),
        'Last Year': Math.round(mtdStats.foodService.lastYear / 1_000_000),
        'Last Month': Math.round(mtdStats.foodService.lastMonth / 1_000_000),
        Actual: Math.round(mtdStats.foodService.actual / 1_000_000),
      },
    ],
    [mtdStats],
  );

  // Chart 2: Daily Sales Achievement across active period (respects section filter)
  const dailySeries = useMemo(() => {
    const map = new Map<
      string,
      { label: string; budget: number; actual: number; lastYear: number; lastMonth: number }
    >();
    filteredRecords.forEach((r) => {
      const cur = map.get(r.date) || {
        label: r.date.slice(8),
        budget: 0,
        actual: 0,
        lastYear: 0,
        lastMonth: 0,
      };
      cur.budget += r.dailyBudget;
      cur.actual += r.salesThisYear;
      cur.lastYear += r.salesLastYear;
      cur.lastMonth += getEffectiveLastMonth(r);
      map.set(r.date, cur);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => ({
        tanggal: v.label,
        Budget: Math.round((v.budget / 1_000_000) * 10) / 10,
        Actual: Math.round((v.actual / 1_000_000) * 10) / 10,
        'Last Year': Math.round((v.lastYear / 1_000_000) * 10) / 10,
        'Last Month': Math.round((v.lastMonth / 1_000_000) * 10) / 10,
        Achievement: v.budget > 0 ? Math.round((v.actual / v.budget) * 1000) / 10 : 0,
      }));
  }, [filteredRecords, recordByDateDept]);

  // Chart 3: Bakery vs Hot Food daily head-to-head inside selected month
  const deptDailyHeadToHead = useMemo(() => {
    const map = new Map<string, { label: string; bakery: number; hotFood: number }>();
    mtdRecords.forEach((r) => {
      const cur = map.get(r.date) || { label: r.date.slice(8), bakery: 0, hotFood: 0 };
      if (r.departmentSection === 'Bakery') cur.bakery += r.salesThisYear;
      else cur.hotFood += r.salesThisYear;
      map.set(r.date, cur);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => ({
        tanggal: v.label,
        Bakery: Math.round((v.bakery / 1_000_000) * 10) / 10,
        'Hot Food': Math.round((v.hotFood / 1_000_000) * 10) / 10,
      }));
  }, [mtdRecords]);

  // Full-month daily sales trend line chart (shows every date of the selected month)
  const monthlyDailyTrend = useMemo(() => {
    const [yStr, mStr] = monthPrefix.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || new Date().getMonth() + 1;
    const totalDays = daysInMonth(year, month);
    const shortMonth = new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(
      new Date(year, month - 1, 1),
    );
    const fullFmt = new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

    const dailyMap = new Map<
      string,
      {
        bakeryActual: number;
        hotFoodActual: number;
        bakeryBudget: number;
        hotFoodBudget: number;
        hasBakeryActual: boolean;
        hasHotFoodActual: boolean;
      }
    >();

    salesRecords.forEach((r) => {
      if (!r.date.startsWith(`${monthPrefix}-`)) return;
      const cur = dailyMap.get(r.date) || {
        bakeryActual: 0,
        hotFoodActual: 0,
        bakeryBudget: 0,
        hotFoodBudget: 0,
        hasBakeryActual: false,
        hasHotFoodActual: false,
      };
      if (r.departmentSection === 'Bakery') {
        cur.bakeryActual += r.salesThisYear;
        cur.bakeryBudget += r.dailyBudget;
        if (r.salesThisYear > 0) cur.hasBakeryActual = true;
      } else {
        cur.hotFoodActual += r.salesThisYear;
        cur.hotFoodBudget += r.dailyBudget;
        if (r.salesThisYear > 0) cur.hasHotFoodActual = true;
      }
      dailyMap.set(r.date, cur);
    });

    let prevActiveActual: number | null = null;
    return Array.from({ length: totalDays }, (_, idx) => {
      const day = idx + 1;
      const dateISO = `${monthPrefix}-${String(day).padStart(2, '0')}`;
      const localDate = new Date(year, month - 1, day);
      const dateLabel = `${String(day).padStart(2, '0')} ${shortMonth}`;
      const fullDate = fullFmt.format(localDate);
      const bucket = dailyMap.get(dateISO);

      const bkActualRaw = bucket?.bakeryActual ?? 0;
      const hfActualRaw = bucket?.hotFoodActual ?? 0;
      const bkBudgetRaw = bucket?.bakeryBudget ?? 0;
      const hfBudgetRaw = bucket?.hotFoodBudget ?? 0;

      const activeActualRaw =
        sectionFilter === 'Bakery'
          ? bkActualRaw
          : sectionFilter === 'Hot Food'
            ? hfActualRaw
            : bkActualRaw + hfActualRaw;
      const activeBudgetRaw =
        sectionFilter === 'Bakery'
          ? bkBudgetRaw
          : sectionFilter === 'Hot Food'
            ? hfBudgetRaw
            : bkBudgetRaw + hfBudgetRaw;

      const hasActiveActual =
        sectionFilter === 'Bakery'
          ? Boolean(bucket?.hasBakeryActual)
          : sectionFilter === 'Hot Food'
            ? Boolean(bucket?.hasHotFoodActual)
            : Boolean(bucket?.hasBakeryActual || bucket?.hasHotFoodActual);

      let delta: number | null = null;
      let deltaPct: number | null = null;
      let direction: 'up' | 'down' | 'flat' | 'start' | 'none' = 'none';

      if (hasActiveActual) {
        if (prevActiveActual === null) {
          direction = 'start';
        } else {
          delta = activeActualRaw - prevActiveActual;
          deltaPct = prevActiveActual > 0 ? (delta / prevActiveActual) * 100 : null;
          direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
        }
        prevActiveActual = activeActualRaw;
      }

      return {
        dateISO,
        dateLabel,
        fullDate,
        actual: hasActiveActual ? activeActualRaw : null,
        actualM: hasActiveActual ? Math.round((activeActualRaw / 1_000_000) * 100) / 100 : null,
        budget: activeBudgetRaw > 0 ? activeBudgetRaw : null,
        budgetM: activeBudgetRaw > 0 ? Math.round((activeBudgetRaw / 1_000_000) * 100) / 100 : null,
        bakeryActual: bucket?.hasBakeryActual ? bkActualRaw : null,
        bakeryM: bucket?.hasBakeryActual ? Math.round((bkActualRaw / 1_000_000) * 100) / 100 : null,
        hotFoodActual: bucket?.hasHotFoodActual ? hfActualRaw : null,
        hotFoodM: bucket?.hasHotFoodActual ? Math.round((hfActualRaw / 1_000_000) * 100) / 100 : null,
        achievementPct:
          hasActiveActual && activeBudgetRaw > 0
            ? (activeActualRaw / activeBudgetRaw) * 100
            : null,
        delta,
        deltaPct,
        direction,
      };
    });
  }, [salesRecords, monthPrefix, sectionFilter]);

  const monthlyTrendSummary = useMemo(() => {
    const withData = monthlyDailyTrend.filter((d) => d.actual !== null);
    if (withData.length === 0) {
      return {
        daysWithData: 0,
        upCount: 0,
        downCount: 0,
        avgDaily: 0,
        highest: null as (typeof monthlyDailyTrend)[number] | null,
        lowest: null as (typeof monthlyDailyTrend)[number] | null,
      };
    }
    let upCount = 0;
    let downCount = 0;
    let sum = 0;
    let highest = withData[0];
    let lowest = withData[0];
    withData.forEach((d) => {
      const val = d.actual ?? 0;
      sum += val;
      if (d.direction === 'up') upCount += 1;
      if (d.direction === 'down') downCount += 1;
      if (val > (highest.actual ?? 0)) highest = d;
      if (val < (lowest.actual ?? 0)) lowest = d;
    });
    return {
      daysWithData: withData.length,
      upCount,
      downCount,
      avgDaily: sum / withData.length,
      highest,
      lowest,
    };
  }, [monthlyDailyTrend]);

  const selectedDateAxisLabel = useMemo(() => {
    const match = monthlyDailyTrend.find((d) => d.dateISO === selectedDate);
    return match ? match.dateLabel : undefined;
  }, [monthlyDailyTrend, selectedDate]);

  // Share payload & rendered preview PNG
  const sharePayload = useMemo<SalesSharePayload>(() => {
    const scopeLabel =
      sectionFilter === 'ALL'
        ? `${COMBINED_SALES_LABEL} (Bakery & Hot Food)`
        : `Departemen ${sectionFilter}`;
    const selectedMtd =
      sectionFilter === 'Bakery'
        ? mtdStats.bakery
        : sectionFilter === 'Hot Food'
          ? mtdStats.hotFood
          : mtdStats.foodService;
    const selectedDaily =
      sectionFilter === 'Bakery'
        ? dailyStats.bakery
        : sectionFilter === 'Hot Food'
          ? dailyStats.hotFood
          : dailyStats.foodService;
    return {
      mode: shareMode,
      scopeLabel,
      selectedDate,
      monthLabel: currentMonthLabel,
      mtdRangeLabel,
      mtdBakery: mtdStats.bakery,
      mtdHotFood: mtdStats.hotFood,
      mtdFoodService: mtdStats.foodService,
      dailyBakery: dailyStats.bakery,
      dailyHotFood: dailyStats.hotFood,
      dailyFoodService: dailyStats.foodService,
      selectedMtd,
      selectedDaily,
      trendScopeLabel: sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter,
      dailyTrend: monthlyDailyTrend.map((d) => ({
        dateISO: d.dateISO,
        dateLabel: d.dateLabel,
        actual: d.actual,
        budget: d.budget,
        bakeryActual: d.bakeryActual,
        hotFoodActual: d.hotFoodActual,
        direction: d.direction,
      })),
      trendSummary: {
        daysWithData: monthlyTrendSummary.daysWithData,
        upCount: monthlyTrendSummary.upCount,
        downCount: monthlyTrendSummary.downCount,
        avgDaily: monthlyTrendSummary.avgDaily,
        highestLabel: monthlyTrendSummary.highest?.dateLabel,
        highestValue: monthlyTrendSummary.highest?.actual ?? undefined,
        lowestLabel: monthlyTrendSummary.lowest?.dateLabel,
        lowestValue: monthlyTrendSummary.lowest?.actual ?? undefined,
      },
    };
  }, [
    shareMode,
    sectionFilter,
    selectedDate,
    currentMonthLabel,
    mtdRangeLabel,
    mtdStats,
    dailyStats,
    monthlyDailyTrend,
    monthlyTrendSummary,
  ]);

  const sharePreviewUrl = useMemo(() => {
    if (!shareOpen) return '';
    try {
      return renderSalesShareCardDataUrl(sharePayload);
    } catch {
      return '';
    }
  }, [shareOpen, sharePayload]);

  const openShareModal = (mode: ShareCardMode = 'combined') => {
    setShareMode(mode);
    setShareOpen(true);
  };

  const handleShareImage = async () => {
    if (!sharePreviewUrl) return;
    setSharing(true);
    try {
      const fileName = `Sales_KPI_${shareMode}_${selectedDate}.png`;
      const file = await dataUrlToFile(sharePreviewUrl, fileName);
      const summaryText = buildWhatsAppSummaryText(sharePayload);

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `Sales KPI Food Service — ${formatDateID(selectedDate)}`,
          text: summaryText,
        });
        notify('success', 'Laporan gambar siap dibagikan ke WhatsApp.');
      } else {
        // Fallback: download PNG automatically and copy text summary
        const a = document.createElement('a');
        a.href = sharePreviewUrl;
        a.download = fileName;
        a.click();
        try {
          await navigator.clipboard.writeText(summaryText);
          notify('info', 'Gambar diunduh & ringkasan disalin. Lampirkan PNG tersebut di chat WhatsApp.');
        } catch {
          notify('info', 'Gambar PNG diunduh. Lampirkan file tersebut di chat WhatsApp Anda.');
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      notify('error', 'Gagal membagikan gambar. Gunakan tombol Unduh PNG atau Salin Gambar.');
    } finally {
      setSharing(false);
    }
  };

  const handleDownloadSharePng = () => {
    if (!sharePreviewUrl) return;
    const a = document.createElement('a');
    a.href = sharePreviewUrl;
    a.download = `Sales_KPI_${shareMode}_${selectedDate}.png`;
    a.click();
    notify('success', 'Gambar grafik berhasil diunduh (PNG).');
  };

  const handleCopyShareImage = async () => {
    if (!sharePreviewUrl) return;
    try {
      const res = await fetch(sharePreviewUrl);
      const blob = await res.blob();
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        notify('success', 'Gambar disalin. Tempel (Ctrl+V) langsung di WhatsApp Web.');
      } else {
        handleDownloadSharePng();
      }
    } catch {
      notify('info', 'Browser membatasi salin gambar otomatis. Gunakan tombol Unduh PNG.');
    }
  };

  // Input / Edit modal helpers (auto-prefills imported baseline targets by date + dept!)
  const openCreate = (presetDept?: SalesSection, presetDate?: string, quickActualOnly = false) => {
    const targetDate = presetDate || selectedDate;
    const targetDept = (presetDept || (sectionFilter !== 'ALL' ? sectionFilter : 'Bakery')) as SalesSection;
    const existing = recordByDateDept.get(`${targetDate}_${targetDept}`);

    setEditing(existing || null);
    setActualOnlyFocus(quickActualOnly && Boolean(existing));
    setForm({
      date: targetDate,
      departmentSection: targetDept,
      dailyBudget: existing ? String(existing.dailyBudget) : '',
      salesThisYear: existing && existing.salesThisYear > 0 ? String(existing.salesThisYear) : '',
      salesLastYear: existing ? String(existing.salesLastYear) : '',
      salesLastMonth:
        existing && typeof existing.salesLastMonth === 'number' && existing.salesLastMonth > 0
          ? String(existing.salesLastMonth)
          : '',
      notes: existing?.notes || '',
    });
    setModalOpen(true);
    if (quickActualOnly) {
      setTimeout(() => actualInputRef.current?.focus(), 120);
    }
  };

  const openEdit = (rec: SalesRecord) => {
    setEditing(rec);
    setActualOnlyFocus(false);
    setForm({
      date: rec.date,
      departmentSection: rec.departmentSection,
      dailyBudget: String(rec.dailyBudget),
      salesThisYear: String(rec.salesThisYear),
      salesLastYear: String(rec.salesLastYear),
      salesLastMonth:
        typeof rec.salesLastMonth === 'number' ? String(rec.salesLastMonth) : '',
      notes: rec.notes || '',
    });
    setModalOpen(true);
  };

  // When changing date or department in Create mode, pull any existing baseline automatically
  const syncFormWithBaseline = (nextDate: string, nextDept: SalesSection) => {
    const match = recordByDateDept.get(`${nextDate}_${nextDept}`);
    if (match) {
      setEditing(match);
      setForm((prev) => ({
        ...prev,
        date: nextDate,
        departmentSection: nextDept,
        dailyBudget: String(match.dailyBudget),
        salesThisYear: match.salesThisYear > 0 ? String(match.salesThisYear) : '',
        salesLastYear: String(match.salesLastYear),
        salesLastMonth:
          typeof match.salesLastMonth === 'number' && match.salesLastMonth > 0
            ? String(match.salesLastMonth)
            : '',
        notes: match.notes || '',
      }));
    } else {
      setEditing(null);
      setForm((prev) => ({ ...prev, date: nextDate, departmentSection: nextDept }));
    }
  };

  const previewMetrics = calcSalesMetrics(
    Number(form.salesThisYear || 0),
    Number(form.dailyBudget || 0),
    Number(form.salesLastYear || 0),
    Number(form.salesLastMonth || 0),
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const budget = Number(form.dailyBudget || 0);
    const actual = Number(form.salesThisYear || 0);
    const lastY = Number(form.salesLastYear || 0);
    const lastM = form.salesLastMonth === '' ? 0 : Number(form.salesLastMonth);

    if (!form.date || Number.isNaN(budget) || Number.isNaN(actual) || Number.isNaN(lastY) || Number.isNaN(lastM)) {
      notify('error', 'Mohon lengkapi semua nominal penjualan dengan angka yang valid.');
      return;
    }
    if (budget < 0 || actual < 0 || lastY < 0 || lastM < 0) {
      notify('error', 'Nominal penjualan tidak boleh bernilai negatif.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const secSlug = form.departmentSection.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const existing = editing || recordByDateDept.get(`${form.date}_${form.departmentSection}`) || null;
      const id = existing ? existing.id : `sales_${form.date}_${secSlug}`;
      await saveDocument(
        'salesRecords',
        id,
        {
          date: form.date,
          departmentSection: form.departmentSection,
          dailyBudget: budget,
          salesThisYear: actual,
          salesLastYear: lastY,
          salesLastMonth: lastM,
          notes: form.notes.trim().slice(0, 500),
          createdByUid: existing ? existing.createdByUid : user.uid,
          createdByName: existing ? existing.createdByName : user.displayName,
          isDemo: existing ? existing.isDemo === true : false,
          ...(existing ? {} : { createdAt: now }),
          updatedAt: now,
        },
        !existing,
      );
      await logAudit({
        action: existing ? 'UPDATE_SALES' : 'CREATE_SALES',
        module: 'KPI Penjualan',
        entityId: id,
        summary: `${existing ? 'Memperbarui' : 'Menginput'} penjualan ${form.departmentSection} tanggal ${form.date}: Aktual ${formatIDR(actual)}.`.slice(0, 500),
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Data penjualan harian berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan catatan penjualan. Periksa izin akses Anda.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('salesRecords', deleting.id);
      await onRefresh();
      setDeleting(null);
      notify('success', 'Catatan penjualan berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus catatan penjualan.');
    } finally {
      setSaving(false);
    }
  };

  // Excel template & baseline import handlers
  const handleDownloadTemplate = async () => {
    try {
      await downloadSalesKpiTemplate(monthPrefix, salesRecords);
      notify('info', `Template Excel target penjualan (${currentMonthLabel}) berhasil diunduh.`);
    } catch {
      notify('error', 'Gagal membuat template Excel KPI Penjualan.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      notify('error', 'Format file tidak didukung. Gunakan file Excel (.xlsx, .xls) atau CSV.');
      return;
    }
    try {
      const parsed = await parseSalesBaselineExcel(file, salesRecords);
      if (parsed.length === 0) {
        notify('error', 'Tidak ada data Budget / Last Year / Last Month yang terisi di file Excel.');
        return;
      }
      setImportFileName(file.name);
      setImportRows(parsed);
      setImportModalOpen(true);
    } catch (err) {
      notify(
        'error',
        err instanceof Error ? err.message : 'Gagal membaca file Excel. Pastikan sesuai template.',
      );
    }
  };

  const importSummary = useMemo(() => {
    const valid = importRows.filter((r) => !r.error);
    const toCreate = valid.filter((r) => !r.existingId);
    const toUpdate = valid.filter((r) => Boolean(r.existingId));
    const errors = importRows.filter((r) => Boolean(r.error));
    return { valid, toCreate, toUpdate, errors };
  }, [importRows]);

  const handleConfirmImport = async () => {
    if (importSummary.valid.length === 0) return;
    setImporting(true);
    try {
      const now = new Date().toISOString();
      const bakeryCount = importSummary.valid.filter((r) => r.departmentSection === 'Bakery').length;
      const hotFoodCount = importSummary.valid.filter((r) => r.departmentSection === 'Hot Food').length;
      const importedDates = importSummary.valid.map((r) => r.date).sort();
      const importedMonth = importedDates[0]?.slice(0, 7);

      const payload = importSummary.valid.map((r) => {
        const existing = recordByDateDept.get(`${r.date}_${r.departmentSection}`);
        const secSlug = r.departmentSection.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const id = existing ? existing.id : `sales_${r.date}_${secSlug}`;
        const nextActual =
          typeof r.actualSales === 'number'
            ? r.actualSales
            : existing
              ? existing.salesThisYear
              : 0;
        return {
          id,
          data: {
            date: r.date,
            departmentSection: r.departmentSection,
            dailyBudget: r.dailyBudget,
            // Preserve existing Actual Daily Sales unless explicitly provided in the file
            salesThisYear: nextActual,
            salesLastYear: r.salesLastYear,
            salesLastMonth: r.salesLastMonth,
            notes: existing?.notes || '',
            createdByUid: existing?.createdByUid || user.uid,
            createdByName: (existing?.createdByName || user.displayName || 'Staff').slice(0, 120),
            isDemo: existing ? existing.isDemo === true : false,
            ...(existing?.createdAt ? { createdAt: existing.createdAt } : { createdAt: now }),
            updatedAt: now,
          },
        };
      });
      const count = await batchUpsertSalesRecords(payload);
      await logAudit({
        action: 'IMPORT_SALES_BASELINE_EXCEL',
        module: 'KPI Penjualan',
        summary: `Mengimpor ${count} data Sales KPI (Bakery: ${bakeryCount}, Hot Food: ${hotFoodCount}) dari "${importFileName}".`.slice(
          0,
          500,
        ),
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setSectionFilter('ALL');
      if (importedMonth && importedMonth !== monthPrefix) {
        const today = todayISO();
        if (today.startsWith(`${importedMonth}-`)) {
          setSelectedDate(today);
        } else {
          setSelectedDate(importedDates[importedDates.length - 1] || importedDates[0]);
        }
      }
      setImportModalOpen(false);
      setImportRows([]);
      const parts: string[] = [];
      if (bakeryCount > 0) parts.push(`Bakery: ${bakeryCount} hari`);
      if (hotFoodCount > 0) parts.push(`Hot Food: ${hotFoodCount} hari`);
      notify(
        'success',
        `${count} data berhasil disinkronkan dari 1 file (${parts.join(' · ')}).`,
      );
    } catch {
      notify(
        'error',
        'Gagal mengimpor data ke database. Pastikan Anda memiliki izin Supervisor/Manager untuk seluruh baris.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleExportExcel = () => {
    const rows: Record<string, string | number>[] = filteredRecords.map((r) => {
      const lm = getEffectiveLastMonth(r);
      const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear, lm);
      return {
        Tanggal: r.date,
        Departemen: r.departmentSection,
        Budget: r.dailyBudget,
        'Last Year (LY)': r.salesLastYear,
        'Last Month (LM)': lm,
        Actual: r.salesThisYear,
        'Var vs Budget': m.salesVsBudget,
        'Achievement (%)': Number(m.budgetAchievement.toFixed(1)),
        'Var vs LY': m.salesVsLastYear,
        'Growth YoY (%)': Number(m.salesGrowth.toFixed(1)),
        'Var vs LM': m.salesVsLastMonth,
        'Growth MoM (%)': Number(m.salesGrowthMoM.toFixed(1)),
        'Diinput Oleh': r.createdByName,
      };
    });
    if (sectionFilter === 'ALL' && period === 'mtd') {
      const fs = mtdStats.foodService;
      rows.push({
        Tanggal: `MTD s/d ${selectedDate}`,
        Departemen: `${COMBINED_SALES_LABEL} (Total)`,
        Budget: fs.budget,
        'Last Year (LY)': fs.lastYear,
        'Last Month (LM)': fs.lastMonth,
        Actual: fs.actual,
        'Var vs Budget': fs.varBudget,
        'Achievement (%)': Number(fs.achievementPct.toFixed(1)),
        'Var vs LY': fs.varLY,
        'Growth YoY (%)': Number(fs.growthYoY.toFixed(1)),
        'Var vs LM': fs.varLM,
        'Growth MoM (%)': Number(fs.growthMoM.toFixed(1)),
        'Diinput Oleh': 'Kalkulasi Otomatis',
      });
    }
    exportToExcel(
      `Laporan_KPI_Penjualan_${sectionFilter === 'ALL' ? 'Food_Service' : sectionFilter}_${period}_${selectedDate}.xlsx`,
      'Sales KPI',
      rows,
    );
  };

  const handleExportPDF = () => {
    const body = filteredRecords.map((r) => {
      const lm = getEffectiveLastMonth(r);
      const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear, lm);
      return [
        r.date,
        r.departmentSection,
        formatIDR(r.dailyBudget, true),
        formatIDR(r.salesLastYear, true),
        formatIDR(lm, true),
        formatIDR(r.salesThisYear, true),
        formatPct(m.budgetAchievement),
        formatPct(m.salesGrowth, true),
        formatPct(m.salesGrowthMoM, true),
      ];
    });
    exportToPDF(
      `Laporan_KPI_Penjualan_${sectionFilter === 'ALL' ? 'Food_Service' : sectionFilter}_${period}_${selectedDate}.pdf`,
      `Laporan KPI Penjualan — ${sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter}`,
      `Periode: ${period.toUpperCase()} · Acuan: ${selectedDate} · ${mtdRangeLabel}`,
      ['Tanggal', 'Dept', 'Budget', 'LY', 'LM', 'Actual', 'Ach %', 'YoY %', 'MoM %'],
      body,
    );
  };

  const whatsappTextUrl = `https://wa.me/?text=${encodeURIComponent(buildWhatsAppSummaryText(sharePayload))}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="KPI Penjualan"
        subtitle="Pantau performa Month-to-Date & harian Bakery vs Hot Food di bawah divisi Food Service."
        action={
          <>
            <button
              type="button"
              onClick={() => openShareModal('combined')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-4 h-4" />
              <span>Share to WhatsApp</span>
            </button>
            {canInputSales && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className={btnSecondaryClass}
                  title="Unduh 1 file template gabungan untuk Bakery & Hot Food sekaligus"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Template Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`${btnSecondaryClass} border-[#D4AF37]/40 text-[#E5C158]`}
                  title="Unggah 1 file untuk otomatis mengisi data Bakery & Hot Food sekaligus"
                >
                  <Upload className="w-4 h-4" />
                  <span>Impor Excel</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={handleImportFile}
                />
              </>
            )}
            {filteredRecords.length > 0 && (
              <>
                <button type="button" onClick={handleExportExcel} className={btnSecondaryClass}>
                  <Download className="w-4 h-4" />
                  <span>Export</span>
                </button>
                <button type="button" onClick={handleExportPDF} className={btnSecondaryClass}>
                  <FileText className="w-4 h-4" />
                  <span>PDF</span>
                </button>
              </>
            )}
            {canInputSales && (
              <button type="button" onClick={() => openCreate()} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Input Penjualan</span>
              </button>
            )}
          </>
        }
      />

      {/* Filter & Reference Date Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45] self-start">
          {(
            [
              { id: 'mtd', label: 'MTD' },
              { id: 'daily', label: 'Harian' },
              { id: 'weekly', label: '7 Hari' },
              { id: 'yearly', label: 'Tahunan' },
            ] as Array<{ id: PeriodFilter; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setPeriod(t.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                period === t.id
                  ? 'bg-[#D4AF37] text-[#0B1120] font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span className="whitespace-nowrap">Tanggal acuan</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className={`${inputClass} w-auto`}
              aria-label="Tanggal acuan"
            />
          </div>
          <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45]">
            {(
              [
                { id: 'ALL', label: COMBINED_SALES_LABEL },
                { id: 'Bakery', label: 'Bakery' },
                { id: 'Hot Food', label: 'Hot Food' },
              ] as Array<{ id: 'ALL' | SalesSection; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSectionFilter(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  sectionFilter === item.id
                    ? 'bg-[#3B82F6] text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 1: Daily Achievement (Actual vs Daily Budget) */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Daily Achievement · {formatDateID(selectedDate)}
            </h2>
            <p className="text-xs text-slate-400">
              Perbandingan penjualan aktual harian terhadap target budget harian.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openShareModal('daily')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Bagikan Grafik Harian</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[
            {
              key: 'Bakery' as const,
              title: 'Bakery',
              subtitle: 'Departemen Bakery',
              data: dailyStats.bakery,
              barColor: 'bg-[#D4AF37]',
              valueColor: 'text-[#E5C158]',
            },
            {
              key: 'Hot Food' as const,
              title: 'Hot Food',
              subtitle: 'Departemen Hot Food',
              data: dailyStats.hotFood,
              barColor: 'bg-[#3B82F6]',
              valueColor: 'text-sky-400',
            },
            {
              key: 'ALL' as const,
              title: COMBINED_SALES_LABEL,
              subtitle: 'Gabungan Bakery + Hot Food',
              data: dailyStats.foodService,
              barColor: 'bg-emerald-500',
              valueColor: 'text-emerald-400',
            },
          ].map((item) => {
            const d = item.data;
            const reached = d.budget > 0 && d.actual >= d.budget;
            const statusText =
              d.budget === 0 && d.actual === 0
                ? 'Belum ada data'
                : d.hasBaselineOnly
                  ? 'Menunggu input aktual'
                  : reached
                    ? 'Target tercapai'
                    : 'Di bawah target';
            return (
              <div
                key={item.key}
                className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{item.title}</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {item.subtitle} · {statusText}
                    </p>
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                      d.budget === 0
                        ? 'text-slate-500'
                        : reached
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                    }`}
                  >
                    {formatPct(d.achievementPct)}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`font-mono text-2xl font-semibold tabular-nums ${item.valueColor}`}>
                      {formatIDR(d.actual, true)}
                    </span>
                    <span
                      className={`font-mono text-xs font-medium tabular-nums ${
                        d.varBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {fmtSignedIDR(d.varBudget, true)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#1E293B] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${reached ? 'bg-emerald-500' : item.barColor}`}
                      style={{ width: `${Math.min(100, Math.max(0, d.achievementPct))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>Budget {formatIDR(d.budget, true)}</span>
                    <span>
                      YoY {formatPct(d.growthYoY, true)} · MoM {formatPct(d.growthMoM, true)}
                    </span>
                  </div>
                </div>

                {canInputSales && item.key !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => openCreate(item.key, selectedDate, true)}
                    className="w-full py-2 px-3 rounded-lg text-xs font-medium bg-[#0F172A] border border-[#1F2D45] hover:border-[#D4AF37]/50 text-slate-200 hover:text-[#E5C158] transition-colors cursor-pointer"
                  >
                    {d.hasBaselineOnly
                      ? `Input Aktual ${item.title}`
                      : d.actual > 0
                        ? `Perbarui Aktual ${item.title}`
                        : `Input Penjualan ${item.title}`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: Month-to-Date (MTD) Performance & Bakery vs Hot Food Comparison */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Month-to-Date (MTD) Sales · {currentMonthLabel}
            </h2>
            <p className="text-xs text-slate-400">
              Akumulasi {mtdRangeLabel} dibandingkan Budget, Last Year (LY), dan Last Month (LM).
            </p>
          </div>
          <button
            type="button"
            onClick={() => openShareModal('mtd')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Bagikan Grafik MTD</span>
          </button>
        </div>

        {/* Food Service Division Mix Strip */}
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Divisi {COMBINED_SALES_LABEL} — Kontribusi Bakery vs Hot Food (MTD)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                Total Aktual {formatIDR(mtdStats.foodService.actual)} · Budget{' '}
                {formatIDR(mtdStats.foodService.budget)} · Pencapaian{' '}
                <span className={mtdStats.foodService.achievementPct >= 100 ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                  {formatPct(mtdStats.foodService.achievementPct)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs tabular-nums">
              <span className="text-[#E5C158] font-medium">
                Bakery {formatPct(mtdStats.bakery.sharePct || 0)}
              </span>
              <span className="text-sky-400 font-medium">
                Hot Food {formatPct(mtdStats.hotFood.sharePct || 0)}
              </span>
            </div>
          </div>
          <div className="h-3 w-full rounded-full bg-[#1E293B] overflow-hidden flex">
            <div
              className="h-full bg-[#D4AF37] transition-all"
              style={{ width: `${Math.min(100, Math.max(0, mtdStats.bakery.sharePct || 0))}%` }}
            />
            <div
              className="h-full bg-[#3B82F6] transition-all"
              style={{ width: `${Math.min(100, Math.max(0, mtdStats.hotFood.sharePct || 0))}%` }}
            />
          </div>
        </div>

        {/* MTD Detailed Comparison Matrix Table */}
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-slate-400 font-medium">
                  <th className="py-3 px-4 min-w-[140px]">Departemen</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Budget MTD</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Last Year MTD</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Last Month MTD</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Actual MTD</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Var vs Budget</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Var vs LY (YoY)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Var vs LM (MoM)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {[
                  {
                    row: mtdStats.bakery,
                    highlight: 'text-[#E5C158]',
                    isTotal: false,
                  },
                  {
                    row: mtdStats.hotFood,
                    highlight: 'text-sky-400',
                    isTotal: false,
                  },
                  {
                    row: mtdStats.foodService,
                    highlight: 'text-emerald-400',
                    isTotal: true,
                  },
                ].map(({ row, highlight, isTotal }) => (
                  <tr
                    key={row.label}
                    className={
                      isTotal
                        ? 'bg-[#0F172A]/80 font-semibold'
                        : 'hover:bg-[#1E293B]/35 transition-colors'
                    }
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() =>
                          setSectionFilter(
                            row.label === 'Bakery'
                              ? 'Bakery'
                              : row.label === 'Hot Food'
                                ? 'Hot Food'
                                : 'ALL',
                          )
                        }
                        className={`text-left font-semibold cursor-pointer hover:underline ${highlight}`}
                      >
                        {row.label}
                      </button>
                      <div className="text-[11px] font-normal text-slate-400 tabular-nums">
                        Avg/hari {formatIDR(row.dailyAvg, true)} · {row.daysCount} hari aktual
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      {formatIDR(row.budget, true)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatIDR(row.lastYear, true)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatIDR(row.lastMonth, true)}
                    </td>
                    <td className={`py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${highlight}`}>
                      {formatIDR(row.actual, true)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={row.varBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {fmtSignedIDR(row.varBudget, true)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Ach {formatPct(row.achievementPct)} ({formatPct(row.varBudgetPct, true)})
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={row.varLY >= 0 ? 'text-sky-400' : 'text-rose-400'}>
                        {fmtSignedIDR(row.varLY, true)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatPct(row.growthYoY, true)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className={row.varLM >= 0 ? 'text-violet-300' : 'text-rose-400'}>
                        {fmtSignedIDR(row.varLM, true)}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {formatPct(row.growthMoM, true)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      {isTotal ? '100,0%' : formatPct(row.sharePct || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 3: Full-Month Daily Sales Trend Line Chart */}
      <section className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-100">
              Grafik Garis Tren Penjualan Harian — {currentMonthLabel}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Pantau kenaikan dan penurunan penjualan setiap tanggal (
              {sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter}) sepanjang bulan
              {trendViewMode === 'total' ? ' · Hijau naik, merah turun dibanding hari sebelumnya' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 self-start shrink-0">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0F172A] border border-[#1F2D45]">
              <button
                type="button"
                onClick={() => setTrendViewMode('total')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trendViewMode === 'total'
                    ? 'bg-[#1E293B] text-[#E5C158]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Total &amp; Budget
              </button>
              <button
                type="button"
                onClick={() => setTrendViewMode('dept')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  trendViewMode === 'dept'
                    ? 'bg-[#1E293B] text-[#E5C158]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Bakery vs Hot Food
              </button>
            </div>
            <button
              type="button"
              onClick={() => openShareModal('trend')}
              className="p-2 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-[#1E293B] border border-[#1F2D45] cursor-pointer"
              title="Bagikan grafik tren harian ke WhatsApp"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {monthlyTrendSummary.daysWithData > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400 border-t border-b border-[#1F2D45] py-2.5 tabular-nums">
            <span>
              <span className="text-slate-300 font-medium">{monthlyTrendSummary.daysWithData}</span>{' '}
              hari terisi
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-emerald-400 font-medium">
              ▲ {monthlyTrendSummary.upCount} hari naik
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span className="text-rose-400 font-medium">
              ▼ {monthlyTrendSummary.downCount} hari turun
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <span>
              Rata-rata:{' '}
              <span className="text-slate-200 font-mono font-medium">
                {formatIDR(monthlyTrendSummary.avgDaily, true)}
              </span>
            </span>
            {monthlyTrendSummary.highest && (
              <>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span>
                  Tertinggi:{' '}
                  <span className="text-emerald-300 font-mono font-medium">
                    {formatIDR(monthlyTrendSummary.highest.actual ?? 0, true)}
                  </span>{' '}
                  <span className="text-slate-400">({monthlyTrendSummary.highest.dateLabel})</span>
                </span>
              </>
            )}
            {monthlyTrendSummary.lowest && (
              <>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span>
                  Terendah:{' '}
                  <span className="text-rose-300 font-mono font-medium">
                    {formatIDR(monthlyTrendSummary.lowest.actual ?? 0, true)}
                  </span>{' '}
                  <span className="text-slate-400">({monthlyTrendSummary.lowest.dateLabel})</span>
                </span>
              </>
            )}
          </div>
        )}

        {monthlyTrendSummary.daysWithData === 0 &&
        monthlyDailyTrend.every((d) => d.budget === null) ? (
          <div className="h-56 flex items-center justify-center rounded-lg bg-[#0F172A] border border-dashed border-[#1F2D45] px-4 text-center">
            <p className="text-xs text-slate-400">
              Belum ada data penjualan maupun target budget untuk {currentMonthLabel}. Impor
              Template Excel atau input penjualan harian untuk menampilkan grafik tren.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="h-80 min-w-[760px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={monthlyDailyTrend}
                  margin={{ top: 14, right: 18, left: 6, bottom: 18 }}
                >
                  <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="dateLabel"
                    interval={0}
                    angle={-40}
                    textAnchor="end"
                    height={52}
                    tick={{ fill: '#94A3B8', fontSize: 10 }}
                    stroke="#334155"
                  />
                  <YAxis
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11 }}
                    width={62}
                    tickFormatter={(v: number) => `${v} jt`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const pt = payload[0].payload as (typeof monthlyDailyTrend)[number];
                      return (
                        <div className="rounded-lg bg-[#0F172A] border border-[#293548] p-3 text-xs shadow-xl min-w-[220px] space-y-1.5">
                          <div className="font-semibold text-slate-100 border-b border-[#1F2D45] pb-1">
                            {pt.fullDate}
                          </div>
                          {trendViewMode === 'total' ? (
                            <>
                              <div className="flex items-center justify-between gap-4 tabular-nums">
                                <span className="text-slate-400">Aktual</span>
                                <span className="font-mono font-semibold text-[#E5C158]">
                                  {pt.actual !== null ? formatIDR(pt.actual) : 'Belum diisi'}
                                </span>
                              </div>
                              {pt.actual !== null && pt.delta !== null && (
                                <div className="flex items-center justify-between gap-4 tabular-nums">
                                  <span className="text-slate-400">vs Hari Sebelumnya</span>
                                  <span
                                    className={`font-mono font-semibold ${
                                      pt.direction === 'up'
                                        ? 'text-emerald-400'
                                        : pt.direction === 'down'
                                          ? 'text-rose-400'
                                          : 'text-slate-300'
                                    }`}
                                  >
                                    {pt.direction === 'up'
                                      ? '▲ '
                                      : pt.direction === 'down'
                                        ? '▼ '
                                        : ''}
                                    {fmtSignedIDR(pt.delta, true)}
                                    {pt.deltaPct !== null ? ` (${formatPct(pt.deltaPct, true)})` : ''}
                                  </span>
                                </div>
                              )}
                              {pt.actual !== null && pt.direction === 'start' && (
                                <div className="text-[11px] text-slate-400">
                                  Titik awal pencatatan bulan ini
                                </div>
                              )}
                              <div className="flex items-center justify-between gap-4 tabular-nums">
                                <span className="text-slate-400">Budget</span>
                                <span className="font-mono text-slate-200">
                                  {pt.budget !== null ? formatIDR(pt.budget) : '-'}
                                </span>
                              </div>
                              {pt.achievementPct !== null && (
                                <div className="flex items-center justify-between gap-4 tabular-nums">
                                  <span className="text-slate-400">Achievement</span>
                                  <span
                                    className={`font-mono font-semibold ${
                                      pt.achievementPct >= 100 ? 'text-emerald-400' : 'text-amber-400'
                                    }`}
                                  >
                                    {formatPct(pt.achievementPct)}
                                  </span>
                                </div>
                              )}
                              {sectionFilter === 'ALL' && (pt.bakeryActual !== null || pt.hotFoodActual !== null) && (
                                <div className="pt-1 border-t border-[#1F2D45] space-y-1 text-[11px] tabular-nums">
                                  <div className="flex justify-between gap-4">
                                    <span className="text-slate-400">Bakery</span>
                                    <span className="font-mono text-amber-300">
                                      {pt.bakeryActual !== null ? formatIDR(pt.bakeryActual) : '-'}
                                    </span>
                                  </div>
                                  <div className="flex justify-between gap-4">
                                    <span className="text-slate-400">Hot Food</span>
                                    <span className="font-mono text-blue-300">
                                      {pt.hotFoodActual !== null ? formatIDR(pt.hotFoodActual) : '-'}
                                    </span>
                                  </div>
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="space-y-1 tabular-nums">
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-400">Bakery</span>
                                <span className="font-mono font-semibold text-[#D4AF37]">
                                  {pt.bakeryActual !== null ? formatIDR(pt.bakeryActual) : 'Belum diisi'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-400">Hot Food</span>
                                <span className="font-mono font-semibold text-blue-400">
                                  {pt.hotFoodActual !== null ? formatIDR(pt.hotFoodActual) : 'Belum diisi'}
                                </span>
                              </div>
                              {(pt.bakeryActual !== null || pt.hotFoodActual !== null) && (
                                <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#1F2D45]">
                                  <span className="text-slate-400">Total Food Service</span>
                                  <span className="font-mono font-semibold text-emerald-400">
                                    {formatIDR((pt.bakeryActual ?? 0) + (pt.hotFoodActual ?? 0))}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                  {selectedDateAxisLabel && (
                    <ReferenceLine
                      x={selectedDateAxisLabel}
                      stroke="#D4AF37"
                      strokeDasharray="3 3"
                      strokeOpacity={0.7}
                    />
                  )}
                  {trendViewMode === 'total' ? (
                    <>
                      <Line
                        type="monotone"
                        dataKey="budgetM"
                        name="Budget Harian (jt Rp)"
                        stroke="#64748B"
                        strokeWidth={1.75}
                        strokeDasharray="5 4"
                        dot={false}
                        activeDot={{ r: 4, fill: '#94A3B8' }}
                        connectNulls
                      />
                      <Line
                        type="monotone"
                        dataKey="actualM"
                        name={`Penjualan Aktual (${sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter})`}
                        stroke="#E5C158"
                        strokeWidth={2.5}
                        connectNulls={false}
                        activeDot={{ r: 6, stroke: '#0F172A', strokeWidth: 2 }}
                        dot={(dotProps) => {
                          const { cx, cy, payload: pt, index } = dotProps;
                          if (cx === undefined || cy === undefined || !pt || pt.actual === null) {
                            return <g key={`empty-${index}`} />;
                          }
                          const fill =
                            pt.direction === 'up'
                              ? '#10B981'
                              : pt.direction === 'down'
                                ? '#F43F5E'
                                : '#E5C158';
                          return (
                            <circle
                              key={`dot-${pt.dateISO}`}
                              cx={cx}
                              cy={cy}
                              r={4.2}
                              fill={fill}
                              stroke="#0F172A"
                              strokeWidth={1.5}
                            />
                          );
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <Line
                        type="monotone"
                        dataKey="bakeryM"
                        name="Bakery (jt Rp)"
                        stroke="#D4AF37"
                        strokeWidth={2.4}
                        connectNulls={false}
                        dot={{ r: 3.5, fill: '#D4AF37', stroke: '#0F172A', strokeWidth: 1.2 }}
                        activeDot={{ r: 5.5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="hotFoodM"
                        name="Hot Food (jt Rp)"
                        stroke="#3B82F6"
                        strokeWidth={2.4}
                        connectNulls={false}
                        dot={{ r: 3.5, fill: '#3B82F6', stroke: '#0F172A', strokeWidth: 1.2 }}
                        activeDot={{ r: 5.5 }}
                      />
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>

      {/* SECTION 4: Interactive Charts (MTD, Daily Achievement, Bakery vs Hot Food, YoY/MoM Trend) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Perbandingan MTD: Bakery, Hot Food &amp; Food Service (juta Rp)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Budget vs Last Year vs Last Month vs Actual ({currentMonthLabel})
              </p>
            </div>
            <button
              type="button"
              onClick={() => openShareModal('mtd')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-[#1E293B] cursor-pointer"
              title="Bagikan grafik MTD ke WhatsApp"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mtdComparisonChart}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="departemen" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Budget" fill="#475569" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Last Year" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Last Month" fill="#A855F7" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Actual" fill="#D4AF37" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Pencapaian Harian vs Budget ({sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter}, juta Rp)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Aktual harian dibandingkan target budget per tanggal
              </p>
            </div>
            <button
              type="button"
              onClick={() => openShareModal('daily')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-[#1E293B] cursor-pointer"
              title="Bagikan grafik harian ke WhatsApp"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailySeries}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="tanggal" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Budget" fill="#334155" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Actual" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">
            Perbandingan Harian Bakery vs Hot Food (juta Rp)
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            Aktual penjualan harian kedua departemen dalam divisi {COMBINED_SALES_LABEL}
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deptDailyHeadToHead}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="tanggal" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="Bakery" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Hot Food" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">
            Tren Achievement (%) &amp; Perbandingan LY / LM
          </h3>
          <p className="text-xs text-slate-400 mb-4">
            Garis putus menandai batas target 100% pencapaian harian
          </p>
          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailySeries}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="tanggal" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} unit="%" />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <ReferenceLine y={100} stroke="#10B981" strokeDasharray="4 4" />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line
                  type="monotone"
                  dataKey="Achievement"
                  name="Achievement %"
                  stroke="#E5C158"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* SECTION 4: Detailed Daily Records Table */}
      {filteredRecords.length === 0 ? (
        <EmptyState
          title="Belum Ada Data Penjualan pada Periode Ini"
          description="Unduh Template Excel untuk mengimpor Budget, Last Year, dan Last Month sekaligus, atau input penjualan harian langsung."
          action={
            canInputSales ? (
              <div className="flex flex-wrap gap-2 justify-center">
                <button type="button" onClick={handleDownloadTemplate} className={btnSecondaryClass}>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Template Excel</span>
                </button>
                <button type="button" onClick={() => openCreate()} className={btnPrimaryClass}>
                  <Plus className="w-4 h-4" />
                  <span>Input Penjualan</span>
                </button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1F2D45] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Rincian Penjualan Harian</h3>
            <span className="text-xs text-slate-400 tabular-nums">{filteredRecords.length} baris</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1F2D45] text-slate-400 bg-[#0F172A] font-medium">
                  <th className="py-3 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-3 px-3 whitespace-nowrap">Dept</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Budget</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">LY</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">LM</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Actual</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">vs Budget</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Ach %</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">YoY %</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">MoM %</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filteredRecords.map((r) => {
                  const lm = getEffectiveLastMonth(r);
                  const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear, lm);
                  const canEdit = isMgrOrAdmin || (canInputSales && r.createdByUid === user.uid);
                  const awaitingActual = r.dailyBudget > 0 && r.salesThisYear === 0;
                  return (
                    <tr key={r.id} className="hover:bg-[#1E293B]/40 transition-colors">
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-200 tabular-nums">
                        {formatDateID(r.date)}
                        {r.isDemo && <span className="ml-1.5 text-[10px] text-amber-400/90">Contoh</span>}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-medium whitespace-nowrap ${
                          r.departmentSection === 'Bakery' ? 'text-[#E5C158]' : 'text-sky-400'
                        }`}
                      >
                        {r.departmentSection}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                        {formatIDR(r.dailyBudget, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {formatIDR(r.salesLastYear, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {formatIDR(lm, true)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                        {awaitingActual ? (
                          <span className="text-slate-500 font-normal">Belum input</span>
                        ) : (
                          <span className="text-slate-100">{formatIDR(r.salesThisYear, true)}</span>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          m.salesVsBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {fmtSignedIDR(m.salesVsBudget, true)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          m.budgetAchievement >= 100 ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {formatPct(m.budgetAchievement)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          m.salesGrowth >= 0 ? 'text-sky-400' : 'text-rose-400'
                        }`}
                      >
                        {formatPct(m.salesGrowth, true)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          m.salesGrowthMoM >= 0 ? 'text-violet-300' : 'text-rose-400'
                        }`}
                      >
                        {formatPct(m.salesGrowthMoM, true)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(r)}
                              title="Ubah / Input Aktual"
                              className="p-1.5 rounded-md text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {isMgrOrAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleting(r)}
                              title="Hapus"
                              className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Input / Edit Sales Modal (auto-fills imported Budget/LY/LM) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          actualOnlyFocus
            ? `Input Aktual Harian — ${form.departmentSection}`
            : editing
              ? 'Perbarui Data Penjualan'
              : 'Input Penjualan Harian'
        }
        subtitle={
          editing
            ? 'Target Budget, Last Year, dan Last Month sudah terisi otomatis — Anda cukup memasukkan Aktual Harian.'
            : 'Selisih (+/-), pencapaian %, YoY %, dan MoM % dihitung otomatis.'
        }
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Tanggal Penjualan *">
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => syncFormWithBaseline(e.target.value, form.departmentSection)}
                className={inputClass}
              />
            </InputField>
            <InputField label="Departemen *">
              <select
                value={form.departmentSection}
                onChange={(e) =>
                  syncFormWithBaseline(form.date, e.target.value as SalesSection)
                }
                className={inputClass}
              >
                {SALES_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </InputField>
          </div>

          <InputField label="Actual Daily Sales / Aktual Harian (Rp) *">
            <input
              ref={actualInputRef}
              type="number"
              min="0"
              required
              value={form.salesThisYear}
              onChange={(e) => setForm({ ...form, salesThisYear: e.target.value })}
              placeholder="Contoh: 19200000"
              className={`${inputClass} font-mono tabular-nums text-base border-[#D4AF37]/50`}
            />
          </InputField>

          <div className="grid sm:grid-cols-3 gap-3">
            <InputField label="Daily Budget (Rp)">
              <input
                type="number"
                min="0"
                value={form.dailyBudget}
                onChange={(e) => setForm({ ...form, dailyBudget: e.target.value })}
                placeholder="0"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </InputField>
            <InputField label="Last Year / LY (Rp)">
              <input
                type="number"
                min="0"
                value={form.salesLastYear}
                onChange={(e) => setForm({ ...form, salesLastYear: e.target.value })}
                placeholder="0"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </InputField>
            <InputField label="Last Month / LM (Rp)">
              <input
                type="number"
                min="0"
                value={form.salesLastMonth}
                onChange={(e) => setForm({ ...form, salesLastMonth: e.target.value })}
                placeholder="0"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </InputField>
          </div>

          {/* Live Calculation Preview */}
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-lg bg-[#0B1120] border border-[#1F2D45]">
            <div>
              <p className="text-[11px] text-slate-400">vs Budget</p>
              <p
                className={`text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                  previewMetrics.salesVsBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {fmtSignedIDR(previewMetrics.salesVsBudget)}
              </p>
              <p className="text-[10px] text-slate-400 tabular-nums">
                Ach {formatPct(previewMetrics.budgetAchievement)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">vs Last Year</p>
              <p
                className={`text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                  previewMetrics.salesVsLastYear >= 0 ? 'text-sky-400' : 'text-rose-400'
                }`}
              >
                {fmtSignedIDR(previewMetrics.salesVsLastYear)}
              </p>
              <p className="text-[10px] text-slate-400 tabular-nums">
                {formatPct(previewMetrics.salesGrowth, true)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">vs Last Month</p>
              <p
                className={`text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                  previewMetrics.salesVsLastMonth >= 0 ? 'text-violet-300' : 'text-rose-400'
                }`}
              >
                {fmtSignedIDR(previewMetrics.salesVsLastMonth)}
              </p>
              <p className="text-[10px] text-slate-400 tabular-nums">
                {formatPct(previewMetrics.salesGrowthMoM, true)}
              </p>
            </div>
          </div>

          <InputField label="Catatan Operasional">
            <textarea
              rows={2}
              maxLength={500}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Catatan promo, stok, atau cuaca..."
              className={inputClass}
            />
          </InputField>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : 'Simpan Data'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Excel Baseline Import Preview Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importing) setImportModalOpen(false);
        }}
        title="Pratinjau Impor Target Sales KPI (Excel)"
        subtitle="Nilai Aktual Harian yang sudah diinput di aplikasi tidak akan terhapus."
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-300">
            File: <strong className="text-slate-100">{importFileName}</strong> · {importRows.length} entri terdeteksi
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                {importSummary.toCreate.length}
              </p>
              <p className="text-[11px] text-slate-400">Tanggal Baru</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-sky-400 tabular-nums">
                {importSummary.toUpdate.length}
              </p>
              <p className="text-[11px] text-slate-400">Perbarui Target</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-rose-400 tabular-nums">
                {importSummary.errors.length}
              </p>
              <p className="text-[11px] text-slate-400">Perlu Perbaikan</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#D4AF37]/40 py-2.5">
              <p className="font-mono text-lg font-semibold text-[#E5C158] tabular-nums">
                {importSummary.valid.length}
              </p>
              <p className="text-[11px] text-slate-400">Siap Sinkron</p>
            </div>
          </div>
          <p className="text-xs text-slate-400 tabular-nums">
            Terdeteksi otomatis:{' '}
            <span className="text-[#E5C158] font-medium">
              Bakery {importSummary.valid.filter((r) => r.departmentSection === 'Bakery').length} baris
            </span>
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            <span className="text-blue-400 font-medium">
              Hot Food {importSummary.valid.filter((r) => r.departmentSection === 'Hot Food').length} baris
            </span>
          </p>

          <div className="rounded-xl border border-[#1F2D45] overflow-hidden max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#0F172A] border-b border-[#1F2D45] text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Baris</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Tanggal</th>
                  <th className="py-2.5 px-3">Dept</th>
                  <th className="py-2.5 px-3 text-right">Budget</th>
                  <th className="py-2.5 px-3 text-right">LY</th>
                  <th className="py-2.5 px-3 text-right">LM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45] bg-[#111827]">
                {importRows.slice(0, 150).map((r, idx) => (
                  <tr
                    key={`${r.rowNum}_${r.date}_${r.departmentSection}_${idx}`}
                    className={r.error ? 'bg-rose-500/5' : ''}
                  >
                    <td className="py-2 px-3 font-mono text-slate-400">#{r.rowNum}</td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      {r.error ? (
                        <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Error
                        </span>
                      ) : r.existingId ? (
                        <span className="inline-flex items-center gap-1 text-sky-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Update
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Baru
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-200 whitespace-nowrap">{r.date}</td>
                    <td className="py-2 px-3 text-slate-200 whitespace-nowrap">{r.departmentSection}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-200">
                      {r.error ? <span className="text-rose-300">{r.error}</span> : formatIDR(r.dailyBudget, true)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                      {r.error ? '-' : formatIDR(r.salesLastYear, true)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                      {r.error ? '-' : formatIDR(r.salesLastMonth, true)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
            <button
              type="button"
              disabled={importing}
              onClick={() => setImportModalOpen(false)}
              className={btnSecondaryClass}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={importing || importSummary.valid.length === 0}
              onClick={handleConfirmImport}
              className={btnPrimaryClass}
            >
              {importing
                ? 'Menyinkronkan...'
                : `Sinkronkan Target (${importSummary.valid.length})`}
            </button>
          </div>
        </div>
      </Modal>

      {/* Share to WhatsApp Preview Modal */}
      <Modal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        title="Share Grafik KPI ke WhatsApp"
        subtitle="Pilih tampilan kartu gambar, lalu bagikan langsung atau unduh PNG untuk dikirim ke grup WhatsApp."
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0B1120] border border-[#1F2D45]">
            {(
              [
                { id: 'combined', label: 'Ringkasan Lengkap' },
                { id: 'mtd', label: 'MTD Sales' },
                { id: 'daily', label: 'Daily Achievement' },
                { id: 'trend', label: 'Tren Harian' },
              ] as Array<{ id: ShareCardMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setShareMode(opt.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  shareMode === opt.id
                    ? 'bg-emerald-600 text-white font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-3 flex items-center justify-center max-h-[52vh] overflow-y-auto">
            {sharePreviewUrl ? (
              <img
                src={sharePreviewUrl}
                alt="Pratinjau laporan Sales KPI untuk WhatsApp"
                className="w-full max-w-[440px] h-auto rounded-lg border border-[#1F2D45]"
              />
            ) : (
              <p className="text-xs text-slate-400 py-10">Gagal merender pratinjau gambar.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={handleCopyShareImage} className={btnSecondaryClass}>
              <Copy className="w-4 h-4" />
              <span>Salin Gambar</span>
            </button>
            <button type="button" onClick={handleDownloadSharePng} className={btnSecondaryClass}>
              <Download className="w-4 h-4" />
              <span>Unduh PNG</span>
            </button>
            <a
              href={whatsappTextUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={btnSecondaryClass}
            >
              <MessageCircle className="w-4 h-4 text-emerald-400" />
              <span>Kirim Teks WA</span>
            </a>
            <button
              type="button"
              disabled={sharing || !sharePreviewUrl}
              onClick={handleShareImage}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              <span>{sharing ? 'Menyiapkan...' : 'Bagikan Gambar ke WA'}</span>
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Catatan Penjualan"
        message={`Hapus catatan penjualan ${deleting?.departmentSection} tanggal ${deleting?.date}?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
