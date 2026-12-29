import React, { useCallback, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Layers } from 'lucide-react';
import {
  ALL_SECTIONS,
  SALES_SECTIONS,
  COMBINED_SALES_LABEL,
  LEAVE_STATUS_ID,
  MCU_STATUS_ID,
  PERFORMANCE_CATEGORY_ID,
  SHIFT_LABELS_ID,
  type Employee,
  type LeaveRequest,
  type MedicalCheckup,
  type PerformanceAssessment,
  type PerformanceCategory,
  type RawMaterialItem,
  type SalesRecord,
  type WorkSchedule,
} from '../../types';
import {
  calcSalesMetrics,
  exportAllReportsToExcel,
  exportAllReportsToPDF,
  exportToCSV,
  exportToExcel,
  exportToPDF,
  formatIDR,
  formatPct,
  getRawMaterialStatus,
  todayISO,
  type MultiReportSheet,
} from '../../utils/format';
import { PageHeader, btnPrimaryClass, btnSecondaryClass, inputClass } from '../ui/Primitives';

interface ReportsProps {
  employees: Employee[];
  salesRecords: SalesRecord[];
  schedules: WorkSchedule[];
  leaves: LeaveRequest[];
  checkups: MedicalCheckup[];
  assessments: PerformanceAssessment[];
  rawMaterials: RawMaterialItem[];
  canAccessSales: boolean;
  canAccessEvaluations: boolean;
}

type ReportType =
  | 'employees'
  | 'sales_daily'
  | 'sales_weekly'
  | 'sales_monthly'
  | 'sales_annual'
  | 'sales_vs_budget'
  | 'schedules'
  | 'leaves'
  | 'mcu'
  | 'raw_materials'
  | 'eval_monthly'
  | 'eval_annual';

export function ReportsModule({
  employees,
  salesRecords,
  schedules,
  leaves,
  checkups,
  assessments,
  rawMaterials,
  canAccessSales,
  canAccessEvaluations,
}: ReportsProps) {
  const availableReports = useMemo(() => {
    const items: Array<{ id: ReportType; label: string; sheetName: string }> = [
      { id: 'employees', label: 'Database Karyawan', sheetName: 'Karyawan' },
    ];
    if (canAccessSales) {
      items.push(
        { id: 'sales_daily', label: 'Penjualan Harian', sheetName: 'Sales Harian' },
        { id: 'sales_weekly', label: 'Penjualan Mingguan', sheetName: 'Sales Mingguan' },
        { id: 'sales_monthly', label: 'Penjualan Bulanan', sheetName: 'Sales Bulanan' },
        { id: 'sales_annual', label: 'Penjualan Tahunan', sheetName: 'Sales Tahunan' },
        { id: 'sales_vs_budget', label: 'Penjualan vs Budget', sheetName: 'Sales vs Budget' },
      );
    }
    items.push(
      { id: 'schedules', label: 'Jadwal Kerja Karyawan', sheetName: 'Jadwal Kerja' },
      { id: 'leaves', label: 'Laporan Cuti Karyawan', sheetName: 'Cuti Karyawan' },
      { id: 'mcu', label: 'Laporan Medical Check-Up', sheetName: 'Medical Check-Up' },
      { id: 'raw_materials', label: 'Monitoring Stok Bahan Baku', sheetName: 'Stok Bahan Baku' },
    );
    if (canAccessEvaluations) {
      items.push(
        { id: 'eval_monthly', label: 'Evaluasi Kinerja Bulanan', sheetName: 'Evaluasi Bulanan' },
        { id: 'eval_annual', label: 'Performa Karyawan Tahunan', sheetName: 'Performa Tahunan' },
      );
    }
    return items;
  }, [canAccessSales, canAccessEvaluations]);

  const [reportType, setReportType] = useState<ReportType>('employees');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | PerformanceCategory>('ALL');
  const [dateFrom, setDateFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [dateTo, setDateTo] = useState(todayISO());

  const buildReport = useCallback(
    (
      type: ReportType,
      ignoreIncompatibleSection = false,
    ): { title: string; rows: Record<string, string | number>[] } => {
      const isSalesType = type.startsWith('sales_');
      const salesSecSet = new Set<string>(SALES_SECTIONS);
      const effectiveSection =
        ignoreIncompatibleSection && sectionFilter !== 'ALL'
          ? isSalesType === salesSecSet.has(sectionFilter)
            ? sectionFilter
            : 'ALL'
          : sectionFilter;

      const inSection = (sec: string) => effectiveSection === 'ALL' || sec === effectiveSection;
      const inRange = (d: string) => (!dateFrom || d >= dateFrom) && (!dateTo || d <= dateTo);

      if (type === 'employees') {
        return {
          title: 'Laporan Database Karyawan',
          rows: employees
            .filter((e) => inSection(e.departmentSection))
            .map((e) => ({
              ID: e.employeeCode,
              Nama: e.fullName,
              Jabatan: e.jobPosition,
              Seksi: e.departmentSection,
              Status: e.employmentStatus,
              'Tanggal Masuk': e.startDate,
              Telepon: e.phone || '-',
            })),
        };
      }

      if (isSalesType) {
        const recs = salesRecords.filter((r) => inSection(r.departmentSection) && inRange(r.date));
        if (type === 'sales_monthly') {
          const grp = new Map<string, { budget: number; aktual: number; lalu: number }>();
          recs.forEach((r) => {
            const k = r.date.slice(0, 7);
            const c = grp.get(k) || { budget: 0, aktual: 0, lalu: 0 };
            c.budget += r.dailyBudget;
            c.aktual += r.salesThisYear;
            c.lalu += r.salesLastYear;
            grp.set(k, c);
          });
          return {
            title: 'Laporan Penjualan Bulanan',
            rows: Array.from(grp.entries()).map(([bulan, v]) => {
              const m = calcSalesMetrics(v.aktual, v.budget, v.lalu);
              return {
                Bulan: bulan,
                Budget: v.budget,
                'Tahun Ini': v.aktual,
                'Tahun Lalu': v.lalu,
                Pencapaian: formatPct(m.budgetAchievement),
                Growth: formatPct(m.salesGrowth, true),
              };
            }),
          };
        }
        if (type === 'sales_annual') {
          const grp = new Map<string, { budget: number; aktual: number; lalu: number }>();
          recs.forEach((r) => {
            const k = r.date.slice(0, 4);
            const c = grp.get(k) || { budget: 0, aktual: 0, lalu: 0 };
            c.budget += r.dailyBudget;
            c.aktual += r.salesThisYear;
            c.lalu += r.salesLastYear;
            grp.set(k, c);
          });
          return {
            title: 'Laporan Penjualan Tahunan',
            rows: Array.from(grp.entries()).map(([tahun, v]) => {
              const m = calcSalesMetrics(v.aktual, v.budget, v.lalu);
              return {
                Tahun: tahun,
                Budget: v.budget,
                'Tahun Ini': v.aktual,
                'Tahun Lalu': v.lalu,
                Pencapaian: formatPct(m.budgetAchievement),
                Growth: formatPct(m.salesGrowth, true),
              };
            }),
          };
        }
        return {
          title:
            type === 'sales_vs_budget'
              ? 'Laporan Penjualan vs Budget'
              : type === 'sales_weekly'
                ? 'Laporan Penjualan Mingguan'
                : 'Laporan Penjualan Harian',
          rows: recs.map((r) => {
            const m = calcSalesMetrics(r.salesThisYear, r.dailyBudget, r.salesLastYear);
            return {
              Tanggal: r.date,
              Departemen: r.departmentSection,
              Budget: formatIDR(r.dailyBudget),
              Aktual: formatIDR(r.salesThisYear),
              'Selisih vs Budget': formatIDR(m.salesVsBudget),
              Pencapaian: formatPct(m.budgetAchievement),
              Growth: formatPct(m.salesGrowth, true),
            };
          }),
        };
      }

      if (type === 'schedules') {
        return {
          title: 'Laporan Jadwal Kerja Karyawan',
          rows: schedules
            .filter((s) => inSection(s.departmentSection) && inRange(s.date))
            .map((s) => ({
              Tanggal: s.date,
              Karyawan: s.employeeName,
              Seksi: s.departmentSection,
              Shift: SHIFT_LABELS_ID[s.shift] || s.shift,
              Catatan: s.notes || '-',
            })),
        };
      }

      if (type === 'leaves') {
        return {
          title: 'Laporan Cuti Karyawan',
          rows: leaves
            .filter((l) => inSection(l.departmentSection) && inRange(l.startDate))
            .map((l) => ({
              Karyawan: l.employeeName,
              Seksi: l.departmentSection,
              Jenis: l.leaveType,
              Mulai: l.startDate,
              Selesai: l.endDate,
              Durasi: `${l.durationDays} hr`,
              Status: LEAVE_STATUS_ID[l.status],
            })),
        };
      }

      if (type === 'mcu') {
        return {
          title: 'Laporan Medical Check-Up',
          rows: checkups
            .filter((m) => inSection(m.departmentSection))
            .map((m) => ({
              ID: m.employeeCode,
              Nama: m.employeeName,
              Seksi: m.departmentSection,
              'Tanggal MCU': m.checkupDate,
              Berikutnya: m.nextCheckupDate || '-',
              Status: MCU_STATUS_ID[m.status],
            })),
        };
      }

      if (type === 'raw_materials') {
        return {
          title: 'Laporan Monitoring Stok Bahan Baku',
          rows: rawMaterials
            .filter((m) => inSection(m.departmentSection))
            .map((m) => {
              const st = getRawMaterialStatus(m);
              return {
                Kode: m.itemCode,
                'Nama Bahan': m.name,
                Kategori: m.category,
                Seksi: m.departmentSection,
                Stok: m.currentStock,
                Satuan: m.unit,
                'Batas Min': m.minStock,
                'Batas Max': m.maxStock,
                'Tanggal ED': m.expiryDate || '-',
                'Sisa Hari ED': st.daysToExpiry === null ? '-' : st.daysToExpiry,
                Status: st.labels.join(', '),
                Lokasi: m.storageLocation || '-',
                Supplier: m.supplier || '-',
              };
            }),
        };
      }

      // Evaluations
      const evals = assessments.filter(
        (a) =>
          inSection(a.departmentSection) &&
          (categoryFilter === 'ALL' || a.category === categoryFilter),
      );
      if (type === 'eval_annual') {
        const grp = new Map<string, { name: string; section: string; sum: number; count: number }>();
        evals.forEach((a) => {
          const cur = grp.get(a.employeeId) || {
            name: a.employeeName,
            section: a.departmentSection,
            sum: 0,
            count: 0,
          };
          cur.sum += a.averageScore;
          cur.count += 1;
          grp.set(a.employeeId, cur);
        });
        return {
          title: 'Ringkasan Performa Karyawan Tahunan',
          rows: Array.from(grp.values()).map((v) => ({
            Karyawan: v.name,
            Seksi: v.section,
            'Jumlah Evaluasi': v.count,
            'Rata-rata Tahunan': Number((v.sum / v.count).toFixed(1)),
          })),
        };
      }
      return {
        title: 'Laporan Evaluasi Kinerja Bulanan',
        rows: evals.map((a) => ({
          Periode: a.periodMonth,
          Karyawan: a.employeeName,
          Seksi: a.departmentSection,
          'Rata-rata': a.averageScore,
          Kategori: PERFORMANCE_CATEGORY_ID[a.category],
          Penilai: a.evaluatorName,
        })),
      };
    },
    [
      sectionFilter,
      categoryFilter,
      dateFrom,
      dateTo,
      employees,
      salesRecords,
      schedules,
      leaves,
      checkups,
      rawMaterials,
      assessments,
    ],
  );

  const { title, rows } = useMemo(() => buildReport(reportType), [buildReport, reportType]);
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  const handleDownloadAll = (format: 'excel' | 'pdf') => {
    const sheets: MultiReportSheet[] = availableReports.map((rep) => {
      const built = buildReport(rep.id, true);
      return {
        sheetName: rep.sheetName,
        title: built.title,
        rows: built.rows,
      };
    });
    const stamp = todayISO();
    const subtitle = `Periode: ${dateFrom || '-'} s/d ${dateTo || '-'} · Dicetak: ${stamp} · ${sheets.length} laporan`;
    if (format === 'excel') {
      exportAllReportsToExcel(`Semua_Laporan_Food_Service_${stamp}.xlsx`, sheets);
    } else {
      exportAllReportsToPDF(
        `Semua_Laporan_Food_Service_${stamp}.pdf`,
        'Paket Lengkap Laporan Food Service',
        subtitle,
        sheets,
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Laporan & Analitik"
        subtitle="Pusat pelaporan terpadu dengan filter fleksibel, ekspor satuan, dan unduh seluruh laporan sekaligus (Excel / PDF)."
        action={
          rows.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => exportToCSV(`${reportType}_${todayISO()}.csv`, rows)}
                className={btnSecondaryClass}
              >
                <Download className="w-4 h-4" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportToPDF(
                    `${reportType}_${todayISO()}.pdf`,
                    title,
                    `Dicetak: ${todayISO()} · ${rows.length} baris`,
                    columns,
                    rows.map((r) => columns.map((c) => r[c])),
                  )
                }
                className={btnSecondaryClass}
              >
                <FileText className="w-4 h-4" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => exportToExcel(`${reportType}_${todayISO()}.xlsx`, title, rows)}
                className={btnPrimaryClass}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel (.xlsx)</span>
              </button>
            </>
          ) : undefined
        }
      />

      {/* Download ALL Reports Card */}
      <div className="rounded-xl bg-[#111827] border border-[#D4AF37]/35 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5 text-[#E5C158]" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Unduh Semua Laporan Sekaligus ({availableReports.length} laporan)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Menggabungkan seluruh laporan yang sesuai hak akses Anda dan rentang tanggal aktif ke dalam satu file Excel multi-sheet (lengkap dengan Ringkasan) atau satu dokumen PDF terstruktur.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => handleDownloadAll('pdf')}
            className={btnSecondaryClass}
          >
            <FileText className="w-4 h-4 text-rose-400" />
            <span>Unduh Semua (PDF)</span>
          </button>
          <button
            type="button"
            onClick={() => handleDownloadAll('excel')}
            className={btnPrimaryClass}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Unduh Semua (Excel)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        <select
          value={reportType}
          onChange={(e) => {
            const next = e.target.value as ReportType;
            if (next.startsWith('sales_') !== reportType.startsWith('sales_')) {
              setSectionFilter('ALL');
            }
            setReportType(next);
          }}
          className={`${inputClass} xl:col-span-2`}
        >
          {availableReports.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <select
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value)}
          className={inputClass}
        >
          <option value="ALL">
            {reportType.startsWith('sales_')
              ? `${COMBINED_SALES_LABEL} (Gabungan)`
              : 'Semua Seksi'}
          </option>
          {(reportType.startsWith('sales_') ? SALES_SECTIONS : ALL_SECTIONS).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {reportType.startsWith('eval_') ? (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | PerformanceCategory)}
            className={`${inputClass} md:col-span-2`}
          >
            <option value="ALL">Semua Kategori</option>
            {(Object.keys(PERFORMANCE_CATEGORY_ID) as PerformanceCategory[]).map((c) => (
              <option key={c} value={c}>
                {PERFORMANCE_CATEGORY_ID[c]}
              </option>
            ))}
          </select>
        ) : (
          <>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={inputClass} aria-label="Dari tanggal" />
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={inputClass} aria-label="Sampai tanggal" />
          </>
        )}
      </div>

      <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45] flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          <span className="text-xs font-mono text-slate-400 tabular-nums">{rows.length} baris</span>
        </div>
        {rows.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Tidak ada data yang sesuai dengan filter laporan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  {columns.map((c) => (
                    <th key={c} className="py-3 px-4 whitespace-nowrap">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {rows.slice(0, 100).map((r, i) => (
                  <tr key={i} className="hover:bg-[#1E293B]/40">
                    {columns.map((c) => (
                      <td key={c} className="py-2.5 px-4 text-xs text-slate-200 tabular-nums whitespace-nowrap">
                        {String(r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
