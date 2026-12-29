import React, { useMemo, useState } from 'react';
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
} from 'recharts';
import { Plus, Download, FileText, Trash2, Pencil } from 'lucide-react';
import {
  COMBINED_SALES_LABEL,
  SALES_SECTIONS,
  type SalesRecord,
  type SalesSection,
  type UserAccount,
} from '../../types';
import {
  calcSalesMetrics,
  exportToExcel,
  exportToPDF,
  formatDateID,
  formatIDR,
  formatPct,
  monthLabelID,
  todayISO,
} from '../../utils/format';
import { logAudit, removeDocument, saveDocument } from '../../lib/firestoreService';
import {
  ConfirmDialog,
  EmptyState,
  InputField,
  MetricBlock,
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

type PeriodFilter = 'daily' | 'weekly' | 'monthly' | 'yearly';

export function SalesKpiModule({ user, salesRecords, onRefresh, notify }: SalesKpiProps) {
  const isMgrOrAdmin = user.role === 'admin' || user.role === 'department_manager';
  const canInputSales = isMgrOrAdmin || user.role === 'supervisor';
  const [period, setPeriod] = useState<PeriodFilter>('monthly');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SalesRecord | null>(null);
  const [deleting, setDeleting] = useState<SalesRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    date: todayISO(),
    departmentSection: 'Bakery' as SalesSection,
    dailyBudget: '',
    salesThisYear: '',
    salesLastYear: '',
    notes: '',
  });

  const periodRecords = useMemo(() => {
    const refDate = new Date(`${selectedDate}T00:00:00`);
    const refYear = refDate.getFullYear();
    const refMonth = selectedDate.slice(0, 7);

    return salesRecords.filter((r) => {
      if (period === 'daily') return r.date === selectedDate;
      if (period === 'weekly') {
        const d = new Date(`${r.date}T00:00:00`);
        const diffDays = (refDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 6;
      }
      if (period === 'monthly') return r.date.startsWith(refMonth);
      return r.date.startsWith(String(refYear));
    });
  }, [salesRecords, period, selectedDate]);

  const filteredRecords = useMemo(
    () =>
      periodRecords.filter(
        (r) => sectionFilter === 'ALL' || r.departmentSection === sectionFilter,
      ),
    [periodRecords, sectionFilter],
  );

  // Dedicated KPI summary helper for a given record list
  const computeBucket = (rows: SalesRecord[], combinedTotal: number) => {
    const budget = rows.reduce((s, r) => s + r.dailyBudget, 0);
    const salesThisYear = rows.reduce((s, r) => s + r.salesThisYear, 0);
    const salesLastYear = rows.reduce((s, r) => s + r.salesLastYear, 0);
    const byDate = new Map<string, number>();
    rows.forEach((r) => {
      byDate.set(r.date, (byDate.get(r.date) || 0) + r.salesThisYear);
    });
    const daysCount = byDate.size;
    const dailyAvg = daysCount > 0 ? salesThisYear / daysCount : 0;
    let bestDate = '';
    let bestValue = 0;
    byDate.forEach((val, dt) => {
      if (val > bestValue) {
        bestValue = val;
        bestDate = dt;
      }
    });
    const sharePct = combinedTotal > 0 ? (salesThisYear / combinedTotal) * 100 : 0;
    return {
      budget,
      salesThisYear,
      salesLastYear,
      daysCount,
      dailyAvg,
      bestDate,
      bestValue,
      sharePct,
      ...calcSalesMetrics(salesThisYear, budget, salesLastYear),
    };
  };

  // Department-specific + combined Food Service KPI scorecards
  const departmentScorecards = useMemo(() => {
    const bakeryRows = periodRecords.filter((r) => r.departmentSection === 'Bakery');
    const hotFoodRows = periodRecords.filter((r) => r.departmentSection === 'Hot Food');
    const combinedRows = [...bakeryRows, ...hotFoodRows];
    const combinedTotal = combinedRows.reduce((s, r) => s + r.salesThisYear, 0);
    return {
      bakery: computeBucket(bakeryRows, combinedTotal),
      hotFood: computeBucket(hotFoodRows, combinedTotal),
      foodService: computeBucket(combinedRows, combinedTotal),
    };
  }, [periodRecords]);

  const totals = useMemo(() => {
    const budget = filteredRecords.reduce((s, r) => s + r.dailyBudget, 0);
    const salesThisYear = filteredRecords.reduce((s, r) => s + r.salesThisYear, 0);
    const salesLastYear = filteredRecords.reduce((s, r) => s + r.salesLastYear, 0);
    return {
      budget,
      salesThisYear,
      salesLastYear,
      ...calcSalesMetrics(salesThisYear, budget, salesLastYear),
    };
  }, [filteredRecords]);

  // Chart 1 & 2: Daily trend (This Year vs Budget & This Year vs Last Year)
  const dailySeries = useMemo(() => {
    const map = new Map<string, { label: string; budget: number; aktual: number; tahunLalu: number }>();
    filteredRecords.forEach((r) => {
      const cur = map.get(r.date) || { label: r.date.slice(5), budget: 0, aktual: 0, tahunLalu: 0 };
      cur.budget += r.dailyBudget;
      cur.aktual += r.salesThisYear;
      cur.tahunLalu += r.salesLastYear;
      map.set(r.date, cur);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => ({
        tanggal: v.label,
        budget: Math.round(v.budget / 1_000_000),
        aktual: Math.round(v.aktual / 1_000_000),
        tahunLalu: Math.round(v.tahunLalu / 1_000_000),
      }));
  }, [filteredRecords]);

  // Chart 3: Monthly Performance (across all records in selected year)
  const monthlySeries = useMemo(() => {
    const yearPrefix = selectedDate.slice(0, 4);
    const map = new Map<string, { budget: number; aktual: number; tahunLalu: number }>();
    salesRecords
      .filter((r) => r.date.startsWith(yearPrefix) && (sectionFilter === 'ALL' || r.departmentSection === sectionFilter))
      .forEach((r) => {
        const m = r.date.slice(0, 7);
        const cur = map.get(m) || { budget: 0, aktual: 0, tahunLalu: 0 };
        cur.budget += r.dailyBudget;
        cur.aktual += r.salesThisYear;
        cur.tahunLalu += r.salesLastYear;
        map.set(m, cur);
      });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, v]) => ({
        bulan: monthLabelID(m),
        budget: Math.round(v.budget / 1_000_000),
        aktual: Math.round(v.aktual / 1_000_000),
        tahunLalu: Math.round(v.tahunLalu / 1_000_000),
      }));
  }, [salesRecords, selectedDate, sectionFilter]);

  // Chart 4: Budget Achievement % for Bakery, Hot Food & combined Food Service
  const sectionSeries = useMemo(() => {
    const bakery = departmentScorecards.bakery;
    const hotFood = departmentScorecards.hotFood;
    const combined = departmentScorecards.foodService;
    return [
      {
        seksi: 'Bakery',
        budget: Math.round(bakery.budget / 1_000_000),
        aktual: Math.round(bakery.salesThisYear / 1_000_000),
        pencapaian: Math.round(bakery.budgetAchievement * 10) / 10,
      },
      {
        seksi: 'Hot Food',
        budget: Math.round(hotFood.budget / 1_000_000),
        aktual: Math.round(hotFood.salesThisYear / 1_000_000),
        pencapaian: Math.round(hotFood.budgetAchievement * 10) / 10,
      },
      {
        seksi: COMBINED_SALES_LABEL,
        budget: Math.round(combined.budget / 1_000_000),
        aktual: Math.round(combined.salesThisYear / 1_000_000),
        pencapaian: Math.round(combined.budgetAchievement * 10) / 10,
      },
    ];
  }, [departmentScorecards]);

  // Chart 5: Annual comparison (respects selected department filter)
  const annualSeries = useMemo(() => {
    const curYear = Number(selectedDate.slice(0, 4));
    const scoped = salesRecords.filter(
      (r) =>
        r.date.startsWith(String(curYear)) &&
        (sectionFilter === 'ALL' || r.departmentSection === sectionFilter),
    );
    const sumThis = scoped.reduce((s, r) => s + r.salesThisYear, 0);
    const sumLast = scoped.reduce((s, r) => s + r.salesLastYear, 0);
    const sumBudget = scoped.reduce((s, r) => s + r.dailyBudget, 0);
    return [
      { label: `${curYear - 1}`, nilai: Math.round(sumLast / 1_000_000) },
      { label: `Budget ${curYear}`, nilai: Math.round(sumBudget / 1_000_000) },
      { label: `Aktual ${curYear}`, nilai: Math.round(sumThis / 1_000_000) },
    ];
  }, [salesRecords, selectedDate, sectionFilter]);

  const previewMetrics = calcSalesMetrics(
    Number(form.salesThisYear || 0),
    Number(form.dailyBudget || 0),
    Number(form.salesLastYear || 0),
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      date: selectedDate,
      departmentSection: (sectionFilter !== 'ALL' ? sectionFilter : 'Bakery') as SalesSection,
      dailyBudget: '',
      salesThisYear: '',
      salesLastYear: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (rec: SalesRecord) => {
    setEditing(rec);
    setForm({
      date: rec.date,
      departmentSection: rec.departmentSection,
      dailyBudget: String(rec.dailyBudget),
      salesThisYear: String(rec.salesThisYear),
      salesLastYear: String(rec.salesLastYear),
      notes: rec.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const budget = Number(form.dailyBudget);
    const thisY = Number(form.salesThisYear);
    const lastY = Number(form.salesLastYear);
    if (!form.date || Number.isNaN(budget) || Number.isNaN(thisY) || Number.isNaN(lastY)) {
      notify('error', 'Mohon lengkapi semua nominal penjualan dengan angka yang valid.');
      return;
    }
    if (budget < 0 || thisY < 0 || lastY < 0) {
      notify('error', 'Nominal penjualan tidak boleh bernilai negatif.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const secSlug = form.departmentSection.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const id = editing ? editing.id : `sales_${form.date}_${secSlug}_${Date.now().toString(36)}`;
      await saveDocument(
        'salesRecords',
        id,
        {
          date: form.date,
          departmentSection: form.departmentSection,
          dailyBudget: budget,
          salesThisYear: thisY,
          salesLastYear: lastY,
          notes: form.notes.trim(),
          createdByUid: editing ? editing.createdByUid : user.uid,
          createdByName: editing ? editing.createdByName : user.displayName,
          isDemo: editing ? editing.isDemo : false,
          ...(editing ? {} : { createdAt: now }),
          updatedAt: now,
        },
        !editing,
      );
      await logAudit({
        action: editing ? 'UPDATE_SALES' : 'CREATE_SALES',
        module: 'KPI Penjualan',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menginput'} penjualan ${form.departmentSection} tanggal ${form.date}: ${formatIDR(thisY)}.`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Catatan penjualan harian berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan catatan penjualan.');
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

  const handleExportExcel = () => {
    const rows: Record<string, string | number>[] = filteredRecords.map((r) => {
      const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear);
      return {
        Tanggal: r.date,
        Departemen: r.departmentSection,
        'Budget Harian': r.dailyBudget,
        'Penjualan Tahun Ini': r.salesThisYear,
        'Penjualan Tahun Lalu': r.salesLastYear,
        'Selisih vs Budget': m.salesVsBudget,
        'Pencapaian (%)': Number(m.budgetAchievement.toFixed(1)),
        'Pertumbuhan (%)': Number(m.salesGrowth.toFixed(1)),
        'Diinput Oleh': r.createdByName,
        Jenis: r.isDemo ? 'Demo' : 'Produksi',
      };
    });
    if (sectionFilter === 'ALL') {
      const fs = departmentScorecards.foodService;
      rows.push({
        Tanggal: 'TOTAL',
        Departemen: `${COMBINED_SALES_LABEL} (Gabungan)`,
        'Budget Harian': fs.budget,
        'Penjualan Tahun Ini': fs.salesThisYear,
        'Penjualan Tahun Lalu': fs.salesLastYear,
        'Selisih vs Budget': fs.salesVsBudget,
        'Pencapaian (%)': Number(fs.budgetAchievement.toFixed(1)),
        'Pertumbuhan (%)': Number(fs.salesGrowth.toFixed(1)),
        'Diinput Oleh': 'Kalkulasi Otomatis',
        Jenis: '-',
      });
    }
    exportToExcel(
      `Laporan_KPI_Penjualan_${sectionFilter === 'ALL' ? 'Food_Service' : sectionFilter}_${period}_${selectedDate}.xlsx`,
      'Penjualan KPI',
      rows,
    );
  };

  const handleExportPDF = () => {
    const body = filteredRecords.map((r) => {
      const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear);
      return [
        r.date,
        r.departmentSection,
        formatIDR(r.dailyBudget),
        formatIDR(r.salesThisYear),
        formatIDR(r.salesLastYear),
        formatPct(m.budgetAchievement),
        formatPct(m.salesGrowth, true),
      ];
    });
    if (sectionFilter === 'ALL') {
      const fs = departmentScorecards.foodService;
      body.push([
        'TOTAL',
        `${COMBINED_SALES_LABEL}`,
        formatIDR(fs.budget),
        formatIDR(fs.salesThisYear),
        formatIDR(fs.salesLastYear),
        formatPct(fs.budgetAchievement),
        formatPct(fs.salesGrowth, true),
      ]);
    }
    const labelScope = sectionFilter === 'ALL' ? `${COMBINED_SALES_LABEL} (Bakery + Hot Food)` : sectionFilter;
    exportToPDF(
      `Laporan_KPI_Penjualan_${sectionFilter === 'ALL' ? 'Food_Service' : sectionFilter}_${period}_${selectedDate}.pdf`,
      `Laporan KPI Penjualan — ${labelScope}`,
      `Periode: ${period} · Acuan: ${selectedDate} · Total Aktual: ${formatIDR(totals.salesThisYear)}`,
      ['Tanggal', 'Departemen', 'Budget', 'Tahun Ini', 'Tahun Lalu', 'Pencapaian', 'Growth'],
      body,
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="KPI Penjualan Harian"
        subtitle="Input manual penjualan, kalkulasi otomatis vs budget, dan analitik pertumbuhan tahunan."
        action={
          <>
            {filteredRecords.length > 0 && (
              <>
                <button type="button" onClick={handleExportExcel} className={btnSecondaryClass}>
                  <Download className="w-4 h-4" />
                  <span>Excel</span>
                </button>
                <button type="button" onClick={handleExportPDF} className={btnSecondaryClass}>
                  <FileText className="w-4 h-4" />
                  <span>PDF</span>
                </button>
              </>
            )}
            {canInputSales && (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Input Penjualan</span>
              </button>
            )}
          </>
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45] self-start">
          {(
            [
              { id: 'daily', label: 'Harian' },
              { id: 'weekly', label: 'Mingguan' },
              { id: 'monthly', label: 'Bulanan' },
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
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className={`${inputClass} w-auto`}
            aria-label="Tanggal acuan"
          />
          <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45]">
            {[
              { id: 'ALL', label: COMBINED_SALES_LABEL },
              ...SALES_SECTIONS.map((sec) => ({ id: sec, label: sec })),
            ].map((item) => (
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

      {/* Department-Specific & Combined KPI Scorecards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[
          {
            id: 'Bakery',
            title: 'Bakery',
            subtitle: 'KPI Departemen Bakery',
            data: departmentScorecards.bakery,
            accentBorder: sectionFilter === 'Bakery' ? 'border-[#D4AF37]' : 'border-[#1F2D45]',
            accentBar: 'bg-[#D4AF37]',
            accentText: 'text-[#E5C158]',
            isCombined: false,
          },
          {
            id: 'Hot Food',
            title: 'Hot Food',
            subtitle: 'KPI Departemen Hot Food',
            data: departmentScorecards.hotFood,
            accentBorder: sectionFilter === 'Hot Food' ? 'border-[#3B82F6]' : 'border-[#1F2D45]',
            accentBar: 'bg-[#3B82F6]',
            accentText: 'text-sky-400',
            isCombined: false,
          },
          {
            id: 'ALL',
            title: COMBINED_SALES_LABEL,
            subtitle: 'Gabungan Bakery + Hot Food',
            data: departmentScorecards.foodService,
            accentBorder: sectionFilter === 'ALL' ? 'border-emerald-500/80' : 'border-[#1F2D45]',
            accentBar: 'bg-emerald-500',
            accentText: 'text-emerald-400',
            isCombined: true,
          },
        ].map((card) => {
          const d = card.data;
          const isSelected = sectionFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setSectionFilter(card.id)}
              className={`text-left rounded-xl bg-[#111827] border ${card.accentBorder} p-5 transition-colors hover:bg-[#151E31] cursor-pointer space-y-4`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${card.accentBar}`} />
                    <h3 className="text-base font-semibold text-slate-100">{card.title}</h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">{card.subtitle}</p>
                </div>
                <span
                  className={`text-xs font-mono font-semibold tabular-nums ${
                    d.budgetAchievement >= 100 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {formatPct(d.budgetAchievement)}
                </span>
              </div>

              <div>
                <p className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${card.accentText}`}>
                  {formatIDR(d.salesThisYear, true)}
                </p>
                <p className="text-xs text-slate-400 mt-1 tabular-nums">
                  Target {formatIDR(d.budget, true)} · Selisih{' '}
                  <span className={d.salesVsBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {formatIDR(d.salesVsBudget, true)}
                  </span>
                </p>
              </div>

              {/* Contribution / Mix progress bar */}
              {card.isCombined ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>Bakery {formatPct(departmentScorecards.bakery.sharePct)}</span>
                    <span>Hot Food {formatPct(departmentScorecards.hotFood.sharePct)}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#1E293B] overflow-hidden flex">
                    <div
                      className="h-full bg-[#D4AF37]"
                      style={{ width: `${Math.min(100, Math.max(0, departmentScorecards.bakery.sharePct))}%` }}
                    />
                    <div
                      className="h-full bg-[#3B82F6]"
                      style={{ width: `${Math.min(100, Math.max(0, departmentScorecards.hotFood.sharePct))}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span>Kontribusi ke Food Service</span>
                    <span className="font-mono text-slate-200">{formatPct(d.sharePct)}</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#1E293B] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${card.accentBar}`}
                      style={{ width: `${Math.min(100, Math.max(0, d.sharePct))}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[#1F2D45] text-[11px]">
                <div>
                  <p className="text-slate-400">Growth YoY</p>
                  <p
                    className={`font-mono font-semibold mt-0.5 tabular-nums ${
                      d.salesGrowth >= 0 ? 'text-sky-400' : 'text-rose-400'
                    }`}
                  >
                    {formatPct(d.salesGrowth, true)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Rata-rata/Hari</p>
                  <p className="font-mono font-medium text-slate-200 mt-0.5 tabular-nums">
                    {formatIDR(d.dailyAvg, true)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400">Tahun Lalu</p>
                  <p className="font-mono font-medium text-slate-300 mt-0.5 tabular-nums">
                    {formatIDR(d.salesLastYear, true)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {d.bestDate ? `Hari terbaik: ${formatDateID(d.bestDate)} (${formatIDR(d.bestValue, true)})` : 'Belum ada data periode ini'}
                </span>
                {isSelected && <span className={`${card.accentText} font-medium`}>Aktif</span>}
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Scope Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <MetricBlock
          label={`Budget (${sectionFilter === 'ALL' ? COMBINED_SALES_LABEL : sectionFilter})`}
          value={formatIDR(totals.budget, true)}
          tone="default"
        />
        <MetricBlock label="Sales Tahun Ini" value={formatIDR(totals.salesThisYear, true)} tone="gold" />
        <MetricBlock label="Sales Tahun Lalu" value={formatIDR(totals.salesLastYear, true)} tone="blue" />
        <MetricBlock
          label="Selisih vs Budget"
          value={formatIDR(totals.salesVsBudget, true)}
          tone={totals.salesVsBudget >= 0 ? 'positive' : 'negative'}
        />
        <MetricBlock
          label="Pencapaian Budget"
          value={formatPct(totals.budgetAchievement)}
          meta={`Growth ${formatPct(totals.salesGrowth, true)}`}
          tone={totals.budgetAchievement >= 100 ? 'positive' : 'warn'}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">Penjualan Harian vs Budget (juta Rp)</h3>
          <p className="text-xs text-slate-400 mb-4">Perbandingan capaian aktual terhadap target harian</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dailySeries}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="tanggal" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="budget" name="Budget" fill="#334155" radius={[4, 4, 0, 0]} />
                <Bar dataKey="aktual" name="Aktual" fill="#D4AF37" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">Tahun Ini vs Tahun Lalu (juta Rp)</h3>
          <p className="text-xs text-slate-400 mb-4">Perbandingan pertumbuhan penjualan year-over-year</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dailySeries}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="tanggal" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="aktual" name="Tahun Ini" stroke="#D4AF37" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="tahunLalu" name="Tahun Lalu" stroke="#3B82F6" strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">Performa Bulanan {selectedDate.slice(0, 4)} (juta Rp)</h3>
          <p className="text-xs text-slate-400 mb-4">Akumulasi bulanan aktual terhadap target</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries}>
                <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="bulan" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="budget" name="Budget" fill="#293548" radius={[4, 4, 0, 0]} />
                <Bar dataKey="aktual" name="Aktual" fill="#3B82F6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-1">Pencapaian Budget per Departemen (%) &amp; Tahunan</h3>
          <p className="text-xs text-slate-400 mb-4">Persentase pencapaian target pada periode terpilih</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sectionSeries} layout="vertical" margin={{ left: 10 }}>
                  <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" stroke="#64748B" fontSize={10} unit="%" />
                  <YAxis type="category" dataKey="seksi" stroke="#94A3B8" fontSize={11} width={88} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="pencapaian" name="Pencapaian %" fill="#10B981" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={annualSeries}>
                  <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={10} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="nilai" name="Juta Rp" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Historical Sales Table */}
      {filteredRecords.length === 0 ? (
        <EmptyState
          title="Belum Ada Data Penjualan pada Periode Ini"
          description="Pilih rentang tanggal lain atau input penjualan harian secara manual."
          action={
            canInputSales ? (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Input Penjualan</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] text-xs font-medium text-slate-400 bg-[#0F172A]">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Departemen</th>
                  <th className="py-3 px-4 text-right">Budget</th>
                  <th className="py-3 px-4 text-right">Tahun Ini</th>
                  <th className="py-3 px-4 text-right">Tahun Lalu</th>
                  <th className="py-3 px-4 text-right">vs Budget</th>
                  <th className="py-3 px-4 text-right">Pencapaian</th>
                  <th className="py-3 px-4 text-right">Growth</th>
                  <th className="py-3 px-4">Penginput</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filteredRecords.map((r) => {
                  const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear);
                  const canEdit = isMgrOrAdmin || (canInputSales && r.createdByUid === user.uid);
                  return (
                    <tr key={r.id} className="hover:bg-[#1E293B]/45 transition-colors">
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-300 tabular-nums">
                        {formatDateID(r.date)}
                        {r.isDemo && <span className="ml-1.5 text-[10px] text-amber-400/90">Contoh</span>}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-100 whitespace-nowrap">
                        {r.departmentSection}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                        {formatIDR(r.dailyBudget)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-[#E5C158] font-medium tabular-nums whitespace-nowrap">
                        {formatIDR(r.salesThisYear)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {formatIDR(r.salesLastYear)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          m.salesVsBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatIDR(m.salesVsBudget)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono text-xs font-medium tabular-nums whitespace-nowrap ${
                          m.budgetAchievement >= 100 ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {formatPct(m.budgetAchievement)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap ${
                          m.salesGrowth >= 0 ? 'text-sky-400' : 'text-rose-400'
                        }`}
                      >
                        {formatPct(m.salesGrowth, true)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-400 whitespace-nowrap">
                        {r.createdByName}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openEdit(r)}
                              title="Ubah"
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

      {/* Input / Edit Sales Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Ubah Data Penjualan' : 'Input Penjualan Harian'}
        subtitle="Kalkulasi selisih budget, pencapaian, dan pertumbuhan dihitung otomatis."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Tanggal Penjualan *">
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Departemen *">
              <select
                value={form.departmentSection}
                onChange={(e) =>
                  setForm({ ...form, departmentSection: e.target.value as SalesSection })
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
          <p className="text-[11px] text-slate-400 -mt-2">
            Kategori gabungan <span className="text-emerald-400 font-medium">{COMBINED_SALES_LABEL}</span> dihitung otomatis dari penjumlahan Bakery dan Hot Food.
          </p>
          <InputField label="Daily Budget / Target Harian (Rp) *">
            <input
              type="number"
              min="0"
              required
              value={form.dailyBudget}
              onChange={(e) => setForm({ ...form, dailyBudget: e.target.value })}
              placeholder="Contoh: 18500000"
              className={`${inputClass} font-mono tabular-nums`}
            />
          </InputField>
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Sales Tahun Ini (Rp) *">
              <input
                type="number"
                min="0"
                required
                value={form.salesThisYear}
                onChange={(e) => setForm({ ...form, salesThisYear: e.target.value })}
                placeholder="Contoh: 19200000"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </InputField>
            <InputField label="Sales Tahun Lalu (Rp) *">
              <input
                type="number"
                min="0"
                required
                value={form.salesLastYear}
                onChange={(e) => setForm({ ...form, salesLastYear: e.target.value })}
                placeholder="Contoh: 17100000"
                className={`${inputClass} font-mono tabular-nums`}
              />
            </InputField>
          </div>

          {/* Live Formula Preview */}
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-lg bg-[#0B1120] border border-[#1F2D45]">
            <div>
              <p className="text-[11px] text-slate-400">vs Budget</p>
              <p
                className={`text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                  previewMetrics.salesVsBudget >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatIDR(previewMetrics.salesVsBudget)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Pencapaian</p>
              <p className="text-xs font-mono font-semibold text-[#E5C158] mt-0.5 tabular-nums">
                {formatPct(previewMetrics.budgetAchievement)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Pertumbuhan</p>
              <p
                className={`text-xs font-mono font-semibold mt-0.5 tabular-nums ${
                  previewMetrics.salesGrowth >= 0 ? 'text-sky-400' : 'text-rose-400'
                }`}
              >
                {formatPct(previewMetrics.salesGrowth, true)}
              </p>
            </div>
          </div>

          <InputField label="Catatan Operasional">
            <textarea
              rows={2}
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
