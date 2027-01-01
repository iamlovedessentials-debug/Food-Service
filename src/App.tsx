/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  Users,
  TrendingUp,
  Network,
  CalendarClock,
  Package,
  ClipboardCheck,
  CalendarOff,
  Stethoscope,
  Award,
  Images,
  Megaphone,
  FileBarChart2,
  ShieldCheck,
  Settings,
  Bell,
  Menu,
  X,
  LogOut,
  Check,
  ChevronDown,
  MailWarning,
} from 'lucide-react';
import {
  auth,
  consumePendingRegistration,
  logOutUser,
  registerWithUserId,
  resendVerificationEmail,
  sendPasswordResetForIdentifier,
  signInWithGoogle,
  signInWithUserId,
} from './lib/firebase';
import {
  ensureUserProfile,
  loadAppData,
  loadPublicBranding,
  purgeDemoData,
  saveDocument,
  seedDemoData,
} from './lib/firestoreService';
import {
  DEFAULT_PUBLIC_BRANDING,
  GENERATED_ASSETS,
  ROLE_LABELS_ID,
  type ActivityPhoto,
  type Announcement,
  type AuditLog,
  type DashboardSlide,
  type Employee,
  type EmployeeHighlight,
  type LeaveRequest,
  type MedicalCheckup,
  type NavSection,
  type OrgPosition,
  type PerformanceAssessment,
  type PublicBranding,
  type RawMaterialItem,
  type SalesRecord,
  type StockOpnameCountEntry,
  type StockOpnameFinancial,
  type StockOpnameItem,
  type SystemNotification,
  type SystemSetting,
  type UserAccount,
  type WorkSchedule,
} from './types';
import { formatDateTimeID, safeImageUrl, USER_ID_AUTH_DOMAIN } from './utils/format';
import { AppErrorBoundary, Avatar, ToastBanner } from './components/ui/Primitives';
import { PageTransitionLoader } from './components/ui/PageTransitionLoader';
import { LoginView } from './components/LoginView';
import { DashboardModule } from './components/modules/DashboardModule';
import { EmployeesModule } from './components/modules/EmployeesModule';
import { SalesKpiModule } from './components/modules/SalesKpiModule';
import { OrgStructureModule } from './components/modules/OrgStructureModule';
import { ScheduleModule } from './components/modules/ScheduleModule';
import { RawMaterialStockModule } from './components/modules/RawMaterialStockModule';
import { StockOpnameModule } from './components/modules/StockOpnameModule';
import { LeaveModule } from './components/modules/LeaveModule';
import { MedicalCheckupModule } from './components/modules/MedicalCheckupModule';
import { PerformanceModule } from './components/modules/PerformanceModule';
import { ActivityGalleryModule } from './components/modules/ActivityGalleryModule';
import { InformationModule } from './components/modules/InformationModule';
import { ReportsModule } from './components/modules/ReportsModule';
import { UserManagementModule } from './components/modules/UserManagementModule';
import { SettingsModule } from './components/modules/SettingsModule';

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Beranda', icon: LayoutDashboard },
  { id: 'employees', label: 'Manajemen Karyawan', shortLabel: 'Karyawan', icon: Users },
  { id: 'sales', label: 'KPI Penjualan Harian', shortLabel: 'KPI Sales', icon: TrendingUp },
  { id: 'organization', label: 'Struktur Organisasi', shortLabel: 'Organisasi', icon: Network },
  { id: 'schedule', label: 'Jadwal Kerja Harian', shortLabel: 'Jadwal', icon: CalendarClock },
  { id: 'inventory', label: 'Stok Bahan Baku', shortLabel: 'Stok', icon: Package },
  { id: 'stockOpname', label: 'Stock Opname', shortLabel: 'Opname', icon: ClipboardCheck },
  { id: 'leave', label: 'Manajemen Cuti', shortLabel: 'Cuti', icon: CalendarOff },
  { id: 'medical', label: 'Medical Check-Up', shortLabel: 'MCU', icon: Stethoscope },
  { id: 'performance', label: 'Evaluasi Kinerja', shortLabel: 'Evaluasi', icon: Award },
  { id: 'gallery', label: 'Galeri Aktivitas', shortLabel: 'Galeri', icon: Images },
  { id: 'information', label: 'Informasi', shortLabel: 'Info', icon: Megaphone },
  { id: 'reports', label: 'Laporan & Analitik', shortLabel: 'Laporan', icon: FileBarChart2 },
  { id: 'users', label: 'Manajemen Pengguna', shortLabel: 'Pengguna', icon: ShieldCheck },
  { id: 'settings', label: 'Pengaturan', shortLabel: 'Setelan', icon: Settings },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserAccount | null>(null);
  const [emailUnverified, setEmailUnverified] = useState(false);
  const [resendingVerify, setResendingVerify] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [showDemoData, setShowDemoData] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null,
  );
  const [showLoginTransition, setShowLoginTransition] = useState(false);
  const pendingLoginTransitionRef = useRef(false);

  // Domain data state (loaded from Firestore)
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [orgPositions, setOrgPositions] = useState<OrgPosition[]>([]);
  const [salesRecords, setSalesRecords] = useState<SalesRecord[]>([]);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [medicalCheckups, setMedicalCheckups] = useState<MedicalCheckup[]>([]);
  const [assessments, setAssessments] = useState<PerformanceAssessment[]>([]);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [dashboardSlides, setDashboardSlides] = useState<DashboardSlide[]>([]);
  const [employeeHighlights, setEmployeeHighlights] = useState<EmployeeHighlight[]>([]);
  const [activityGallery, setActivityGallery] = useState<ActivityPhoto[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterialItem[]>([]);
  const [stockOpnameItems, setStockOpnameItems] = useState<StockOpnameItem[]>([]);
  const [stockOpnameCounts, setStockOpnameCounts] = useState<StockOpnameCountEntry[]>([]);
  const [stockOpnameFinancials, setStockOpnameFinancials] = useState<StockOpnameFinancial[]>([]);
  const [branding, setBranding] = useState<PublicBranding>({ ...DEFAULT_PUBLIC_BRANDING });
  const [setting, setSetting] = useState<SystemSetting>({
    id: 'global',
    departmentName: 'Food Service Department',
    storeName: 'Grand Fresh Supermarket',
    currency: 'IDR',
    showDemoData: true,
    demoSeeded: false,
  });

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  }, []);

  const refreshData = useCallback(async (profile?: UserAccount) => {
    const active = profile || userProfile;
    if (!active) return;
    setLoadingData(true);
    try {
      const data = await loadAppData(active);
      setEmployees(data.employees);
      setOrgPositions(data.orgPositions);
      setSalesRecords(data.salesRecords);
      setWorkSchedules(data.workSchedules);
      setLeaveRequests(data.leaveRequests);
      setMedicalCheckups(data.medicalCheckups);
      setAssessments(data.performanceAssessments);
      setNotifications(data.notifications);
      setAuditLogs(data.auditLogs);
      setUsers(data.users);
      setDashboardSlides(data.dashboardSlides);
      setEmployeeHighlights(data.employeeHighlights);
      setActivityGallery(data.activityGallery);
      setAnnouncements(data.announcements);
      setRawMaterials(data.rawMaterialStock);
      setStockOpnameItems(data.stockOpnameItems);
      setStockOpnameCounts(data.stockOpnameCounts);
      setStockOpnameFinancials(data.stockOpnameFinancials);
      setSetting(data.setting);
      if (typeof data.setting.showDemoData === 'boolean') {
        setShowDemoData(data.setting.showDemoData);
      }
    } catch {
      notify('error', 'Sebagian data gagal dimuat dari database.');
    } finally {
      setLoadingData(false);
    }
  }, [userProfile, notify]);

  // Load public login branding (logo & background) before authentication
  useEffect(() => {
    loadPublicBranding().then(setBranding).catch(() => {});
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUserProfile(null);
        setEmailUnverified(false);
        setAuthReady(true);
        return;
      }
      try {
        const pending = consumePendingRegistration();
        const isPasswordAcct = fbUser.providerData.some((p) => p.providerId === 'password');
        const hasRealEmail =
          Boolean(fbUser.email) && !fbUser.email!.toLowerCase().endsWith(`@${USER_ID_AUTH_DOMAIN}`);
        setEmailUnverified(Boolean(isPasswordAcct && hasRealEmail && !fbUser.emailVerified));

        const profile = await ensureUserProfile(
          fbUser.uid,
          fbUser.email || '',
          fbUser.displayName || pending?.displayName || '',
          fbUser.photoURL || '',
          pending?.userId,
        );
        setUserProfile(profile);
        setActiveNav('dashboard');
        if (pendingLoginTransitionRef.current) {
          pendingLoginTransitionRef.current = false;
          setShowLoginTransition(true);
        }
        setAuthReady(true);
        await refreshData(profile);
      } catch {
        pendingLoginTransitionRef.current = false;
        setShowLoginTransition(false);
        setUserProfile(null);
        setEmailUnverified(false);
        setAuthReady(true);
        notify('error', 'Gagal memverifikasi profil pengguna.');
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // RBAC permissions
  const isMgrOrAdmin =
    userProfile?.role === 'admin' || userProfile?.role === 'department_manager';
  const isAdmin = userProfile?.role === 'admin';
  const canAccessSales = Boolean(isMgrOrAdmin || userProfile?.role === 'supervisor');
  const canAccessEvaluations = Boolean(
    isMgrOrAdmin || (userProfile?.role === 'supervisor' && userProfile?.canAccessEvaluations),
  );

  const visibleNav = useMemo(() => {
    return ALL_NAV_ITEMS.filter((item) => {
      if (item.id === 'performance') return canAccessEvaluations;
      return true;
    });
  }, [canAccessEvaluations]);

  // Ensure activeNav stays valid if role changes
  useEffect(() => {
    if (!visibleNav.some((n) => n.id === activeNav)) {
      setActiveNav('dashboard');
    }
  }, [visibleNav, activeNav]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const handleNavigate = useCallback((next: NavSection) => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setAccountMenuOpen(false);
    setActiveNav(next);
    window.scrollTo({ top: 0 });
  }, []);

  const handleLoginTransitionDone = useCallback(() => {
    setShowLoginTransition(false);
  }, []);

  // Demo vs Production record filters
  const vEmployees = useMemo(
    () => (showDemoData ? employees : employees.filter((e) => !e.isDemo)),
    [employees, showDemoData],
  );
  const vHighlights = useMemo(
    () => (showDemoData ? employeeHighlights : employeeHighlights.filter((h) => !h.isDemo)),
    [employeeHighlights, showDemoData],
  );
  const vOrg = useMemo(
    () => (showDemoData ? orgPositions : orgPositions.filter((o) => !o.isDemo)),
    [orgPositions, showDemoData],
  );
  const vSales = useMemo(
    () => (showDemoData ? salesRecords : salesRecords.filter((s) => !s.isDemo)),
    [salesRecords, showDemoData],
  );
  const vSchedules = useMemo(
    () => (showDemoData ? workSchedules : workSchedules.filter((s) => !s.isDemo)),
    [workSchedules, showDemoData],
  );
  const vLeaves = useMemo(
    () => (showDemoData ? leaveRequests : leaveRequests.filter((l) => !l.isDemo)),
    [leaveRequests, showDemoData],
  );
  const vMcus = useMemo(
    () => (showDemoData ? medicalCheckups : medicalCheckups.filter((m) => !m.isDemo)),
    [medicalCheckups, showDemoData],
  );
  const vAssessments = useMemo(
    () => (showDemoData ? assessments : assessments.filter((a) => !a.isDemo)),
    [assessments, showDemoData],
  );
  const vRawMaterials = useMemo(
    () => (showDemoData ? rawMaterials : rawMaterials.filter((m) => !m.isDemo)),
    [rawMaterials, showDemoData],
  );
  const vAnnouncements = useMemo(
    () => (showDemoData ? announcements : announcements.filter((a) => !a.isDemo)),
    [announcements, showDemoData],
  );
  const vStockOpnameItems = useMemo(
    () => (showDemoData ? stockOpnameItems : stockOpnameItems.filter((i) => !i.isDemo)),
    [stockOpnameItems, showDemoData],
  );
  const vStockOpnameCounts = useMemo(
    () => (showDemoData ? stockOpnameCounts : stockOpnameCounts.filter((c) => !c.isDemo)),
    [stockOpnameCounts, showDemoData],
  );
  const vStockOpnameFinancials = useMemo(
    () => (showDemoData ? stockOpnameFinancials : stockOpnameFinancials.filter((f) => !f.isDemo)),
    [stockOpnameFinancials, showDemoData],
  );

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleSeedDemo = async () => {
    if (!userProfile) return;
    setSeeding(true);
    try {
      await seedDemoData(userProfile);
      setShowDemoData(true);
      await refreshData(userProfile);
      notify('success', 'Data contoh (demo) berhasil dimuat terpisah dari data produksi.');
    } catch {
      notify('error', 'Gagal memuat data contoh.');
    } finally {
      setSeeding(false);
    }
  };

  const handlePurgeDemo = async () => {
    if (!userProfile) return;
    setSeeding(true);
    try {
      const count = await purgeDemoData(userProfile);
      await refreshData(userProfile);
      notify('success', `${count} data contoh telah dihapus. Data produksi tetap aman.`);
    } catch {
      notify('error', 'Gagal menghapus data contoh.');
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleDemo = async (val: boolean) => {
    setShowDemoData(val);
    if (isAdmin) {
      try {
        await saveDocument(
          'settings',
          'global',
          {
            departmentName: (setting.departmentName || 'Food Service Department').trim(),
            storeName: (setting.storeName || 'Grand Fresh Supermarket').trim(),
            currency: 'IDR',
            showDemoData: val,
            demoSeeded: Boolean(setting.demoSeeded),
            heroImageUrl: setting.heroImageUrl || '',
            heroTitle: setting.heroTitle || 'Welcome to Food Service',
            heroSubtitle: setting.heroSubtitle || '',
            updatedAt: new Date().toISOString(),
          },
          true,
        );
      } catch {
        // non-blocking preference toggle
      }
    }
  };

  const markNotifRead = async (n: SystemNotification) => {
    if (n.isRead) return;
    try {
      await saveDocument('notifications', n.id, { isRead: true }, false);
      setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, isRead: true } : item)));
    } catch {
      // ignore if user lacks write permission
    }
  };

  const handleLogout = async () => {
    setAccountMenuOpen(false);
    await logOutUser();
    setUserProfile(null);
    setEmployees([]);
    setSalesRecords([]);
    setWorkSchedules([]);
    setLeaveRequests([]);
    setMedicalCheckups([]);
    setAssessments([]);
    setOrgPositions([]);
    setNotifications([]);
    setAuditLogs([]);
    setDashboardSlides([]);
    setEmployeeHighlights([]);
    setActivityGallery([]);
    setAnnouncements([]);
    setRawMaterials([]);
    setStockOpnameItems([]);
    setStockOpnameCounts([]);
    setStockOpnameFinancials([]);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0B1120] text-slate-400 text-sm">
        Memuat aplikasi...
      </div>
    );
  }

  if (!userProfile) {
    return (
      <AppErrorBoundary>
        <LoginView
          branding={branding}
          onSignInWithUserId={async (userIdOrEmail, password) => {
            pendingLoginTransitionRef.current = true;
            try {
              await signInWithUserId(userIdOrEmail, password);
            } catch (err) {
              pendingLoginTransitionRef.current = false;
              throw err;
            }
          }}
          onRegisterWithUserId={async (userId, email, password, fullName) => {
            pendingLoginTransitionRef.current = true;
            try {
              await registerWithUserId(userId, email, password, fullName);
              notify('info', `Tautan verifikasi email telah dikirim ke ${email}.`);
            } catch (err) {
              pendingLoginTransitionRef.current = false;
              throw err;
            }
          }}
          onResetPassword={async (userIdOrEmail) => {
            return sendPasswordResetForIdentifier(userIdOrEmail);
          }}
          onSignInWithGoogle={async () => {
            pendingLoginTransitionRef.current = true;
            try {
              await signInWithGoogle();
            } catch (err) {
              pendingLoginTransitionRef.current = false;
              throw err;
            }
          }}
        />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </AppErrorBoundary>
    );
  }

  if (showLoginTransition) {
    return (
      <AppErrorBoundary>
        <PageTransitionLoader
          logoUrl={branding.logoUrl}
          onComplete={handleLoginTransitionDone}
        />
      </AppErrorBoundary>
    );
  }

  const currentNavLabel = visibleNav.find((n) => n.id === activeNav)?.label || 'Dashboard';
  const sidebarLogoSrc = safeImageUrl(branding.logoUrl) || GENERATED_ASSETS.brandLogo;

  return (
    <AppErrorBoundary>
      <div className="min-h-screen flex bg-[#0B1120] text-slate-100">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-64 shrink-0 bg-[#0F172A] border-r border-[#1F2D45] sticky top-0 h-screen">
          <div className="px-4 py-4 border-b border-[#1F2D45] flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#D4AF37]/40 bg-[#0B1120] shrink-0 flex items-center justify-center">
              <img
                src={sidebarLogoSrc}
                alt="Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight text-[#E5C158] truncate">
                Food Service MS
              </p>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">{setting.storeName}</p>
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Navigasi utama">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer text-left ${
                    active
                      ? 'bg-[#D4AF37]/15 text-[#E5C158]'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E293B]/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-[#070C17]/75"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-72 max-w-[82vw] bg-[#0F172A] border-r border-[#1F2D45] flex flex-col h-full z-10">
              <div className="px-4 py-3.5 border-b border-[#1F2D45] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg overflow-hidden border border-[#D4AF37]/40 bg-[#0B1120] shrink-0">
                    <img src={sidebarLogoSrc} alt="Logo" className="w-full h-full object-contain" />
                  </div>
                  <span className="text-sm font-bold text-[#E5C158] truncate">Food Service MS</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Tutup menu"
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                        active ? 'bg-[#D4AF37]/15 text-[#E5C158]' : 'text-slate-300 hover:bg-[#1E293B]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </aside>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Header */}
          <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 bg-[#0B1120]/95 backdrop-blur-xs border-b border-[#1F2D45]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka menu navigasi"
                className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:bg-[#1E293B]"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="text-sm font-medium text-slate-200 truncate">
                {setting.departmentName} <span className="text-slate-600 mx-1.5">/</span>{' '}
                <span className="text-[#E5C158]">{currentNavLabel}</span>
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {loadingData && (
                <span className="text-xs text-slate-400 hidden sm:inline">Menyinkronkan...</span>
              )}

              {/* Notification Center */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setNotifOpen((v) => !v);
                  }}
                  aria-label="Notifikasi"
                  className="relative p-2 rounded-lg text-slate-300 hover:text-white hover:bg-[#1E293B] cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D4AF37] text-[#0B1120] text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl bg-[#111827] border border-[#293548] shadow-2xl overflow-hidden z-40">
                    <div className="px-4 py-3 border-b border-[#1F2D45] flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-100">Notifikasi</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-slate-400 hover:text-white text-xs cursor-pointer"
                      >
                        Tutup
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#1F2D45]">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-400 text-center">
                          Belum ada notifikasi baru.
                        </p>
                      ) : (
                        notifications.slice(0, 15).map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 text-xs ${n.isRead ? 'opacity-65' : 'bg-[#172033]/60'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-medium text-slate-100">{n.title}</p>
                              {!n.isRead && (
                                <button
                                  type="button"
                                  onClick={() => markNotifRead(n)}
                                  title="Tandai dibaca"
                                  className="text-[#E5C158] hover:text-white shrink-0 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="text-slate-400 mt-1 leading-relaxed">{n.message}</p>
                            <p className="text-[10px] text-slate-500 mt-1">
                              {formatDateTimeID(n.createdAt)}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Account Dropdown */}
              <div ref={accountMenuRef} className="relative pl-2 border-l border-[#1F2D45]">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen(false);
                    setAccountMenuOpen((v) => !v);
                  }}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-[#1E293B] cursor-pointer"
                >
                  <Avatar src={userProfile.photoUrl} name={userProfile.displayName} size="sm" />
                  <div className="hidden sm:block text-left min-w-0">
                    <p className="text-xs font-semibold text-slate-100 max-w-[140px] truncate leading-tight">
                      {userProfile.displayName}
                    </p>
                    <p className="text-[10px] text-[#E5C158] max-w-[140px] truncate leading-tight mt-0.5">
                      {ROLE_LABELS_ID[userProfile.role]}
                    </p>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>

                {accountMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-60 rounded-xl bg-[#111827] border border-[#293548] shadow-2xl overflow-hidden z-40"
                  >
                    <div className="px-4 py-3 border-b border-[#1F2D45]">
                      <p className="text-xs font-semibold text-slate-100 truncate">
                        {userProfile.displayName}
                      </p>
                      <p className="text-[11px] text-[#E5C158] truncate mt-0.5">
                        {ROLE_LABELS_ID[userProfile.role]}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {userProfile.userId ? `@${userProfile.userId} · ` : ''}
                        {userProfile.email}
                      </p>
                    </div>
                    <div className="p-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNavigate('settings')}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 hover:bg-[#1E293B] cursor-pointer text-left"
                      >
                        <Settings className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>Pengaturan</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-300 hover:bg-rose-500/10 hover:text-rose-200 cursor-pointer text-left"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>Keluar</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Main Workspace Viewport */}
          <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
            {emailUnverified && (
              <div className="mb-5 rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-100">
                  <MailWarning className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Alamat email <strong>{userProfile.email}</strong> belum diverifikasi. Verifikasi email Anda untuk memastikan pemulihan kata sandi berjalan lancar.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={resendingVerify}
                    onClick={async () => {
                      setResendingVerify(true);
                      try {
                        await resendVerificationEmail();
                        notify('success', 'Email verifikasi telah dikirim ulang. Periksa kotak masuk atau folder spam Anda.');
                      } catch {
                        notify('error', 'Gagal mengirim ulang email verifikasi. Coba beberapa saat lagi.');
                      } finally {
                        setResendingVerify(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-medium text-amber-200 cursor-pointer disabled:opacity-60"
                  >
                    {resendingVerify ? 'Mengirim...' : 'Kirim Ulang'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!auth.currentUser) return;
                      try {
                        await auth.currentUser.reload();
                        if (auth.currentUser.emailVerified) {
                          setEmailUnverified(false);
                          notify('success', 'Terima kasih! Alamat email Anda sudah terverifikasi.');
                        } else {
                          notify('info', 'Email belum terverifikasi. Klik tautan di kotak masuk Anda terlebih dahulu.');
                        }
                      } catch {
                        notify('error', 'Gagal memeriksa status verifikasi. Periksa koneksi internet Anda.');
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#293548] text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Cek Status
                  </button>
                </div>
              </div>
            )}

            {activeNav === 'dashboard' && (
              <DashboardModule
                user={userProfile}
                setting={setting}
                dashboardSlides={dashboardSlides}
                employees={vEmployees}
                salesRecords={vSales}
                workSchedules={vSchedules}
                leaveRequests={vLeaves}
                medicalCheckups={vMcus}
                assessments={vAssessments}
                canAccessSales={true}
                canAccessEvaluations={canAccessEvaluations}
                showDemoData={showDemoData}
                seeding={seeding}
                onSeedDemo={handleSeedDemo}
                onNavigate={handleNavigate}
              />
            )}

            {activeNav === 'employees' && (
              <EmployeesModule
                user={userProfile}
                employees={vEmployees}
                highlights={vHighlights}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'sales' && (
              <SalesKpiModule
                user={userProfile}
                salesRecords={vSales}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'organization' && (
              <OrgStructureModule
                user={userProfile}
                positions={vOrg}
                employees={vEmployees}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'schedule' && (
              <ScheduleModule
                user={userProfile}
                schedules={vSchedules}
                employees={vEmployees}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'inventory' && (
              <RawMaterialStockModule
                user={userProfile}
                items={vRawMaterials}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'stockOpname' && (
              <StockOpnameModule
                user={userProfile}
                items={vStockOpnameItems}
                countEntries={vStockOpnameCounts}
                financials={vStockOpnameFinancials}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'leave' && (
              <LeaveModule
                user={userProfile}
                leaveRequests={vLeaves}
                employees={vEmployees}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'medical' && (
              <MedicalCheckupModule
                user={userProfile}
                checkups={vMcus}
                employees={vEmployees}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'performance' && canAccessEvaluations && (
              <PerformanceModule
                user={userProfile}
                assessments={vAssessments}
                employees={vEmployees}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'gallery' && (
              <ActivityGalleryModule
                user={userProfile}
                photos={activityGallery}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'information' && (
              <InformationModule
                user={userProfile}
                announcements={vAnnouncements}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'reports' && (
              <ReportsModule
                employees={vEmployees}
                salesRecords={vSales}
                schedules={vSchedules}
                leaves={vLeaves}
                checkups={vMcus}
                assessments={vAssessments}
                rawMaterials={vRawMaterials}
                canAccessSales={true}
                canAccessEvaluations={canAccessEvaluations}
              />
            )}

            {activeNav === 'users' && (
              <UserManagementModule
                currentUser={userProfile}
                users={users}
                auditLogs={auditLogs}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}

            {activeNav === 'settings' && (
              <SettingsModule
                user={userProfile}
                setting={setting}
                branding={branding}
                dashboardSlides={dashboardSlides}
                showDemoData={showDemoData}
                seeding={seeding}
                onBrandingChange={setBranding}
                onToggleDemoData={handleToggleDemo}
                onSeedDemo={handleSeedDemo}
                onPurgeDemo={handlePurgeDemo}
                onRefresh={() => refreshData()}
                notify={notify}
              />
            )}
          </main>
        </div>

        {/* Mobile Bottom Navigation (Compact <= 60px) */}
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-15 bg-[#0F172A]/95 backdrop-blur-xs border-t border-[#1F2D45] grid grid-cols-5"
          aria-label="Navigasi seluler"
        >
          {visibleNav.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#E5C158]' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </AppErrorBoundary>
  );
}
