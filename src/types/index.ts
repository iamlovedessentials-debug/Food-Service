export type UserRole = 'admin' | 'department_manager' | 'supervisor' | 'employee';

export type DepartmentSection =
  | 'Bread and Donut'
  | 'Cake'
  | 'Pastry'
  | 'Hot Food'
  | 'Food Service Management';

export type SalesSection = 'Bakery' | 'Hot Food';

export type ShiftCategory =
  | 'Morning Shift'
  | 'Middle Shift'
  | 'Afternoon Shift'
  | '1 RTE'
  | '2 RTE'
  | '1 BAKE'
  | 'MIDDLE BAKE'
  | '2 BAKE'
  | 'OP (OPENING)'
  | 'DUTY 1'
  | 'DUTY 2'
  | 'CL'
  | 'M CNS'
  | 'MCU'
  | 'Day Off'
  | 'Annual Leave';

export type ShiftTask =
  | 'OP (Opening)'
  | 'Duty 1'
  | 'Duty 2'
  | 'CL (Closing)'
  | 'M CNS';

export type LeaveType =
  | 'Cuti Tahunan'
  | 'Cuti Khusus'
  | 'Izin Pribadi'
  | 'Cuti Sakit';

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected';

export type McuStatus = 'Scheduled' | 'Completed' | 'Pending' | 'Rescheduled';

export type PerformanceCategory =
  | 'Excellent'
  | 'Very Good'
  | 'Good'
  | 'Fair'
  | 'Needs Improvement';

export type EmploymentStatus = 'Tetap' | 'Kontrak' | 'Harian' | 'Nonaktif';

export type NavSection =
  | 'dashboard'
  | 'employees'
  | 'sales'
  | 'organization'
  | 'schedule'
  | 'inventory'
  | 'stockOpname'
  | 'leave'
  | 'medical'
  | 'performance'
  | 'gallery'
  | 'information'
  | 'reports'
  | 'users'
  | 'settings';

export type GalleryCategory =
  | 'Kegiatan Tim'
  | 'Produksi'
  | 'Display Produk'
  | 'Pelatihan'
  | 'Lainnya';

export const GALLERY_CATEGORIES: GalleryCategory[] = [
  'Kegiatan Tim',
  'Produksi',
  'Display Produk',
  'Pelatihan',
  'Lainnya',
];

export type InfoCategory =
  | 'Pengumuman Penting'
  | 'Operasional'
  | 'Kebijakan & SOP'
  | 'Promo & Display'
  | 'Pelatihan'
  | 'Lainnya';

export const INFO_CATEGORIES: InfoCategory[] = [
  'Pengumuman Penting',
  'Operasional',
  'Kebijakan & SOP',
  'Promo & Display',
  'Pelatihan',
  'Lainnya',
];

export type InfoPriority = 'normal' | 'important' | 'urgent';

export const INFO_PRIORITY_LABELS: Record<InfoPriority, string> = {
  normal: 'Normal',
  important: 'Penting',
  urgent: 'Mendesak',
};

export type InfoMediaType = 'none' | 'image' | 'video';

export type RawMaterialCategory =
  | 'Bahan Bakery'
  | 'Bahan Cake & Pastry'
  | 'Bahan Hot Food'
  | 'Dairy & Chiller'
  | 'Kemasan'
  | 'Lainnya';

export const RAW_MATERIAL_CATEGORIES: RawMaterialCategory[] = [
  'Bahan Bakery',
  'Bahan Cake & Pastry',
  'Bahan Hot Food',
  'Dairy & Chiller',
  'Kemasan',
  'Lainnya',
];

export const RAW_MATERIAL_UNITS: string[] = [
  'kg',
  'gram',
  'liter',
  'ml',
  'pcs',
  'pack',
  'sak',
  'dus',
  'botol',
  'kaleng',
];

export const BOOTSTRAPPED_ADMIN_EMAIL = 'iamloved.essentials@gmail.com';

export const ALL_SECTIONS: DepartmentSection[] = [
  'Bread and Donut',
  'Cake',
  'Pastry',
  'Hot Food',
  'Food Service Management',
];

export const SALES_SECTIONS: SalesSection[] = ['Bakery', 'Hot Food'];
export const COMBINED_SALES_LABEL = 'Food Service';

export const SHIFT_OPTIONS: ShiftCategory[] = [
  'Morning Shift',
  'Middle Shift',
  'Afternoon Shift',
  '1 RTE',
  '2 RTE',
  '1 BAKE',
  'MIDDLE BAKE',
  '2 BAKE',
  'OP (OPENING)',
  'DUTY 1',
  'DUTY 2',
  'CL',
  'M CNS',
  'MCU',
  'Day Off',
  'Annual Leave',
];

export const SHIFT_LABELS_ID: Record<ShiftCategory, string> = {
  'Morning Shift': 'Shift Pagi (04:00 - 14:00)',
  'Middle Shift': 'Shift Middle (09:00 - 19:00)',
  'Afternoon Shift': 'Shift Siang (13:00 - 23:00)',
  '1 RTE': '1 RTE (04:00 - 14:00)',
  '2 RTE': '2 RTE (13:00 - 23:00)',
  '1 BAKE': '1 BAKE (04:00 - 14:00)',
  'MIDDLE BAKE': 'Middle Bake (09:00 - 19:00)',
  '2 BAKE': '2 BAKE (13:00 - 23:00)',
  'OP (OPENING)': 'OP (OPENING)',
  'DUTY 1': 'DUTY 1',
  'DUTY 2': 'DUTY 2',
  CL: 'CL (Closing)',
  'M CNS': 'M CNS',
  MCU: 'MCU',
  'Day Off': 'Off',
  'Annual Leave': 'Cuti',
};

export const SHIFT_SHORT_ID: Record<ShiftCategory, string> = {
  'Morning Shift': 'P',
  'Middle Shift': 'M',
  'Afternoon Shift': 'S',
  '1 RTE': '1 RTE',
  '2 RTE': '2 RTE',
  '1 BAKE': '1 BAKE',
  'MIDDLE BAKE': 'M BAKE',
  '2 BAKE': '2 BAKE',
  'OP (OPENING)': 'OP',
  'DUTY 1': 'DUTY 1',
  'DUTY 2': 'DUTY 2',
  CL: 'CL',
  'M CNS': 'M CNS',
  MCU: 'MCU',
  'Day Off': 'O',
  'Annual Leave': 'AL',
};

export const SHIFT_DISPLAY_ID: Record<ShiftCategory, string> = {
  'Morning Shift': 'Shift Pagi (P)',
  'Middle Shift': 'Shift Middle (M)',
  'Afternoon Shift': 'Shift Siang (S)',
  '1 RTE': '1 RTE',
  '2 RTE': '2 RTE',
  '1 BAKE': '1 BAKE',
  'MIDDLE BAKE': 'Middle Bake (M BAKE)',
  '2 BAKE': '2 BAKE',
  'OP (OPENING)': 'OP (OPENING)',
  'DUTY 1': 'DUTY 1',
  'DUTY 2': 'DUTY 2',
  CL: 'CL (Closing)',
  'M CNS': 'M CNS',
  MCU: 'MCU',
  'Day Off': 'Off (O)',
  'Annual Leave': 'Cuti (AL)',
};

export const SHIFT_STYLES: Record<ShiftCategory, string> = {
  'Morning Shift': 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
  'Middle Shift': 'bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/30',
  'Afternoon Shift': 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30',
  '1 RTE': 'bg-amber-500/15 text-amber-300 border border-amber-500/35',
  '2 RTE': 'bg-orange-500/15 text-orange-300 border border-orange-500/35',
  '1 BAKE': 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35',
  'MIDDLE BAKE': 'bg-violet-500/15 text-violet-300 border border-violet-500/35',
  '2 BAKE': 'bg-purple-500/15 text-purple-300 border border-purple-500/35',
  'OP (OPENING)': 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35',
  'DUTY 1': 'bg-teal-500/15 text-teal-300 border border-teal-500/35',
  'DUTY 2': 'bg-blue-500/15 text-blue-300 border border-blue-500/35',
  CL: 'bg-rose-500/15 text-rose-300 border border-rose-500/35',
  'M CNS': 'bg-yellow-500/15 text-yellow-200 border border-yellow-500/35',
  MCU: 'bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/35',
  'Day Off': 'bg-slate-700/40 text-slate-400 border border-slate-600/40',
  'Annual Leave': 'bg-lime-500/15 text-lime-300 border border-lime-500/30',
};

export const SHIFT_TASK_OPTIONS: ShiftTask[] = [
  'OP (Opening)',
  'Duty 1',
  'Duty 2',
  'CL (Closing)',
  'M CNS',
];

export const SHIFT_TASK_SHORT: Record<ShiftTask, string> = {
  'OP (Opening)': 'OP',
  'Duty 1': 'D1',
  'Duty 2': 'D2',
  'CL (Closing)': 'CL',
  'M CNS': 'M CNS',
};

export const SHIFT_TASK_STYLES: Record<ShiftTask, string> = {
  'OP (Opening)': 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35',
  'Duty 1': 'bg-sky-500/15 text-sky-300 border border-sky-500/35',
  'Duty 2': 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/35',
  'CL (Closing)': 'bg-rose-500/15 text-rose-300 border border-rose-500/35',
  'M CNS': 'bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/35',
};

export const ROLE_LABELS_ID: Record<UserRole, string> = {
  admin: 'Administrator',
  department_manager: 'Manajer Departemen',
  supervisor: 'Supervisor',
  employee: 'Karyawan',
};

export const LEAVE_STATUS_ID: Record<LeaveStatus, string> = {
  Pending: 'Menunggu',
  Approved: 'Disetujui',
  Rejected: 'Ditolak',
};

export const MCU_STATUS_ID: Record<McuStatus, string> = {
  Scheduled: 'Terjadwal',
  Completed: 'Selesai',
  Pending: 'Menunggu',
  Rescheduled: 'Dijadwalkan Ulang',
};

export const PERFORMANCE_CATEGORY_ID: Record<PerformanceCategory, string> = {
  Excellent: 'Sangat Istimewa',
  'Very Good': 'Sangat Baik',
  Good: 'Baik',
  Fair: 'Cukup',
  'Needs Improvement': 'Perlu Peningkatan',
};

export interface UserAccount {
  id: string;
  uid: string;
  userId?: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  role: UserRole;
  departmentSection: DepartmentSection;
  employeeId?: string;
  canAccessEvaluations: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicBranding {
  id: string;
  brandName: string;
  tagline?: string;
  logoUrl?: string;
  loginBgUrl?: string;
  updatedAt?: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description?: string;
  dailyBudgetDefault?: number;
  isActive: boolean;
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  photoUrl?: string;
  gender: 'Laki-laki' | 'Perempuan';
  dateOfBirth?: string;
  phone?: string;
  email?: string;
  address?: string;
  jobPosition: string;
  departmentSection: DepartmentSection;
  startDate: string;
  employmentStatus: EmploymentStatus;
  supervisorId?: string;
  supervisorName?: string;
  emergencyContact?: string;
  notes?: string;
  linkedUserId?: string;
  isActive: boolean;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface OrgPosition {
  id: string;
  title: string;
  employeeId?: string;
  employeeName: string;
  photoUrl?: string;
  departmentSection: DepartmentSection;
  parentPositionId?: string;
  level: number;
  sortOrder: number;
  isDemo: boolean;
}

export interface SalesRecord {
  id: string;
  date: string; // YYYY-MM-DD
  departmentSection: SalesSection;
  dailyBudget: number;
  salesThisYear: number;
  salesLastYear: number;
  salesLastMonth?: number;
  notes?: string;
  createdByUid: string;
  createdByName: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkSchedule {
  id: string;
  employeeId: string;
  employeeName: string;
  linkedUserId?: string;
  departmentSection: DepartmentSection;
  date: string; // YYYY-MM-DD
  shift: ShiftCategory;
  shiftTask?: ShiftTask | '';
  notes?: string;
  createdByUid: string;
  isDemo: boolean;
}

export interface RawMaterialItem {
  id: string;
  itemCode: string;
  name: string;
  category: RawMaterialCategory;
  departmentSection: DepartmentSection;
  unit: string;
  currentStock: number;
  minStock: number;
  maxStock: number;
  expiryDate?: string; // YYYY-MM-DD
  warningDaysBeforeExpiry: number;
  supplier?: string;
  storageLocation?: string;
  notes?: string;
  updatedByUid: string;
  updatedByName: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  requesterUid: string;
  departmentSection: DepartmentSection;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  durationDays: number;
  reason: string;
  status: LeaveStatus;
  reviewerUid?: string;
  reviewerName?: string;
  reviewNotes?: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MedicalCheckup {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  linkedUserId?: string;
  departmentSection: DepartmentSection;
  checkupDate: string;
  nextCheckupDate?: string;
  status: McuStatus;
  notes?: string;
  isDemo: boolean;
  updatedAt?: string;
}

export interface EvaluationScores {
  discipline: number;
  responsibility: number;
  teamwork: number;
  productivity: number;
  jobKnowledge: number;
  initiative: number;
  leadership: number;
}

export interface PerformanceAssessment {
  id: string;
  employeeId: string;
  employeeCode?: string;
  employeeName: string;
  departmentSection: DepartmentSection;
  periodMonth: string; // YYYY-MM or month name
  periodYear: number;
  scores: EvaluationScores;
  averageScore: number;
  category: PerformanceCategory;
  strengths: string;
  weaknesses: string;
  managerComments?: string;
  evaluatorUid: string;
  evaluatorName: string;
  lastModifiedByUid?: string;
  lastModifiedByName?: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SystemNotification {
  id: string;
  title: string;
  message: string;
  category: 'leave' | 'mcu' | 'schedule' | 'employee' | 'evaluation' | 'sales' | 'system';
  targetUid?: string;
  targetRole?: UserRole | 'all';
  isRead: boolean;
  createdAt?: string;
}

export interface AuditLog {
  id: string;
  action: string;
  module: string;
  entityId?: string;
  summary: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  createdAt?: string;
}

export interface DashboardSlide {
  id: string;
  title: string;
  caption?: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  updatedAt?: string;
}

export interface EmployeeHighlight {
  id: string;
  employeeId: string;
  employeeCode: string;
  fullName: string;
  photoUrl?: string;
  jobPosition: string;
  departmentSection: DepartmentSection;
  employmentStatus: EmploymentStatus;
  birthMonth?: number;
  birthDay?: number;
  startDate: string;
  isActive: boolean;
  isDemo: boolean;
}

export interface ActivityPhoto {
  id: string;
  title: string;
  caption?: string;
  category: GalleryCategory;
  activityDate: string;
  imageUrl: string;
  uploaderUid: string;
  uploaderName: string;
  uploaderRole: string;
  uploaderPhotoUrl?: string;
  likedByUids: string[];
  createdAt?: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  category: InfoCategory;
  priority: InfoPriority;
  targetSection: 'ALL' | DepartmentSection;
  isPinned: boolean;
  mediaType: InfoMediaType;
  mediaUrl?: string;
  mediaName?: string;
  eventDate?: string;
  authorUid: string;
  authorName: string;
  authorRole: string;
  authorPhotoUrl?: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SystemSetting {
  id: string;
  departmentName: string;
  storeName: string;
  currency?: string;
  showDemoData?: boolean;
  demoSeeded?: boolean;
  heroImageUrl?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  updatedAt?: string;
}

export const GENERATED_ASSETS = {
  heroBg: '/src/assets/images/login_food_service_hero_1798440043636.jpg',
  loginBg: '/src/assets/images/login_luxury_bg_1798461688765.jpg',
  brandLogo: '/src/assets/images/food_service_logo_1798461687098.jpg',
  avatarManager: '/src/assets/images/avatar_manager_budi_1798440042792.jpg',
  avatarBakery: '/src/assets/images/avatar_supervisor_siti_1798440042628.jpg',
  avatarMeat: '/src/assets/images/avatar_supervisor_andi_1798440043708.jpg',
  avatarProduce: '/src/assets/images/avatar_supervisor_dewi_1798440042890.jpg',
  slideBakery: '/src/assets/images/bakery_display_slide_1798460002152.jpg',
  slideHotFood: '/src/assets/images/hotfood_kitchen_slide_1798460000672.jpg',
  slideTeam: '/src/assets/images/foodservice_team_slide_1798460002910.jpg',
};

export const DEFAULT_PUBLIC_BRANDING: PublicBranding = {
  id: 'login',
  brandName: 'Food Service Management System',
  tagline: 'Pemantauan penjualan, kesiapan tim, dan mutu layanan dalam satu platform terpadu.',
  logoUrl: GENERATED_ASSETS.brandLogo,
  loginBgUrl: GENERATED_ASSETS.loginBg,
};

export const DEFAULT_DASHBOARD_SLIDES: DashboardSlide[] = [
  {
    id: 'default_slide_1',
    title: 'Display Artisan Bakery & Pastry',
    caption: 'Kualitas roti, donat, cake, dan pastry segar setiap pagi untuk pelanggan.',
    imageUrl: GENERATED_ASSETS.slideBakery,
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'default_slide_2',
    title: 'Counter Hot Food Siap Saji',
    caption: 'Standar kebersihan, suhu saji optimal, dan presentasi menu harian terbaik.',
    imageUrl: GENERATED_ASSETS.slideHotFood,
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'default_slide_3',
    title: 'Kolaborasi Tim Food Service',
    caption: 'Kerja sama solid di setiap shift menjaga kepuasan pelanggan dan target operasional.',
    imageUrl: GENERATED_ASSETS.slideTeam,
    sortOrder: 3,
    isActive: true,
  },
];

// ================= STOCK OPNAME MODULE =================
export type StockOpnameCategory = 'Bakery' | 'Hot Food' | 'Pack';

export const STOCK_OPNAME_CATEGORIES: StockOpnameCategory[] = [
  'Bakery',
  'Hot Food',
  'Pack',
];

export const STOCK_OPNAME_CATEGORY_LABELS: Record<StockOpnameCategory, string> = {
  Bakery: 'Bakery',
  'Hot Food': 'Hot Food',
  Pack: 'Pack',
};

export const STOCK_OPNAME_LOCATIONS: string[] = [
  'Display Bakery',
  'Display Cake & Pastry',
  'Display Hot Food',
  'Chiller',
  'Freezer',
  'Gudang Kering',
  'Gudang Kemasan',
  'Area Produksi',
  'Backroom',
];

export interface StockOpnameItem {
  id: string;
  category: StockOpnameCategory;
  opnameDate: string; // YYYY-MM-DD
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
  expDate?: string; // YYYY-MM-DD
  endingStock: number;
  cogs: number;
  cost: number;
  totalCost: number;
  entryCount?: number;
  sourceFile?: string;
  updatedByUid: string;
  updatedByName: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StockOpnameCountEntry {
  id: string;
  itemId: string;
  category: StockOpnameCategory;
  opnameDate: string; // YYYY-MM-DD
  sku: string;
  description: string;
  qty: number;
  location: string;
  expDate?: string; // YYYY-MM-DD
  createdByUid: string;
  createdByName: string;
  isDemo: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StockOpnameFinancial {
  id: string;
  category: StockOpnameCategory;
  periodMonth: string; // YYYY-MM
  // A. Beginning Stock Calculation
  inventory: number;
  po: number;
  rtv: number;
  transferIn: number;
  interdept: number;
  transferOut: number;
  beginningStock: number; // Inventory + PO + Transfer In + Interdept - RTV - Transfer Out
  // B & C. Linked from Inventory Database
  endingStockQty: number;
  endingStockValue: number;
  cogs: number;
  // D. Net Sales Calculation
  netSalesAfterDiscount: number;
  netSalesAfterTax: number; // Net Sales After Discount / 1.1
  // E. Gross Margin & Margin Percentage
  marginValue: number; // Net Sales After Tax - COGS
  marginPct: number; // (Margin Value / Net Sales After Tax) * 100
  notes?: string;
  updatedByUid: string;
  updatedByName: string;
  isDemo: boolean;
  updatedAt?: string;
}

