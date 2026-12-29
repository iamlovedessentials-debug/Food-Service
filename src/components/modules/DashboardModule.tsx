import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  ArrowRight,
  Award,
  CalendarClock,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  Database,
  FileBarChart2,
  Images,
  Lock,
  Megaphone,
  Network,
  Package,
  Pause,
  Play,
  Plus,
  Settings,
  Stethoscope,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  DEFAULT_DASHBOARD_SLIDES,
  GENERATED_ASSETS,
  SALES_SECTIONS,
  COMBINED_SALES_LABEL,
  ALL_SECTIONS,
  SHIFT_DISPLAY_ID,
  SHIFT_STYLES,
  type DashboardSlide,
  type Employee,
  type LeaveRequest,
  type MedicalCheckup,
  type NavSection,
  type PerformanceAssessment,
  type SalesRecord,
  type SystemSetting,
  type UserAccount,
  type WorkSchedule,
} from '../../types';
import { calcSalesMetrics, formatDateID, formatIDR, formatPct, monthLabelID, safeImageUrl, todayISO } from '../../utils/format';
import {
  Avatar,
  EmptyState,
  MetricBlock,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
} from '../ui/Primitives';

interface DashboardProps {
  user: UserAccount;
  setting: SystemSetting;
  dashboardSlides: DashboardSlide[];
  employees: Employee[];
  salesRecords: SalesRecord[];
  workSchedules: WorkSchedule[];
  leaveRequests: LeaveRequest[];
  medicalCheckups: MedicalCheckup[];
  assessments: PerformanceAssessment[];
  canAccessSales: boolean;
  canAccessEvaluations: boolean;
  showDemoData: boolean;
  seeding: boolean;
  onSeedDemo: () => void;
  onNavigate: (section: NavSection) => void;
}

export function DashboardModule({
  user,
  setting,
  dashboardSlides,
  employees,
  salesRecords,
  workSchedules,
  leaveRequests,
  medicalCheckups,
  assessments,
  canAccessSales,
  canAccessEvaluations,
  showDemoData,
  seeding,
  onSeedDemo,
  onNavigate,
}: DashboardProps) {
  const today = todayISO();
  const isAdminOrMgr = user.role === 'admin' || user.role === 'department_manager';
  const isAdmin = user.role === 'admin';

  // Active slider photos (admin-configured or default starter slides)
  const activeSlides = useMemo(() => {
    const custom = dashboardSlides.filter((s) => s.isActive && s.imageUrl);
    return custom.length > 0 ? custom : DEFAULT_DASHBOARD_SLIDES;
  }, [dashboardSlides]);

  const [slideIdx, setSlideIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [hoverPaused, setHoverPaused] = useState(false);

  useEffect(() => {
    if (slideIdx >= activeSlides.length) setSlideIdx(0);
  }, [activeSlides.length, slideIdx]);

  useEffect(() => {
    if (!autoPlay || hoverPaused || activeSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((i) => (i + 1) % activeSlides.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [autoPlay, hoverPaused, activeSlides.length]);

  const heroBg = safeImageUrl(setting.heroImageUrl) || GENERATED_ASSETS.heroBg;
  const heroTitle = setting.heroTitle?.trim() || 'Welcome to Food Service';
  const heroSubtitle =
    setting.heroSubtitle?.trim() ||
    `Halo, ${user.displayName} — kelola operasional harian, kinerja tim, dan momen terbaik ${setting.storeName} dari satu ruang kerja terpadu.`;

  const quickLinks = useMemo(() => {
    const links: Array<{
      id: NavSection;
      label: string;
      desc: string;
      icon: React.ComponentType<{ className?: string }>;
      accent: string;
    }> = [
      { id: 'employees', label: 'Karyawan', desc: 'Data, ultah & kontrak', icon: Users, accent: 'text-[#E5C158]' },
      ...(canAccessSales
        ? [{ id: 'sales' as NavSection, label: 'KPI Penjualan', desc: 'Bakery & Hot Food', icon: TrendingUp, accent: 'text-emerald-400' }]
        : []),
      { id: 'organization', label: 'Struktur', desc: 'Bagan organisasi', icon: Network, accent: 'text-sky-400' },
      { id: 'schedule', label: 'Jadwal Kerja', desc: 'Shift harian tim', icon: CalendarClock, accent: 'text-indigo-400' },
      { id: 'inventory', label: 'Stok Bahan', desc: 'Stok & kadaluarsa', icon: Package, accent: 'text-amber-300' },
      { id: 'leave', label: 'Manajemen Cuti', desc: 'Pengajuan & izin', icon: CalendarOff, accent: 'text-amber-400' },
      { id: 'medical', label: 'MCU', desc: 'Jadwal kesehatan', icon: Stethoscope, accent: 'text-teal-400' },
      { id: 'gallery', label: 'Galeri Aktivitas', desc: 'Foto & dokumentasi', icon: Images, accent: 'text-rose-400' },
      { id: 'information', label: 'Informasi', desc: 'Pengumuman & media', icon: Megaphone, accent: 'text-[#E5C158]' },
      ...(canAccessEvaluations
        ? [{ id: 'performance' as NavSection, label: 'Evaluasi', desc: 'Penilaian rahasia', icon: Award, accent: 'text-[#E5C158]' }]
        : []),
      { id: 'reports', label: 'Laporan', desc: 'Excel, PDF & CSV', icon: FileBarChart2, accent: 'text-sky-400' },
    ];
    return links;
  }, [canAccessSales, canAccessEvaluations]);

  const activeEmployees = employees.filter((e) => e.isActive);
  const inactiveEmployees = employees.filter((e) => !e.isActive);

  // Employee counts by section
  const sectionCounts = useMemo(
    () =>
      ALL_SECTIONS.map((sec) => ({
        section: sec === 'Food Service Management' ? 'Manajemen' : sec,
        jumlah: activeEmployees.filter((e) => e.departmentSection === sec).length,
      })),
    [activeEmployees],
  );

  // Sales metrics for today (or latest available day if today has no input yet)
  const salesOverview = useMemo(() => {
    const todayRows = salesRecords.filter((r) => r.date === today);
    const latestDate = salesRecords[0]?.date;
    const rows = todayRows.length > 0 ? todayRows : salesRecords.filter((r) => r.date === latestDate);
    const totalSales = rows.reduce((s, r) => s + r.salesThisYear, 0);
    const totalBudget = rows.reduce((s, r) => s + r.dailyBudget, 0);
    const totalLastYear = rows.reduce((s, r) => s + r.salesLastYear, 0);
    const metrics = calcSalesMetrics(totalSales, totalBudget, totalLastYear);
    return {
      referenceDate: todayRows.length > 0 ? today : latestDate,
      totalSales,
      totalBudget,
      totalLastYear,
      ...metrics,
    };
  }, [salesRecords, today]);

  // Daily trend (last 10 distinct daily dates)
  const dailyTrend = useMemo(() => {
    const byDate = new Map<string, { date: string; aktual: number; budget: number; lalu: number }>();
    salesRecords.forEach((r) => {
      // exclude monthly summary rows keyed mid-month demo if huge
      const cur = byDate.get(r.date) || { date: r.date, aktual: 0, budget: 0, lalu: 0 };
      cur.aktual += r.salesThisYear;
      cur.budget += r.dailyBudget;
      cur.lalu += r.salesLastYear;
      byDate.set(r.date, cur);
    });
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((d) => d.budget < 300_000_000)
      .slice(-10)
      .map((d) => ({
        tanggal: d.date.slice(5),
        aktual: Math.round(d.aktual / 1_000_000),
        budget: Math.round(d.budget / 1_000_000),
      }));
  }, [salesRecords]);

  // Section sales comparison (Bakery, Hot Food + combined Food Service)
  const sectionSales = useMemo(() => {
    const perDept = SALES_SECTIONS.map((sec) => {
      const rows = salesRecords.filter(
        (r) => r.departmentSection === sec && r.date === salesOverview.referenceDate,
      );
      const actual = rows.reduce((s, r) => s + r.salesThisYear, 0);
      const budget = rows.reduce((s, r) => s + r.dailyBudget, 0);
      return {
        seksi: sec,
        aktual: Math.round(actual / 1_000_000),
        budget: Math.round(budget / 1_000_000),
      };
    });
    const combinedActual = perDept.reduce((s, d) => s + d.aktual, 0);
    const combinedBudget = perDept.reduce((s, d) => s + d.budget, 0);
    return [
      ...perDept,
      {
        seksi: COMBINED_SALES_LABEL,
        aktual: combinedActual,
        budget: combinedBudget,
      },
    ];
  }, [salesRecords, salesOverview.referenceDate]);

  // Schedule today
  const todaySchedules = workSchedules.filter((s) => s.date === today);
  const onDayOffToday = todaySchedules.filter(
    (s) => s.shift === 'Day Off' || s.shift === 'Annual Leave',
  );
  const onLeaveToday = leaveRequests.filter(
    (l) => l.status === 'Approved' && l.startDate <= today && l.endDate >= today,
  );
  const pendingLeaves = leaveRequests.filter((l) => l.status === 'Pending');

  // MCU summary
  const mcuCompleted = medicalCheckups.filter((m) => m.status === 'Completed').length;
  const mcuPending = medicalCheckups.filter((m) => m.status === 'Pending' || m.status === 'Rescheduled').length;
  const mcuUpcoming = medicalCheckups.filter(
    (m) => (m.status === 'Scheduled' || m.status === 'Rescheduled') && m.checkupDate >= today,
  );

  // Performance summary
  const avgPerf = useMemo(() => {
    if (assessments.length === 0) return 0;
    const sum = assessments.reduce((acc, a) => acc + a.averageScore, 0);
    return Math.round((sum / assessments.length) * 10) / 10;
  }, [assessments]);

  const perfTrend = useMemo(() => {
    const byMonth = new Map<string, { sum: number; count: number }>();
    assessments.forEach((a) => {
      const cur = byMonth.get(a.periodMonth) || { sum: 0, count: 0 };
      cur.sum += a.averageScore;
      cur.count += 1;
      byMonth.set(a.periodMonth, cur);
    });
    return Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([m, v]) => ({
        bulan: monthLabelID(m),
        rata: Math.round((v.sum / v.count) * 10) / 10,
      }));
  }, [assessments]);

  const isEmpty = employees.length === 0 && salesRecords.length === 0 && workSchedules.length === 0;

  return (
    <div className="space-y-6">
      {/* Engaging Hero Banner ("Welcome to Food Service") */}
      <section className="relative rounded-2xl overflow-hidden border border-[#1F2D45] bg-[#0F172A] min-h-[250px] sm:min-h-[290px] flex items-end">
        <img
          src={heroBg}
          alt={heroTitle}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#070C17]/95 via-[#0B1120]/80 to-[#0B1120]/35" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070C17]/90 via-transparent to-transparent" />

        {isAdmin && (
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="absolute top-4 right-4 z-10 inline-flex items-center gap-1.5 rounded-lg bg-[#0B1120]/80 hover:bg-[#1E293B] backdrop-blur-xs border border-[#293548] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-[#E5C158]" />
            <span>Atur Banner &amp; Slider</span>
          </button>
        )}

        <div className="relative z-10 w-full p-6 sm:p-8 lg:p-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#E5C158]">
              {setting.storeName} · {formatDateID(today)}
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-tight">
              {heroTitle}
            </h1>
            <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed max-w-xl">
              {heroSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isAdminOrMgr && isEmpty && (
              <button
                type="button"
                onClick={onSeedDemo}
                disabled={seeding}
                className={btnPrimaryClass}
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? 'Memuat...' : 'Muat Data Contoh'}</span>
              </button>
            )}
            {canAccessSales ? (
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className={isEmpty && isAdminOrMgr ? btnSecondaryClass : btnPrimaryClass}
              >
                <Plus className="w-4 h-4" />
                <span>Input Penjualan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('leave')}
                className={btnPrimaryClass}
              >
                <Plus className="w-4 h-4" />
                <span>Ajukan Cuti</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('gallery')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A]/85 hover:bg-[#1E293B] backdrop-blur-xs border border-[#334155] text-slate-100 px-4 py-2 text-sm font-medium transition-colors cursor-pointer"
            >
              <Images className="w-4 h-4 text-[#E5C158]" />
              <span>Galeri Aktivitas</span>
            </button>
          </div>
        </div>
      </section>

      {/* Accompanying Photo Slider */}
      {activeSlides.length > 0 && (
        <section
          className="relative rounded-2xl overflow-hidden border border-[#1F2D45] bg-[#0F172A] h-56 sm:h-64 lg:h-72 group"
          onMouseEnter={() => setHoverPaused(true)}
          onMouseLeave={() => setHoverPaused(false)}
          aria-label="Slider foto Food Service"
        >
          {activeSlides.map((slide, idx) => (
            <div
              key={slide.id}
              className={`absolute inset-0 ${
                idx === slideIdx ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none'
              }`}
            >
              <img
                src={safeImageUrl(slide.imageUrl) || GENERATED_ASSETS.slideBakery}
                alt={slide.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070C17]/90 via-[#070C17]/25 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 pr-28">
                <p className="text-base sm:text-lg font-semibold text-white">
                  {slide.title}
                </p>
                {slide.caption && (
                  <p className="text-xs sm:text-sm text-slate-200/90 mt-0.5 max-w-2xl line-clamp-2">
                    {slide.caption}
                  </p>
                )}
              </div>
            </div>
          ))}

          {activeSlides.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => setSlideIdx((i) => (i - 1 + activeSlides.length) % activeSlides.length)}
                aria-label="Slide sebelumnya"
                className="absolute left-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-[#0B1120]/70 hover:bg-[#0B1120] border border-[#293548] text-slate-200 hover:text-[#E5C158] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSlideIdx((i) => (i + 1) % activeSlides.length)}
                aria-label="Slide berikutnya"
                className="absolute right-3 top-1/2 -translate-y-1/2 z-20 p-2 rounded-full bg-[#0B1120]/70 hover:bg-[#0B1120] border border-[#293548] text-slate-200 hover:text-[#E5C158] opacity-80 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>

              <div className="absolute bottom-5 right-5 z-20 flex items-center gap-2">
                <div className="flex items-center gap-1.5">
                  {activeSlides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSlideIdx(idx)}
                      aria-label={`Tampilkan slide ${idx + 1}`}
                      className={`h-1.5 rounded-full cursor-pointer ${
                        idx === slideIdx ? 'w-6 bg-[#D4AF37]' : 'w-1.5 bg-slate-400/60 hover:bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setAutoPlay((v) => !v)}
                  title={autoPlay ? 'Jeda slider' : 'Putar slider'}
                  aria-label={autoPlay ? 'Jeda slider' : 'Putar slider'}
                  className="p-1.5 rounded-full bg-[#0B1120]/75 border border-[#293548] text-slate-200 hover:text-[#E5C158] cursor-pointer"
                >
                  {autoPlay ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {/* Direct Access Quick-Navigation Buttons */}
      <section aria-label="Akses cepat halaman">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-200">Akses Cepat Menu</h2>
          <span className="text-[11px] text-slate-400">
            {showDemoData ? 'Menampilkan data contoh & produksi' : 'Hanya data produksi'}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
          {quickLinks.map((link) => {
            const Icon = link.icon;
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => onNavigate(link.id)}
                className="group rounded-xl bg-[#111827] hover:bg-[#172033] border border-[#1F2D45] hover:border-[#D4AF37]/50 p-3.5 text-left transition-all cursor-pointer flex flex-col gap-2"
              >
                <div className="w-8 h-8 rounded-lg bg-[#0B1120] border border-[#1F2D45] flex items-center justify-center group-hover:border-[#D4AF37]/40 transition-colors">
                  <Icon className={`w-4 h-4 ${link.accent}`} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-100 truncate">{link.label}</p>
                  <p className="text-[10px] text-slate-400 truncate mt-0.5">{link.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {isEmpty && isAdminOrMgr ? (
        <EmptyState
          title="Belum Ada Data Operasional"
          description="Mulai dengan menambahkan karyawan dan penjualan secara manual, atau muat dataset contoh (demo) untuk langsung mencoba seluruh grafik, jadwal, cuti, MCU, dan evaluasi kinerja."
          action={
            <button
              type="button"
              onClick={onSeedDemo}
              disabled={seeding}
              className={btnPrimaryClass}
            >
              <Database className="w-4 h-4" />
              <span>{seeding ? 'Memuat Data Contoh...' : 'Muat Data Contoh (Demo)'}</span>
            </button>
          }
        />
      ) : null}

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricBlock
          label="Total Karyawan Aktif"
          value={`${activeEmployees.length}`}
          meta={`${inactiveEmployees.length} nonaktif · ${ALL_SECTIONS.length} seksi`}
          tone="default"
        />
        {canAccessSales ? (
          <>
            <MetricBlock
              label={`Penjualan ${salesOverview.referenceDate === today ? 'Hari Ini' : 'Terbaru'}`}
              value={formatIDR(salesOverview.totalSales, true)}
              meta={`Budget ${formatIDR(salesOverview.totalBudget, true)}`}
              tone="gold"
            />
            <MetricBlock
              label="Pencapaian Budget"
              value={formatPct(salesOverview.budgetAchievement)}
              meta={`Selisih ${formatIDR(salesOverview.salesVsBudget, true)}`}
              tone={salesOverview.budgetAchievement >= 100 ? 'positive' : 'warn'}
            />
            <MetricBlock
              label="Pertumbuhan vs Tahun Lalu"
              value={formatPct(salesOverview.salesGrowth, true)}
              meta={`Tahun lalu ${formatIDR(salesOverview.totalLastYear, true)}`}
              tone={salesOverview.salesGrowth >= 0 ? 'blue' : 'negative'}
            />
          </>
        ) : (
          <>
            <MetricBlock
              label="Jadwal Hari Ini"
              value={`${todaySchedules.length}`}
              meta={`${onDayOffToday.length} hari libur`}
              tone="blue"
            />
            <MetricBlock
              label="Pengajuan Cuti Menunggu"
              value={`${pendingLeaves.length}`}
              meta={`${onLeaveToday.length} sedang cuti hari ini`}
              tone="warn"
            />
            <MetricBlock
              label="Status Medical Check-Up"
              value={`${mcuCompleted} selesai`}
              meta={`${mcuUpcoming.length} jadwal mendatang`}
              tone="positive"
            />
          </>
        )}
      </div>

      {/* Main Analytics Row (Sales charts for Supervisors/Managers/Admins) */}
      {canAccessSales && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
          <div className="xl:col-span-2 rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">
                  Tren Penjualan Harian vs Budget
                </h3>
                <p className="text-xs text-slate-400">
                  Perbandingan aktual dan target harian (dalam jutaan Rupiah)
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#E5C158] hover:text-[#f0d377] whitespace-nowrap cursor-pointer"
              >
                <span>Detail KPI</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {dailyTrend.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailyTrend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="tanggal" stroke="#64748B" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748B" fontSize={11} tickLine={false} unit="jt" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: '1px solid #293548',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#E2E8F0',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="budget"
                      name="Budget (jt)"
                      stroke="#3B82F6"
                      strokeWidth={2}
                      fill="transparent"
                      strokeDasharray="4 4"
                    />
                    <Area
                      type="monotone"
                      dataKey="aktual"
                      name="Aktual (jt)"
                      stroke="#D4AF37"
                      strokeWidth={2.5}
                      fill="url(#goldArea)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-64 flex items-center justify-center text-sm text-slate-400">
                Belum ada catatan penjualan harian.
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
            <div className="mb-4">
              <h3 className="text-base font-semibold text-slate-100">
                Penjualan per Departemen
              </h3>
              <p className="text-xs text-slate-400">
                {salesOverview.referenceDate
                  ? `Data ${formatDateID(salesOverview.referenceDate)}`
                  : 'Menunggu input'}
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sectionSales} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="seksi" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} unit="jt" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #293548',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#E2E8F0',
                    }}
                  />
                  <Bar dataKey="budget" name="Budget (jt)" fill="#293548" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="aktual" name="Aktual (jt)" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Operational Grid: Schedule Today, MCU & Employees by Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Today's Schedule */}
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">Jadwal Hari Ini</h3>
              <p className="text-xs text-slate-400">
                {todaySchedules.length} terjadwal · {onDayOffToday.length} libur · {onLeaveToday.length} cuti
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Lihat
            </button>
          </div>
          {todaySchedules.length > 0 ? (
            <div className="divide-y divide-[#1F2D45] max-h-64 overflow-y-auto">
              {todaySchedules.slice(0, 7).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={s.employeeName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-200 truncate">{s.employeeName}</p>
                      <p className="text-xs text-slate-400 truncate">{s.departmentSection}</p>
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-md whitespace-nowrap ${
                      SHIFT_STYLES[s.shift] ||
                      'bg-slate-700/40 text-slate-400 border border-slate-600/40'
                    }`}
                  >
                    {SHIFT_DISPLAY_ID[s.shift] || s.shift}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400 py-8 text-center">
              Belum ada jadwal shift untuk hari ini.
            </p>
          )}
        </div>

        {/* Employees by Section + Leaves */}
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-100">Komposisi Tim</h3>
                <p className="text-xs text-slate-400">Distribusi karyawan aktif per seksi</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('employees')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Kelola
              </button>
            </div>
            <div className="space-y-3">
              {sectionCounts.map((s) => {
                const pct = activeEmployees.length > 0 ? Math.round((s.jumlah / activeEmployees.length) * 100) : 0;
                return (
                  <div key={s.section} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{s.section}</span>
                      <span className="font-mono tabular-nums text-slate-400">
                        {s.jumlah} org · {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#1E293B] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#3B82F6]"
                        style={{ width: `${Math.max(pct, s.jumlah > 0 ? 8 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#1F2D45] flex items-center justify-between text-xs">
            <span className="text-slate-400">Cuti menunggu persetujuan</span>
            <button
              type="button"
              onClick={() => onNavigate('leave')}
              className="font-mono font-semibold text-[#E5C158] hover:underline cursor-pointer"
            >
              {pendingLeaves.length} pengajuan
            </button>
          </div>
        </div>

        {/* Medical Check-Up & Confidential Performance Summary */}
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-semibold text-slate-100">Medical Check-Up</h3>
              <button
                type="button"
                onClick={() => onNavigate('medical')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Jadwal
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-3">
                <p className="font-mono text-lg font-semibold text-sky-400 tabular-nums">{mcuUpcoming.length}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Akan Datang</p>
              </div>
              <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-3">
                <p className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">{mcuCompleted}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Selesai</p>
              </div>
              <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-3">
                <p className="font-mono text-lg font-semibold text-amber-400 tabular-nums">{mcuPending}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Menunggu</p>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#1F2D45]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-semibold text-slate-100 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#E5C158]" />
                <span>Evaluasi Kinerja</span>
              </h3>
              {canAccessEvaluations && (
                <button
                  type="button"
                  onClick={() => onNavigate('performance')}
                  className="text-xs font-medium text-[#E5C158] hover:underline cursor-pointer"
                >
                  Buka
                </button>
              )}
            </div>
            {canAccessEvaluations ? (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-slate-400">Rata-rata Departemen</span>
                  <span className="font-mono text-xl font-semibold text-[#E5C158] tabular-nums">
                    {avgPerf > 0 ? avgPerf.toFixed(1) : '-'} / 100
                  </span>
                </div>
                {perfTrend.length > 0 ? (
                  <div className="h-20 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={perfTrend}>
                        <XAxis dataKey="bulan" stroke="#64748B" fontSize={10} tickLine={false} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0F172A',
                            border: '1px solid #293548',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="rata" name="Rata-rata" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">Belum ada penilaian tersimpan.</p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                Laporan evaluasi kinerja bersifat rahasia dan hanya dapat diakses oleh manajemen yang berwenang.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
