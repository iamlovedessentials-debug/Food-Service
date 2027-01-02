import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ALL_SECTIONS,
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_PUBLIC_BRANDING,
  GENERATED_ASSETS,
  type ActivityPhoto,
  type Announcement,
  type AuditLog,
  type DashboardSlide,
  type Department,
  type DepartmentSection,
  type Employee,
  type EmployeeHighlight,
  type EmploymentStatus,
  type LeaveRequest,
  type MedicalCheckup,
  type OrgPosition,
  type PerformanceAssessment,
  type PublicBranding,
  type RawMaterialItem,
  type SalesRecord,
  type SalesSection,
  type StockOpnameCategory,
  type StockOpnameCountEntry,
  type StockOpnameFinancial,
  type StockOpnameItem,
  type SystemNotification,
  type SystemSetting,
  type UserAccount,
  type WorkSchedule,
} from '../types';
import {
  calcEvaluationAverage,
  extractUserIdFromAuthEmail,
  getPerformanceCategory,
  todayISO,
} from '../utils/format';
import {
  calcFinancialMetrics,
  calcStockOpnameMetrics,
  type ParsedOpnameRow,
} from '../utils/stockOpnameExcel';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const inFlightProfiles = new Map<string, Promise<UserAccount>>();

async function bestEffortSyncUserIdLookup(
  userId: string | undefined,
  uid: string,
  email: string,
): Promise<void> {
  if (!userId || !/^[a-z0-9._-]{3,32}$/.test(userId)) return;
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.endsWith('@foodservice.app')) {
    return;
  }
  try {
    const lookupRef = doc(db, 'userIdLookup', userId);
    const existing = await getDoc(lookupRef);
    if (!existing.exists()) {
      await setDoc(lookupRef, { uid, email: cleanEmail });
    }
  } catch {
    // Non-blocking: login via email always works even if lookup sync is skipped
  }
}

export function ensureUserProfile(
  uid: string,
  email: string,
  displayName: string,
  photoUrl?: string,
  explicitUserId?: string,
): Promise<UserAccount> {
  const existingPromise = inFlightProfiles.get(uid);
  if (existingPromise) return existingPromise;

  const work = (async (): Promise<UserAccount> => {
    const ref = doc(db, 'users', uid);
    try {
      const safeEmail = (email || '').trim().toLowerCase().slice(0, 200);
      const rawDerived = (explicitUserId || extractUserIdFromAuthEmail(safeEmail))
        .trim()
        .toLowerCase();
      const validUserId = /^[a-z0-9._-]{3,32}$/.test(rawDerived) ? rawDerived : undefined;

      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data() as Omit<UserAccount, 'id'>;
        const effectiveUserId = data.userId || validUserId;
        if (effectiveUserId) {
          void bestEffortSyncUserIdLookup(effectiveUserId, uid, data.email || safeEmail);
        }
        // Ensure bootstrapped admin email always keeps admin capabilities visually
        if (
          safeEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
          data.role !== 'admin'
        ) {
          const updated: Record<string, unknown> = stripUndefined({
            ...data,
            role: 'admin',
            departmentSection: 'Food Service Management',
            canAccessEvaluations: true,
            isActive: true,
            updatedAt: new Date().toISOString(),
          });
          await updateDoc(ref, updated);
          return { id: uid, ...(updated as Omit<UserAccount, 'id'>) };
        }
        return {
          id: snap.id,
          ...data,
          ...(validUserId && !data.userId ? { userId: validUserId } : {}),
        };
      }

      const isRootAdmin = safeEmail === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
      const now = new Date().toISOString();
      const fallbackName = safeEmail.split('@')[0] || 'Pengguna Baru';
      const safeDisplayName = (displayName || validUserId || fallbackName).trim().slice(0, 120) || 'Pengguna Baru';
      const safePhotoUrl = photoUrl && photoUrl.trim().length <= 500 ? photoUrl.trim() : '';

      const payload = stripUndefined({
        uid,
        ...(validUserId ? { userId: validUserId } : {}),
        email: safeEmail,
        displayName: safeDisplayName,
        photoUrl: safePhotoUrl,
        role: isRootAdmin ? 'admin' : 'employee',
        departmentSection: isRootAdmin ? 'Food Service Management' : 'Bread and Donut',
        canAccessEvaluations: isRootAdmin,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      try {
        await setDoc(ref, payload);
      } catch (writeErr) {
        // Recover if a concurrent call created the user doc just before us
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          return { id: retrySnap.id, ...(retrySnap.data() as Omit<UserAccount, 'id'>) };
        }
        throw writeErr;
      }

      if (validUserId) {
        void bestEffortSyncUserIdLookup(validUserId, uid, safeEmail);
      }
      return { id: uid, ...(payload as Omit<UserAccount, 'id'>) };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    } finally {
      inFlightProfiles.delete(uid);
    }
  })();

  inFlightProfiles.set(uid, work);
  return work;
}

export async function loadPublicBranding(): Promise<PublicBranding> {
  try {
    const snap = await getDoc(doc(db, 'publicBranding', 'login'));
    if (snap.exists()) {
      const data = snap.data() as Partial<PublicBranding>;
      return {
        id: 'login',
        brandName: data.brandName || DEFAULT_PUBLIC_BRANDING.brandName,
        tagline: data.tagline !== undefined ? data.tagline : DEFAULT_PUBLIC_BRANDING.tagline,
        logoUrl: data.logoUrl || DEFAULT_PUBLIC_BRANDING.logoUrl,
        loginBgUrl: data.loginBgUrl || DEFAULT_PUBLIC_BRANDING.loginBgUrl,
        updatedAt: data.updatedAt,
      };
    }
    return { ...DEFAULT_PUBLIC_BRANDING };
  } catch {
    return { ...DEFAULT_PUBLIC_BRANDING };
  }
}

export async function savePublicBranding(
  data: Omit<PublicBranding, 'id'>,
): Promise<void> {
  try {
    await setDoc(
      doc(db, 'publicBranding', 'login'),
      stripUndefined({
        brandName: data.brandName.trim() || DEFAULT_PUBLIC_BRANDING.brandName,
        tagline: (data.tagline || '').trim(),
        logoUrl: data.logoUrl || '',
        loginBgUrl: data.loginBgUrl || '',
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'publicBranding/login');
  }
}

export async function logAudit(entry: Omit<AuditLog, 'id' | 'createdAt'>) {
  try {
    const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(
      doc(db, 'auditLogs', id),
      stripUndefined({
        ...entry,
        createdAt: new Date().toISOString(),
      }),
    );
  } catch (error) {
    console.warn('Audit log skipped:', error);
  }
}

export async function pushNotification(entry: Omit<SystemNotification, 'id' | 'createdAt' | 'isRead'>) {
  try {
    const id = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await setDoc(
      doc(db, 'notifications', id),
      stripUndefined({
        ...entry,
        isRead: false,
        createdAt: new Date().toISOString(),
      }),
    );
  } catch (error) {
    console.warn('Notification skipped:', error);
  }
}

// --- Employee & Highlight Normalization (handles partial/legacy Console docs safely) ---
const VALID_EMPLOYMENT_STATUSES: EmploymentStatus[] = ['Tetap', 'Kontrak', 'Harian', 'Nonaktif'];
const VALID_IMG_RE = /^(\/src\/assets\/|https?:\/\/|data:image\/(jpeg|jpg|png|webp);base64,).*/;
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function toSafeString(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

function toSafeSection(val: unknown): DepartmentSection {
  return typeof val === 'string' && (ALL_SECTIONS as readonly string[]).includes(val)
    ? (val as DepartmentSection)
    : 'Bread and Donut';
}

function toSafeEmploymentStatus(val: unknown): EmploymentStatus {
  return typeof val === 'string' && (VALID_EMPLOYMENT_STATUSES as readonly string[]).includes(val)
    ? (val as EmploymentStatus)
    : 'Tetap';
}

function toSafePhotoUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 120000) return '';
  return VALID_IMG_RE.test(trimmed) ? trimmed : '';
}

export function normalizeEmployeeDoc(id: string, raw: Record<string, unknown>): Employee {
  const employmentStatus = toSafeEmploymentStatus(raw.employmentStatus);
  const fullName =
    toSafeString(raw.fullName) ||
    toSafeString(raw.name) ||
    toSafeString(raw.displayName) ||
    'Tanpa Nama';
  const employeeCode =
    toSafeString(raw.employeeCode) ||
    toSafeString(raw.nik) ||
    toSafeString(raw.code) ||
    id.slice(0, 40);
  const jobPosition =
    toSafeString(raw.jobPosition) ||
    toSafeString(raw.position) ||
    toSafeString(raw.jabatan) ||
    'Staff';
  const rawStart = toSafeString(raw.startDate);
  const startDate = rawStart.length >= 4 && rawStart.length <= 20 ? rawStart : todayISO();
  const gender: 'Laki-laki' | 'Perempuan' = raw.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki';
  const isActive =
    typeof raw.isActive === 'boolean' ? raw.isActive : employmentStatus !== 'Nonaktif';

  return {
    id,
    employeeCode: employeeCode.slice(0, 40),
    fullName: fullName.slice(0, 120),
    photoUrl: toSafePhotoUrl(raw.photoUrl),
    gender,
    dateOfBirth: toSafeString(raw.dateOfBirth).slice(0, 20),
    phone: toSafeString(raw.phone).slice(0, 40),
    email: toSafeString(raw.email).slice(0, 200),
    address: toSafeString(raw.address).slice(0, 400),
    jobPosition: jobPosition.slice(0, 100),
    departmentSection: toSafeSection(raw.departmentSection),
    startDate,
    employmentStatus,
    supervisorId: toSafeString(raw.supervisorId).slice(0, 128),
    supervisorName: toSafeString(raw.supervisorName).slice(0, 120),
    emergencyContact: toSafeString(raw.emergencyContact).slice(0, 180),
    notes: toSafeString(raw.notes).slice(0, 1000),
    linkedUserId: toSafeString(raw.linkedUserId).slice(0, 128),
    isActive,
    isDemo: raw.isDemo === true,
    ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
}

export function normalizeEmployeeHighlightDoc(
  id: string,
  raw: Record<string, unknown>,
): EmployeeHighlight {
  const employmentStatus = toSafeEmploymentStatus(raw.employmentStatus);
  const rawStart = toSafeString(raw.startDate);
  const startDate = rawStart.length >= 4 && rawStart.length <= 20 ? rawStart : todayISO();
  const birthMonth =
    typeof raw.birthMonth === 'number' && raw.birthMonth >= 1 && raw.birthMonth <= 12
      ? raw.birthMonth
      : undefined;
  const birthDay =
    typeof raw.birthDay === 'number' && raw.birthDay >= 1 && raw.birthDay <= 31
      ? raw.birthDay
      : undefined;

  return {
    id,
    employeeId: toSafeString(raw.employeeId) || id,
    employeeCode: (toSafeString(raw.employeeCode) || id).slice(0, 40),
    fullName: (toSafeString(raw.fullName) || 'Tanpa Nama').slice(0, 120),
    photoUrl: toSafePhotoUrl(raw.photoUrl),
    jobPosition: (toSafeString(raw.jobPosition) || 'Staff').slice(0, 100),
    departmentSection: toSafeSection(raw.departmentSection),
    employmentStatus,
    ...(birthMonth !== undefined ? { birthMonth } : {}),
    ...(birthDay !== undefined ? { birthDay } : {}),
    startDate,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : employmentStatus !== 'Nonaktif',
    isDemo: raw.isDemo === true,
  };
}

// --- Loaders (RBAC-compliant queries!) ---
export async function loadAppData(user: UserAccount) {
  const isMgrOrAdmin = user.role === 'admin' || user.role === 'department_manager';
  const isSup = user.role === 'supervisor';
  const canEval = isMgrOrAdmin || (isSup && user.canAccessEvaluations);

  const safeList = async <T,>(
    path: string,
    fn: () => Promise<T[]>,
  ): Promise<T[]> => {
    try {
      return await fn();
    } catch (error) {
      console.warn(`Read skipped on ${path}:`, error);
      return [];
    }
  };

  const mapDocs = <T,>(snap: { docs: Array<{ id: string; data: () => unknown }> }): T[] =>
    snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);

  const [
    departments,
    employees,
    orgPositions,
    salesRecords,
    workSchedules,
    leaveRequests,
    medicalCheckups,
    performanceAssessments,
    notifications,
    auditLogs,
    users,
    settings,
    dashboardSlides,
    employeeHighlights,
    activityGallery,
    rawMaterialStock,
    announcements,
    stockOpnameItems,
    stockOpnameCounts,
    stockOpnameFinancials,
  ] = await Promise.all([
    safeList<Department>('departments', async () =>
      mapDocs<Department>(await getDocs(query(collection(db, 'departments'), limit(20)))),
    ),
    safeList<Employee>('employees', async () => {
      const snap = await getDocs(query(collection(db, 'employees'), limit(1000)));
      return snap.docs.map((d) =>
        normalizeEmployeeDoc(d.id, (d.data() || {}) as Record<string, unknown>),
      );
    }),
    safeList<OrgPosition>('orgPositions', async () =>
      mapDocs<OrgPosition>(await getDocs(query(collection(db, 'orgPositions'), limit(100)))),
    ),
    safeList<SalesRecord>('salesRecords', async () => {
      const snap = await getDocs(query(collection(db, 'salesRecords'), limit(1500)));
      return snap.docs.map((d) => {
        const raw = (d.data() || {}) as Record<string, unknown>;
        return {
          id: d.id,
          date: toSafeString(raw.date),
          departmentSection: (raw.departmentSection === 'Hot Food' ? 'Hot Food' : 'Bakery') as SalesSection,
          dailyBudget: typeof raw.dailyBudget === 'number' && Number.isFinite(raw.dailyBudget) ? raw.dailyBudget : 0,
          salesThisYear: typeof raw.salesThisYear === 'number' && Number.isFinite(raw.salesThisYear) ? raw.salesThisYear : 0,
          salesLastYear: typeof raw.salesLastYear === 'number' && Number.isFinite(raw.salesLastYear) ? raw.salesLastYear : 0,
          salesLastMonth: typeof raw.salesLastMonth === 'number' && Number.isFinite(raw.salesLastMonth) ? raw.salesLastMonth : undefined,
          notes: toSafeString(raw.notes),
          createdByUid: toSafeString(raw.createdByUid),
          createdByName: toSafeString(raw.createdByName, 'Pengguna'),
          isDemo: raw.isDemo === true,
          ...(typeof raw.createdAt === 'string' ? { createdAt: raw.createdAt } : {}),
          ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
        };
      });
    }),
    safeList<WorkSchedule>('workSchedules', async () => {
      const snap = await getDocs(query(collection(db, 'workSchedules'), limit(2000)));
      return snap.docs.map((d) => {
        const raw = (d.data() || {}) as Record<string, unknown>;
        return {
          id: d.id,
          employeeId: toSafeString(raw.employeeId),
          employeeName: toSafeString(raw.employeeName, 'Tanpa Nama'),
          linkedUserId: toSafeString(raw.linkedUserId),
          departmentSection: toSafeSection(raw.departmentSection),
          date: toSafeString(raw.date),
          shift: (toSafeString(raw.shift) || 'Morning Shift') as WorkSchedule['shift'],
          shiftTask: (toSafeString(raw.shiftTask) || '') as WorkSchedule['shiftTask'],
          notes: toSafeString(raw.notes),
          createdByUid: toSafeString(raw.createdByUid),
          isDemo: raw.isDemo === true,
        };
      });
    }),
    safeList<LeaveRequest>('leaveRequests', async () =>
      mapDocs<LeaveRequest>(await getDocs(query(collection(db, 'leaveRequests'), limit(200)))),
    ),
    safeList<MedicalCheckup>('medicalCheckups', async () =>
      mapDocs<MedicalCheckup>(await getDocs(query(collection(db, 'medicalCheckups'), limit(200)))),
    ),
    safeList<PerformanceAssessment>('performanceAssessments', async () => {
      if (!canEval) return [];
      return mapDocs<PerformanceAssessment>(
        await getDocs(query(collection(db, 'performanceAssessments'), limit(300))),
      );
    }),
    safeList<SystemNotification>('notifications', async () => {
      if (isMgrOrAdmin) {
        return mapDocs<SystemNotification>(
          await getDocs(query(collection(db, 'notifications'), limit(60))),
        );
      }
      const [ownSnap, roleSnap, allSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'notifications'), where('targetUid', '==', user.uid), limit(30)),
        ),
        getDocs(
          query(collection(db, 'notifications'), where('targetRole', '==', user.role), limit(30)),
        ),
        getDocs(query(collection(db, 'notifications'), where('targetRole', '==', 'all'), limit(20))),
      ]);
      const merged = new Map<string, SystemNotification>();
      [...ownSnap.docs, ...roleSnap.docs, ...allSnap.docs].forEach((d) => {
        merged.set(d.id, { id: d.id, ...(d.data() as Omit<SystemNotification, 'id'>) });
      });
      return Array.from(merged.values());
    }),
    safeList<AuditLog>('auditLogs', async () =>
      mapDocs<AuditLog>(await getDocs(query(collection(db, 'auditLogs'), limit(100)))),
    ),
    safeList<UserAccount>('users', async () =>
      mapDocs<UserAccount>(await getDocs(query(collection(db, 'users'), limit(100)))),
    ),
    safeList<SystemSetting>('settings', async () =>
      mapDocs<SystemSetting>(await getDocs(query(collection(db, 'settings'), limit(5)))),
    ),
    safeList<DashboardSlide>('dashboardSlides', async () =>
      mapDocs<DashboardSlide>(await getDocs(query(collection(db, 'dashboardSlides'), limit(30)))),
    ),
    safeList<EmployeeHighlight>('employeeHighlights', async () => {
      const snap = await getDocs(query(collection(db, 'employeeHighlights'), limit(1000)));
      return snap.docs.map((d) =>
        normalizeEmployeeHighlightDoc(d.id, (d.data() || {}) as Record<string, unknown>),
      );
    }),
    safeList<ActivityPhoto>('activityGallery', async () =>
      mapDocs<ActivityPhoto>(await getDocs(query(collection(db, 'activityGallery'), limit(120)))),
    ),
    safeList<RawMaterialItem>('rawMaterialStock', async () =>
      mapDocs<RawMaterialItem>(await getDocs(query(collection(db, 'rawMaterialStock'), limit(400)))),
    ),
    safeList<Announcement>('announcements', async () =>
      mapDocs<Announcement>(await getDocs(query(collection(db, 'announcements'), limit(80)))),
    ),
    safeList<StockOpnameItem>('stockOpnameItems', async () =>
      mapDocs<StockOpnameItem>(await getDocs(query(collection(db, 'stockOpnameItems'), limit(600)))),
    ),
    safeList<StockOpnameCountEntry>('stockOpnameCounts', async () =>
      mapDocs<StockOpnameCountEntry>(await getDocs(query(collection(db, 'stockOpnameCounts'), limit(600)))),
    ),
    safeList<StockOpnameFinancial>('stockOpnameFinancials', async () =>
      mapDocs<StockOpnameFinancial>(await getDocs(query(collection(db, 'stockOpnameFinancials'), limit(60)))),
    ),
  ]);

  const safeStr = (v: unknown) => (typeof v === 'string' ? v : '');
  const sortByDateDesc = <T extends { createdAt?: string }>(arr: T[]) =>
    [...arr].sort((a, b) => safeStr(b.createdAt).localeCompare(safeStr(a.createdAt)));

  const priorityRank: Record<string, number> = { urgent: 0, important: 1, normal: 2 };
  const sortedAnnouncements = [...announcements].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    const pDiff = (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2);
    if (pDiff !== 0) return pDiff;
    return safeStr(b.createdAt).localeCompare(safeStr(a.createdAt));
  });

  return {
    departments,
    employees: [...employees].sort((a, b) => safeStr(a.fullName).localeCompare(safeStr(b.fullName))),
    orgPositions: [...orgPositions].sort(
      (a, b) => (a.level ?? 0) - (b.level ?? 0) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    ),
    salesRecords: [...salesRecords].sort((a, b) => safeStr(b.date).localeCompare(safeStr(a.date))),
    workSchedules: [...workSchedules].sort((a, b) => safeStr(a.date).localeCompare(safeStr(b.date))),
    leaveRequests: sortByDateDesc(leaveRequests),
    medicalCheckups: [...medicalCheckups].sort((a, b) =>
      safeStr(a.checkupDate).localeCompare(safeStr(b.checkupDate)),
    ),
    performanceAssessments: [...performanceAssessments].sort((a, b) =>
      safeStr(b.periodMonth).localeCompare(safeStr(a.periodMonth)),
    ),
    notifications: sortByDateDesc(notifications),
    auditLogs: sortByDateDesc(auditLogs),
    users,
    dashboardSlides: [...dashboardSlides].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    employeeHighlights: [...employeeHighlights].sort((a, b) =>
      safeStr(a.fullName).localeCompare(safeStr(b.fullName)),
    ),
    activityGallery: sortByDateDesc(activityGallery),
    rawMaterialStock: [...rawMaterialStock].sort((a, b) =>
      safeStr(a.name).localeCompare(safeStr(b.name)),
    ),
    announcements: sortedAnnouncements,
    stockOpnameItems: [...stockOpnameItems].sort(
      (a, b) =>
        safeStr(b.opnameDate).localeCompare(safeStr(a.opnameDate)) ||
        safeStr(a.category).localeCompare(safeStr(b.category)) ||
        (a.rowNo ?? 0) - (b.rowNo ?? 0) ||
        safeStr(a.sku).localeCompare(safeStr(b.sku)),
    ),
    stockOpnameCounts: sortByDateDesc(stockOpnameCounts),
    stockOpnameFinancials: [...stockOpnameFinancials].sort(
      (a, b) =>
        safeStr(b.periodMonth).localeCompare(safeStr(a.periodMonth)) ||
        safeStr(a.category).localeCompare(safeStr(b.category)),
    ),
    setting: settings[0] || {
      id: 'global',
      departmentName: 'Food Service Department',
      storeName: 'Grand Fresh Supermarket',
      currency: 'IDR',
      showDemoData: true,
      demoSeeded: false,
    },
  };
}

// --- Direct Firestore Employee Pull & Highlight Recovery ---
export async function fetchEmployeesFromFirestore(): Promise<{
  employees: Employee[];
  employeeHighlights: EmployeeHighlight[];
  totalEmployees: number;
  productionCount: number;
  demoCount: number;
  highlightsCount: number;
}> {
  try {
    const [empSnap, hlSnap] = await Promise.all([
      getDocs(query(collection(db, 'employees'), limit(1000))),
      getDocs(query(collection(db, 'employeeHighlights'), limit(1000))),
    ]);
    const employees = empSnap.docs
      .map((d) => normalizeEmployeeDoc(d.id, (d.data() || {}) as Record<string, unknown>))
      .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));
    const employeeHighlights = hlSnap.docs
      .map((d) => normalizeEmployeeHighlightDoc(d.id, (d.data() || {}) as Record<string, unknown>))
      .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));
    const demoCount = employees.filter((e) => e.isDemo).length;
    return {
      employees,
      employeeHighlights,
      totalEmployees: employees.length,
      productionCount: employees.length - demoCount,
      demoCount,
      highlightsCount: employeeHighlights.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'employees');
  }
}

export async function restoreMissingEmployeesFromHighlights(
  highlights: EmployeeHighlight[],
  existingEmployees: Employee[],
  actor: UserAccount,
): Promise<number> {
  if (actor.role !== 'admin' && actor.role !== 'department_manager') {
    throw new Error('Hanya Admin atau Manajer Departemen yang dapat memulihkan data karyawan.');
  }

  const existingIds = new Set(existingEmployees.map((e) => e.id));
  const existingCodes = new Set(
    existingEmployees.map((e) => (e.employeeCode || '').trim().toLowerCase()).filter(Boolean),
  );

  const seenTargetIds = new Set<string>();
  const toRestore: Array<{ id: string; data: Omit<Employee, 'id'> }> = [];
  const now = new Date().toISOString();

  highlights.forEach((h, idx) => {
    const codeKey = (h.employeeCode || '').trim().toLowerCase();
    if (existingIds.has(h.employeeId) || (codeKey && existingCodes.has(codeKey))) return;

    const candidateId = VALID_DOC_ID_RE.test(h.employeeId)
      ? h.employeeId
      : VALID_DOC_ID_RE.test(h.id)
        ? h.id
        : `emp_rec_${Date.now()}_${idx}`;
    if (existingIds.has(candidateId) || seenTargetIds.has(candidateId)) return;
    seenTargetIds.add(candidateId);

    const employmentStatus = toSafeEmploymentStatus(h.employmentStatus);
    const rawStart = toSafeString(h.startDate);
    const payload: Omit<Employee, 'id'> = {
      employeeCode: (toSafeString(h.employeeCode) || candidateId).slice(0, 40),
      fullName: (toSafeString(h.fullName) || 'Tanpa Nama').slice(0, 120),
      photoUrl: toSafePhotoUrl(h.photoUrl),
      gender: 'Laki-laki',
      dateOfBirth: '',
      phone: '',
      email: '',
      address: '',
      jobPosition: (toSafeString(h.jobPosition) || 'Staff').slice(0, 100),
      departmentSection: toSafeSection(h.departmentSection),
      startDate: rawStart.length >= 4 && rawStart.length <= 20 ? rawStart : todayISO(),
      employmentStatus,
      supervisorName: '',
      emergencyContact: '',
      notes: 'Dipulihkan dari data sorotan karyawan Firestore. Lengkapi data pribadi jika diperlukan.',
      linkedUserId: '',
      isActive: typeof h.isActive === 'boolean' ? h.isActive : employmentStatus !== 'Nonaktif',
      isDemo: h.isDemo === true,
      createdAt: now,
      updatedAt: now,
    };
    toRestore.push({ id: candidateId, data: payload });
  });

  if (toRestore.length === 0) return 0;

  try {
    const chunkSize = 400;
    for (let i = 0; i < toRestore.length; i += chunkSize) {
      const batch = writeBatch(db);
      toRestore.slice(i, i + chunkSize).forEach(({ id, data }) => {
        batch.set(doc(db, 'employees', id), stripUndefined(data as Record<string, unknown>));
      });
      await batch.commit();
    }
    await logAudit({
      action: 'RESTORE_EMPLOYEES_FROM_HIGHLIGHTS',
      module: 'Manajemen Karyawan',
      entityId: 'batch_restore',
      summary: `Memulihkan ${toRestore.length} data karyawan dari koleksi employeeHighlights Firestore.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
    return toRestore.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'employees');
  }
}

// --- Employee Highlight Sync (Non-PII birthdays & expiring contracts visible to all users) ---
export function toEmployeeHighlight(
  id: string,
  emp: Omit<Employee, 'id'>,
): Omit<EmployeeHighlight, 'id'> {
  let birthMonth: number | undefined;
  let birthDay: number | undefined;
  if (emp.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(emp.dateOfBirth)) {
    const parts = emp.dateOfBirth.split('-');
    birthMonth = Number(parts[1]);
    birthDay = Number(parts[2]);
  }
  return {
    employeeId: id,
    employeeCode: emp.employeeCode,
    fullName: emp.fullName,
    photoUrl: emp.photoUrl || '',
    jobPosition: emp.jobPosition,
    departmentSection: emp.departmentSection,
    employmentStatus: emp.employmentStatus,
    ...(birthMonth && birthDay ? { birthMonth, birthDay } : {}),
    startDate: emp.startDate,
    isActive: emp.isActive,
    isDemo: emp.isDemo,
  };
}

export async function syncEmployeeHighlight(id: string, emp: Omit<Employee, 'id'>) {
  try {
    await setDoc(doc(db, 'employeeHighlights', id), stripUndefined(toEmployeeHighlight(id, emp)));
  } catch (error) {
    console.warn('Highlight sync skipped:', error);
  }
}

export async function removeEmployeeHighlight(id: string) {
  try {
    await deleteDoc(doc(db, 'employeeHighlights', id));
  } catch (error) {
    console.warn('Highlight delete skipped:', error);
  }
}

export async function syncAllEmployeeHighlights(employees: Employee[]) {
  const batch = writeBatch(db);
  employees.forEach((emp) => {
    const { id, ...rest } = emp;
    batch.set(
      doc(db, 'employeeHighlights', id),
      stripUndefined(toEmployeeHighlight(id, rest)),
    );
  });
  await batch.commit();
}

// --- Generic CRUD Helpers ---
export async function saveDocument<T extends Record<string, unknown>>(
  col: string,
  id: string,
  data: T,
  isCreate: boolean,
) {
  try {
    const clean = stripUndefined(data);
    if (col !== 'departments' && 'id' in clean) {
      delete clean.id;
    }
    if (isCreate) {
      await setDoc(doc(db, col, id), clean);
    } else {
      await updateDoc(doc(db, col, id), clean);
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `${col}/${id}`);
  }
}

export async function removeDocument(col: string, id: string) {
  try {
    await deleteDoc(doc(db, col, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${col}/${id}`);
  }
}

export async function batchUpsertSchedules(
  records: Array<{ id: string; data: Omit<WorkSchedule, 'id'> }>,
): Promise<number> {
  if (records.length === 0) return 0;
  try {
    const chunkSize = 400;
    let written = 0;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach(({ id, data }) => {
        batch.set(doc(db, 'workSchedules', id), stripUndefined(data as Record<string, unknown>));
        written++;
      });
      await batch.commit();
    }
    return written;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_workSchedules');
  }
}

export async function batchUpsertSalesRecords(
  records: Array<{ id: string; data: Omit<SalesRecord, 'id'> }>,
): Promise<number> {
  if (records.length === 0) return 0;
  try {
    const chunkSize = 350;
    let written = 0;
    for (let i = 0; i < records.length; i += chunkSize) {
      const chunk = records.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach(({ id, data }) => {
        batch.set(doc(db, 'salesRecords', id), stripUndefined(data as Record<string, unknown>));
        written++;
      });
      await batch.commit();
    }
    return written;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_salesRecords');
  }
}

// --- Realistic Indonesian Sample Data Seeder (Strictly Marked isDemo: true) ---
export async function seedDemoData(actor: UserAccount) {
  const now = new Date().toISOString();
  const today = todayISO();
  const offsetDate = (deltaDays: number) => {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() + deltaDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
  };

  const batch = writeBatch(db);

  // 1. Departments (admin-only collection; managers skip if not admin)
  const isAdminActor = actor.role === 'admin';
  const depts: Department[] = [
    { id: 'bread_and_donut', name: 'Bread and Donut', code: 'BND', description: 'Roti tawar, roti manis, artisan bread, dan aneka donat segar harian', dailyBudgetDefault: 18500000, isActive: true },
    { id: 'cake', name: 'Cake', code: 'CKE', description: 'Whole cake, slice cake, sponge, dan dekorasi kue ulang tahun', dailyBudgetDefault: 24000000, isActive: true },
    { id: 'pastry', name: 'Pastry', code: 'PST', description: 'Croissant, danish, puff pastry, dan baked dessert premium', dailyBudgetDefault: 21500000, isActive: true },
    { id: 'hot_food', name: 'Hot Food', code: 'HFD', description: 'Hidangan hangat siap saji, ayam panggang, dan menu harian counter', dailyBudgetDefault: 32000000, isActive: true },
    { id: 'management', name: 'Food Service Management', code: 'FSM', description: 'Manajemen operasional dan pengawasan mutu', dailyBudgetDefault: 0, isActive: true },
  ];
  if (isAdminActor) {
    depts.forEach((d) => batch.set(doc(db, 'departments', d.id), d));
  }

  // 2. Employees (10 realistic records)
  const demoEmployees: Array<Omit<Employee, 'id'>> = [
    {
      employeeCode: 'FS-1001',
      fullName: 'Budi Santoso',
      photoUrl: GENERATED_ASSETS.avatarManager,
      gender: 'Laki-laki',
      dateOfBirth: '1984-05-14',
      phone: '0812-8801-4421',
      email: 'budi.santoso@grandfresh.id',
      address: 'Jl. Kemang Raya No. 28, Jakarta Selatan',
      jobPosition: 'Department Manager',
      departmentSection: 'Food Service Management',
      startDate: '2018-03-01',
      employmentStatus: 'Tetap',
      supervisorName: 'Direktur Operasional',
      emergencyContact: 'Sari Wulandari (0812-8801-4422)',
      notes: 'Penanggung jawab utama seluruh operasional Food Service.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1002',
      fullName: 'Rina Susanti',
      photoUrl: GENERATED_ASSETS.avatarBakery,
      gender: 'Perempuan',
      dateOfBirth: '1991-09-22',
      phone: '0813-4420-1189',
      email: 'rina.susanti@grandfresh.id',
      address: 'Jl. Tebet Barat Dalam No. 12, Jakarta Selatan',
      jobPosition: 'Bread and Donut Supervisor',
      departmentSection: 'Bread and Donut',
      startDate: '2020-01-15',
      employmentStatus: 'Tetap',
      supervisorName: 'Budi Santoso',
      emergencyContact: 'Hendra Susanto (0813-4420-1190)',
      notes: 'Sertifikasi food safety & produksi roti serta donat harian.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1003',
      fullName: 'Syarif Hidayat',
      photoUrl: GENERATED_ASSETS.avatarMeat,
      gender: 'Laki-laki',
      dateOfBirth: '1989-11-08',
      phone: '0811-9032-7741',
      email: 'syarif.hidayat@grandfresh.id',
      address: 'Jl. Cilandak Tengah No. 7, Jakarta Selatan',
      jobPosition: 'Hot Food Supervisor',
      departmentSection: 'Hot Food',
      startDate: '2019-07-01',
      employmentStatus: 'Tetap',
      supervisorName: 'Budi Santoso',
      emergencyContact: 'Nadia Putri (0811-9032-7742)',
      notes: 'Ahli kontrol suhu saji dan standar kualitas dapur hangat.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1004',
      fullName: 'Endah Lestari',
      photoUrl: GENERATED_ASSETS.avatarProduce,
      gender: 'Perempuan',
      dateOfBirth: '1992-04-17',
      phone: '0815-7721-9034',
      email: 'endah.lestari@grandfresh.id',
      address: 'Jl. Fatmawati No. 54, Jakarta Selatan',
      jobPosition: 'Cake Supervisor',
      departmentSection: 'Cake',
      startDate: '2021-02-10',
      employmentStatus: 'Tetap',
      supervisorName: 'Budi Santoso',
      emergencyContact: 'Agus Lestari (0815-7721-9035)',
      notes: 'Koordinator kualitas dekorasi whole cake & slice cake harian.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1005',
      fullName: 'Dimas Pratama',
      gender: 'Laki-laki',
      dateOfBirth: '1996-08-03',
      phone: '0812-3319-8840',
      email: 'dimas.pratama@grandfresh.id',
      address: 'Jl. Pasar Minggu No. 91, Jakarta Selatan',
      jobPosition: 'Senior Baker',
      departmentSection: 'Bread and Donut',
      startDate: '2022-04-01',
      employmentStatus: 'Tetap',
      supervisorName: 'Rina Susanti',
      emergencyContact: 'Ratna Sari (0812-3319-8841)',
      notes: 'Shift pagi produksi roti tawar dan donat glaze.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1006',
      fullName: 'Putri Rahayu',
      gender: 'Perempuan',
      dateOfBirth: '1998-01-25',
      phone: '0817-6620-3108',
      email: 'putri.rahayu@grandfresh.id',
      address: 'Jl. Ragunan Raya No. 19, Jakarta Selatan',
      jobPosition: 'Pastry Staff',
      departmentSection: 'Pastry',
      startDate: '2023-06-12',
      employmentStatus: 'Kontrak',
      supervisorName: 'Maya Anggraini',
      emergencyContact: 'Bambang Rahayu (0817-6620-3109)',
      notes: 'Menangani laminasi croissant, danish & packaging counter.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1007',
      fullName: 'Fajar Nugroho',
      gender: 'Laki-laki',
      dateOfBirth: '1994-12-11',
      phone: '0813-5582-4410',
      email: 'fajar.nugroho@grandfresh.id',
      address: 'Jl. Pondok Labu No. 31, Jakarta Selatan',
      jobPosition: 'Hot Food Cook',
      departmentSection: 'Hot Food',
      startDate: '2021-10-05',
      employmentStatus: 'Tetap',
      supervisorName: 'Syarif Hidayat',
      emergencyContact: 'Eko Nugroho (0813-5582-4411)',
      notes: 'Spesialis menu panggang dan counter makanan hangat siap saji.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1008',
      fullName: 'Maya Anggraini',
      gender: 'Perempuan',
      dateOfBirth: '1995-03-30',
      phone: '0818-2241-6672',
      email: 'maya.anggraini@grandfresh.id',
      address: 'Jl. Pejaten Barat No. 40, Jakarta Selatan',
      jobPosition: 'Pastry Supervisor',
      departmentSection: 'Pastry',
      startDate: '2020-08-18',
      employmentStatus: 'Tetap',
      supervisorName: 'Budi Santoso',
      emergencyContact: 'Dedi Anggraini (0818-2241-6673)',
      notes: 'Monitoring kualitas adonan pastry & suhu chiller fermentasi.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1009',
      fullName: 'Rizky Maulana',
      gender: 'Laki-laki',
      dateOfBirth: '1999-07-19',
      phone: '0852-9103-5521',
      email: 'rizky.maulana@grandfresh.id',
      address: 'Jl. Lenteng Agung No. 8, Jakarta Selatan',
      jobPosition: 'Pastry Baker',
      departmentSection: 'Pastry',
      startDate: '2024-01-10',
      employmentStatus: 'Kontrak',
      supervisorName: 'Maya Anggraini',
      emergencyContact: 'Yusuf Maulana (0852-9103-5522)',
      notes: 'Rotasi FIFO dan baking puff pastry pagi hari.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      employeeCode: 'FS-1010',
      fullName: 'Nabila Kusuma',
      gender: 'Perempuan',
      dateOfBirth: '1997-10-06',
      phone: '0812-7745-2091',
      email: 'nabila.kusuma@grandfresh.id',
      address: 'Jl. Kalibata Timur No. 15, Jakarta Selatan',
      jobPosition: 'Cake Decorator',
      departmentSection: 'Cake',
      startDate: '2022-09-01',
      employmentStatus: 'Tetap',
      supervisorName: 'Endah Lestari',
      emergencyContact: 'Lina Kusuma (0812-7745-2092)',
      notes: 'Finishing buttercream, ganache, dan display kue harian.',
      isActive: true,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
  // Adjust two demo birthdays (upcoming within 30 days) and two demo contracts (previous year, current month)
  const bday1 = offsetDate(3).slice(5);
  const bday2 = offsetDate(11).slice(5);
  const nowObj = new Date();
  const prevYear = nowObj.getFullYear() - 1;
  const curMonthStr = String(nowObj.getMonth() + 1).padStart(2, '0');
  const contractDay1 = String(Math.min(28, nowObj.getDate() + 2)).padStart(2, '0');
  const contractDay2 = String(Math.max(1, Math.min(28, nowObj.getDate() + 6))).padStart(2, '0');

  demoEmployees[1].dateOfBirth = `1991-${bday1}`; // Rina Susanti - upcoming birthday
  demoEmployees[9].dateOfBirth = `1997-${bday2}`; // Nabila Kusuma - upcoming birthday
  demoEmployees[5].startDate = `${prevYear}-${curMonthStr}-${contractDay1}`; // Putri Rahayu (Kontrak) - expiring this month
  demoEmployees[8].startDate = `${prevYear}-${curMonthStr}-${contractDay2}`; // Rizky Maulana (Kontrak) - expiring this month

  demoEmployees.forEach((emp, i) => {
    const id = `demo_emp_${i + 1}`;
    batch.set(doc(db, 'employees', id), stripUndefined(emp as Record<string, unknown>));
    batch.set(doc(db, 'employeeHighlights', id), stripUndefined(toEmployeeHighlight(id, emp)));
  });

  // 3. Org Chart Positions
  const orgs: Array<{ id: string; data: Omit<OrgPosition, 'id'> }> = [
    { id: 'demo_org_mgr', data: { title: 'Department Manager', employeeId: 'demo_emp_1', employeeName: 'Budi Santoso', photoUrl: GENERATED_ASSETS.avatarManager, departmentSection: 'Food Service Management', level: 0, sortOrder: 1, isDemo: true } },
    { id: 'demo_org_bnd', data: { title: 'Bread and Donut Supervisor', employeeId: 'demo_emp_2', employeeName: 'Rina Susanti', photoUrl: GENERATED_ASSETS.avatarBakery, departmentSection: 'Bread and Donut', parentPositionId: 'demo_org_mgr', level: 1, sortOrder: 1, isDemo: true } },
    { id: 'demo_org_cke', data: { title: 'Cake Supervisor', employeeId: 'demo_emp_4', employeeName: 'Endah Lestari', photoUrl: GENERATED_ASSETS.avatarProduce, departmentSection: 'Cake', parentPositionId: 'demo_org_mgr', level: 1, sortOrder: 2, isDemo: true } },
    { id: 'demo_org_pst', data: { title: 'Pastry Supervisor', employeeId: 'demo_emp_8', employeeName: 'Maya Anggraini', departmentSection: 'Pastry', parentPositionId: 'demo_org_mgr', level: 1, sortOrder: 3, isDemo: true } },
    { id: 'demo_org_hfd', data: { title: 'Hot Food Supervisor', employeeId: 'demo_emp_3', employeeName: 'Syarif Hidayat', photoUrl: GENERATED_ASSETS.avatarMeat, departmentSection: 'Hot Food', parentPositionId: 'demo_org_mgr', level: 1, sortOrder: 4, isDemo: true } },
    { id: 'demo_org_bnd1', data: { title: 'Senior Baker', employeeId: 'demo_emp_5', employeeName: 'Dimas Pratama', departmentSection: 'Bread and Donut', parentPositionId: 'demo_org_bnd', level: 2, sortOrder: 1, isDemo: true } },
    { id: 'demo_org_cke1', data: { title: 'Cake Decorator', employeeId: 'demo_emp_10', employeeName: 'Nabila Kusuma', departmentSection: 'Cake', parentPositionId: 'demo_org_cke', level: 2, sortOrder: 1, isDemo: true } },
    { id: 'demo_org_pst1', data: { title: 'Pastry Staff', employeeId: 'demo_emp_6', employeeName: 'Putri Rahayu', departmentSection: 'Pastry', parentPositionId: 'demo_org_pst', level: 2, sortOrder: 1, isDemo: true } },
    { id: 'demo_org_pst2', data: { title: 'Pastry Baker', employeeId: 'demo_emp_9', employeeName: 'Rizky Maulana', departmentSection: 'Pastry', parentPositionId: 'demo_org_pst', level: 2, sortOrder: 2, isDemo: true } },
    { id: 'demo_org_hfd1', data: { title: 'Hot Food Cook', employeeId: 'demo_emp_7', employeeName: 'Fajar Nugroho', departmentSection: 'Hot Food', parentPositionId: 'demo_org_hfd', level: 2, sortOrder: 1, isDemo: true } },
  ];
  orgs.forEach((o) => batch.set(doc(db, 'orgPositions', o.id), o.data));

  // 4. Daily Sales KPI (last 10 days x 2 departments = 20 records + monthly history; combined = Food Service)
  const baseBudgets: Record<SalesSection, number> = {
    Bakery: 64000000,
    'Hot Food': 32000000,
  };
  const salesSections: SalesSection[] = ['Bakery', 'Hot Food'];
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  for (let d = -9; d <= 0; d++) {
    const dateStr = offsetDate(d);
    salesSections.forEach((sec, idx) => {
      const budget = baseBudgets[sec];
      const wave = 0.94 + (((d + 12) * 7 + idx * 5) % 19) * 0.012;
      const salesThisYear = Math.round((budget * wave) / 50000) * 50000;
      const salesLastYear = Math.round((budget * (0.87 + ((idx + d + 10) % 7) * 0.015)) / 50000) * 50000;
      batch.set(doc(db, 'salesRecords', `demo_sales_${dateStr}_${slug(sec)}`), {
        date: dateStr,
        departmentSection: sec,
        dailyBudget: budget,
        salesThisYear,
        salesLastYear,
        notes: d === 0 ? 'Penjualan operasional berjalan optimal.' : 'Data historis contoh.',
        createdByUid: actor.uid,
        createdByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // Monthly baseline records across the year (for Monthly & Annual charts)
  const year = new Date().getFullYear();
  const curMonth = new Date().getMonth() + 1;
  for (let m = 1; m < curMonth; m++) {
    const dateStr = `${year}-${String(m).padStart(2, '0')}-15`;
    salesSections.forEach((sec, idx) => {
      const budget = baseBudgets[sec] * 30;
      const factor = 0.96 + ((m * 3 + idx * 2) % 12) * 0.011;
      batch.set(doc(db, 'salesRecords', `demo_sales_m_${year}_${m}_${slug(sec)}`), {
        date: dateStr,
        departmentSection: sec,
        dailyBudget: budget,
        salesThisYear: Math.round((budget * factor) / 100000) * 100000,
        salesLastYear: Math.round((budget * 0.9) / 100000) * 100000,
        notes: 'Rekapitulasi bulanan contoh.',
        createdByUid: actor.uid,
        createdByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // 5. Work Schedules (today + next 6 days for key employees)
  const shifts: WorkSchedule['shift'][] = [
    'Morning Shift',
    'Middle Shift',
    'Afternoon Shift',
    'Day Off',
    'Annual Leave',
  ];
  for (let d = 0; d <= 6; d++) {
    const dateStr = offsetDate(d);
    demoEmployees.slice(1, 10).forEach((emp, i) => {
      const shift = shifts[(d + i) % 5];
      batch.set(doc(db, 'workSchedules', `demo_sch_${dateStr}_${i + 2}`), {
        employeeId: `demo_emp_${i + 2}`,
        employeeName: emp.fullName,
        departmentSection: emp.departmentSection,
        date: dateStr,
        shift,
        notes:
          shift === 'Day Off'
            ? 'Jadwal libur mingguan'
            : shift === 'Annual Leave'
              ? 'Cuti tahunan terjadwal'
              : 'Standar operasional seksi',
        createdByUid: actor.uid,
        isDemo: true,
      });
    });
  }

  // 6. Leave Requests
  const leaves: Array<{ id: string; data: Omit<LeaveRequest, 'id'> }> = [
    {
      id: 'demo_leave_1',
      data: {
        employeeId: 'demo_emp_6',
        employeeName: 'Putri Rahayu',
        requesterUid: actor.uid,
        departmentSection: 'Pastry',
        leaveType: 'Cuti Tahunan',
        startDate: offsetDate(2),
        endDate: offsetDate(4),
        durationDays: 3,
        reason: 'Acara keluarga di luar kota.',
        status: 'Pending',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_leave_2',
      data: {
        employeeId: 'demo_emp_7',
        employeeName: 'Fajar Nugroho',
        requesterUid: actor.uid,
        departmentSection: 'Hot Food',
        leaveType: 'Cuti Sakit',
        startDate: offsetDate(-2),
        endDate: offsetDate(-1),
        durationDays: 2,
        reason: 'Pemulihan demam dengan surat dokter klinik.',
        status: 'Approved',
        reviewerUid: actor.uid,
        reviewerName: actor.displayName,
        reviewNotes: 'Disetujui sesuai surat keterangan dokter.',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_leave_3',
      data: {
        employeeId: 'demo_emp_9',
        employeeName: 'Rizky Maulana',
        requesterUid: actor.uid,
        departmentSection: 'Pastry',
        leaveType: 'Izin Pribadi',
        startDate: offsetDate(5),
        endDate: offsetDate(5),
        durationDays: 1,
        reason: 'Pengurusan administrasi kependudukan.',
        status: 'Pending',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
  ];
  leaves.forEach((l) => batch.set(doc(db, 'leaveRequests', l.id), l.data));

  // 7. Medical Check-Ups
  const mcus: Array<{ id: string; data: Omit<MedicalCheckup, 'id'> }> = [
    { id: 'demo_mcu_1', data: { employeeId: 'demo_emp_2', employeeCode: 'FS-1002', employeeName: 'Rina Susanti', departmentSection: 'Bread and Donut', checkupDate: offsetDate(5), nextCheckupDate: offsetDate(370), status: 'Scheduled', notes: 'MCU tahunan food handler & swab.', isDemo: true, updatedAt: now } },
    { id: 'demo_mcu_2', data: { employeeId: 'demo_emp_3', employeeCode: 'FS-1003', employeeName: 'Syarif Hidayat', departmentSection: 'Hot Food', checkupDate: offsetDate(-12), nextCheckupDate: offsetDate(353), status: 'Completed', notes: 'Hasil sehat, layak kerja area dapur hangat.', isDemo: true, updatedAt: now } },
    { id: 'demo_mcu_3', data: { employeeId: 'demo_emp_4', employeeCode: 'FS-1004', employeeName: 'Endah Lestari', departmentSection: 'Cake', checkupDate: offsetDate(9), nextCheckupDate: offsetDate(374), status: 'Pending', notes: 'Menunggu konfirmasi jadwal klinik mitra.', isDemo: true, updatedAt: now } },
    { id: 'demo_mcu_4', data: { employeeId: 'demo_emp_5', employeeCode: 'FS-1005', employeeName: 'Dimas Pratama', departmentSection: 'Bread and Donut', checkupDate: offsetDate(14), nextCheckupDate: offsetDate(379), status: 'Rescheduled', notes: 'Dijadwalkan ulang karena produksi weekend.', isDemo: true, updatedAt: now } },
    { id: 'demo_mcu_5', data: { employeeId: 'demo_emp_8', employeeCode: 'FS-1008', employeeName: 'Maya Anggraini', departmentSection: 'Pastry', checkupDate: offsetDate(-5), nextCheckupDate: offsetDate(360), status: 'Completed', notes: 'Pemeriksaan lengkap selesai tanpa catatan.', isDemo: true, updatedAt: now } },
  ];
  mcus.forEach((m) => batch.set(doc(db, 'medicalCheckups', m.id), m.data));

  // 8. Confidential Performance Assessments (if authorized)
  const periodMonth = today.slice(0, 7);
  const evalRows = [
    { empId: 'demo_emp_2', code: 'FS-1002', name: 'Rina Susanti', sec: 'Bread and Donut' as const, s: { discipline: 94, responsibility: 92, teamwork: 90, productivity: 91, jobKnowledge: 95, initiative: 89, leadership: 91 }, str: 'Konsistensi kualitas roti dan donat tinggi serta mampu membimbing tim junior secara efektif.', weak: 'Perlu mempercepat rekap limbah produksi akhir shift.' },
    { empId: 'demo_emp_3', code: 'FS-1003', name: 'Syarif Hidayat', sec: 'Hot Food' as const, s: { discipline: 88, responsibility: 90, teamwork: 85, productivity: 89, jobKnowledge: 94, initiative: 84, leadership: 86 }, str: 'Sangat teliti menjaga standar sanitasi dan suhu sajian hot food.', weak: 'Koordinasi lintas seksi saat promo akhir pekan perlu ditingkatkan.' },
    { empId: 'demo_emp_4', code: 'FS-1004', name: 'Endah Lestari', sec: 'Cake' as const, s: { discipline: 86, responsibility: 87, teamwork: 91, productivity: 84, jobKnowledge: 85, initiative: 88, leadership: 83 }, str: 'Display cake selalu rapi, segar, dan menarik bagi pelanggan.', weak: 'Analisis peramalan stok musiman masih bisa dioptimalkan.' },
    { empId: 'demo_emp_5', code: 'FS-1005', name: 'Dimas Pratama', sec: 'Bread and Donut' as const, s: { discipline: 79, responsibility: 80, teamwork: 82, productivity: 81, jobKnowledge: 83, initiative: 75, leadership: 72 }, str: 'Cepat menyelesaikan adonan pagi dan tanggap terhadap target volume.', weak: 'Inisiatif inovasi produk musiman perlu terus dikembangkan.' },
    { empId: 'demo_emp_8', code: 'FS-1008', name: 'Maya Anggraini', sec: 'Pastry' as const, s: { discipline: 90, responsibility: 91, teamwork: 87, productivity: 88, jobKnowledge: 90, initiative: 85, leadership: 84 }, str: 'Sangat disiplin menjaga standar laminasi pastry sehingga tingkat shrink rendah.', weak: 'Delegasi tugas produksi ke staf baru bisa diperkuat.' },
  ];
  evalRows.forEach((row, idx) => {
    const avg = calcEvaluationAverage(row.s);
    batch.set(doc(db, 'performanceAssessments', `demo_eval_${idx + 1}`), {
      employeeId: row.empId,
      employeeCode: row.code,
      employeeName: row.name,
      departmentSection: row.sec,
      periodMonth,
      periodYear: year,
      scores: row.s,
      averageScore: avg,
      category: getPerformanceCategory(avg),
      strengths: row.str,
      weaknesses: row.weak,
      managerComments: 'Pertahankan performa dan lanjutkan pengembangan kompetensi triwulan berikutnya.',
      evaluatorUid: actor.uid,
      evaluatorName: actor.displayName,
      lastModifiedByUid: actor.uid,
      lastModifiedByName: actor.displayName,
      isDemo: true,
      createdAt: now,
      updatedAt: now,
    });
  });

  // 9. Notifications
  const notifs: Array<{ id: string; data: Omit<SystemNotification, 'id'> }> = [
    { id: 'demo_notif_1', data: { title: 'Pengajuan Cuti Baru', message: 'Putri Rahayu (Pastry) mengajukan Cuti Tahunan 3 hari menunggu persetujuan.', category: 'leave', targetRole: 'department_manager', isRead: false, createdAt: now } },
    { id: 'demo_notif_2', data: { title: 'Pengingat Medical Check-Up', message: 'Rina Susanti dijadwalkan MCU tahunan dalam 5 hari ke depan.', category: 'mcu', targetRole: 'all', isRead: false, createdAt: now } },
    { id: 'demo_notif_3', data: { title: 'Laporan KPI Penjualan Harian', message: 'Jangan lupa melengkapi input penjualan aktual sebelum pukul 22:30 WIB.', category: 'sales', targetRole: 'supervisor', isRead: false, createdAt: now } },
  ];
  notifs.forEach((n) => batch.set(doc(db, 'notifications', n.id), n.data));

  // 9b. Raw Material Stock Monitoring (overstock, minimum, out-of-stock, expiring soon, expired, normal)
  const demoMaterials: Array<{ id: string; data: Omit<RawMaterialItem, 'id'> }> = [
    {
      id: 'demo_rm_1',
      data: {
        itemCode: 'RM-101',
        name: 'Tepung Terigu Protein Tinggi',
        category: 'Bahan Bakery',
        departmentSection: 'Bread and Donut',
        unit: 'sak',
        currentStock: 42,
        minStock: 10,
        maxStock: 25,
        expiryDate: offsetDate(120),
        warningDaysBeforeExpiry: 14,
        supplier: 'PT Bogasari Prima',
        storageLocation: 'Gudang Kering Rak A1',
        notes: 'Pengiriman tambahan masuk lebih cepat dari jadwal, pantau kapasitas palet.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_rm_2',
      data: {
        itemCode: 'RM-102',
        name: 'Ragi Instan (Instant Yeast)',
        category: 'Bahan Bakery',
        departmentSection: 'Bread and Donut',
        unit: 'pack',
        currentStock: 6,
        minStock: 10,
        maxStock: 30,
        expiryDate: offsetDate(60),
        warningDaysBeforeExpiry: 14,
        supplier: 'CV Sinar Baking',
        storageLocation: 'Gudang Kering Rak A2',
        notes: 'Segera ajukan repeat order untuk produksi akhir pekan.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_rm_3',
      data: {
        itemCode: 'RM-201',
        name: 'Whipping Cream UHT 1L',
        category: 'Dairy & Chiller',
        departmentSection: 'Cake',
        unit: 'liter',
        currentStock: 18,
        minStock: 8,
        maxStock: 24,
        expiryDate: offsetDate(5),
        warningDaysBeforeExpiry: 14,
        supplier: 'PT Dairy Nusantara',
        storageLocation: 'Chiller Cake #1',
        notes: 'Prioritaskan pemakaian FIFO untuk dekorasi whole cake.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_rm_4',
      data: {
        itemCode: 'RM-301',
        name: 'Butter Sheet Laminasi 82%',
        category: 'Bahan Cake & Pastry',
        departmentSection: 'Pastry',
        unit: 'kg',
        currentStock: 0,
        minStock: 8,
        maxStock: 20,
        expiryDate: offsetDate(20),
        warningDaysBeforeExpiry: 10,
        supplier: 'PT Anchor Food ID',
        storageLocation: 'Chiller Pastry #2',
        notes: 'Stok habis saat shift pagi, menunggu pengiriman supplier.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_rm_5',
      data: {
        itemCode: 'RM-401',
        name: 'Saus Marinasi Roasted Chicken',
        category: 'Bahan Hot Food',
        departmentSection: 'Hot Food',
        unit: 'botol',
        currentStock: 5,
        minStock: 4,
        maxStock: 15,
        expiryDate: offsetDate(-2),
        warningDaysBeforeExpiry: 14,
        supplier: 'PT Bumbu Nusantara',
        storageLocation: 'Chiller Hot Food #1',
        notes: 'Perlu karantina & pemusnahan sesuai SOP keamanan pangan.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_rm_6',
      data: {
        itemCode: 'RM-501',
        name: 'Box Kemasan Pastry Window M',
        category: 'Kemasan',
        departmentSection: 'Pastry',
        unit: 'dus',
        currentStock: 14,
        minStock: 5,
        maxStock: 20,
        expiryDate: undefined,
        warningDaysBeforeExpiry: 14,
        supplier: 'PT Kreasi Kemas',
        storageLocation: 'Gudang Kemasan Rak C1',
        notes: 'Persediaan aman untuk kebutuhan 2 minggu.',
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
  ];
  demoMaterials.forEach((m) => batch.set(doc(db, 'rawMaterialStock', m.id), stripUndefined(m.data as Record<string, unknown>)));

  // 10. Demo Announcements (Information section)
  const demoAnnouncements: Array<{ id: string; data: Omit<Announcement, 'id'> }> = [
    {
      id: 'demo_info_1',
      data: {
        title: 'Briefing Standar Kebersihan & Suhu Chiller Harian',
        content:
          'Seluruh seksi (Bread & Donut, Cake, Pastry, dan Hot Food) wajib melakukan pengecekan serta pencatatan suhu chiller dua kali sehari pada pergantian Shift Pagi (P) dan Shift Siang (S). Pastikan bahan baku yang mendekati tanggal kadaluarsa diberi label FIFO dan diprioritaskan penggunaannya.',
        category: 'Pengumuman Penting',
        priority: 'important',
        targetSection: 'ALL',
        isPinned: true,
        mediaType: 'image',
        mediaUrl: GENERATED_ASSETS.slideBakery,
        mediaName: 'standar-display-bakery.jpg',
        eventDate: todayISO(),
        authorUid: actor.uid,
        authorName: actor.displayName,
        authorRole: actor.role,
        authorPhotoUrl:
          actor.photoUrl && actor.photoUrl.length <= 500 ? actor.photoUrl : '',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    {
      id: 'demo_info_2',
      data: {
        title: 'Jadwal Pembersihan Menyeluruh Area Produksi Akhir Pekan',
        content:
          'Deep cleaning peralatan oven, proofer, dan etalase display akan dilaksanakan pada akhir pekan setelah jam operasional Shift Siang selesai. Koordinator masing-masing seksi harap memastikan kelengkapan bahan sanitasi dan pembagian tugas tim.',
        category: 'Operasional',
        priority: 'normal',
        targetSection: 'ALL',
        isPinned: false,
        mediaType: 'none',
        mediaUrl: '',
        mediaName: '',
        eventDate: offsetDate(3),
        authorUid: actor.uid,
        authorName: actor.displayName,
        authorRole: actor.role,
        authorPhotoUrl:
          actor.photoUrl && actor.photoUrl.length <= 500 ? actor.photoUrl : '',
        isDemo: true,
        createdAt: now,
        updatedAt: now,
      },
    },
  ];
  demoAnnouncements.forEach((a) =>
    batch.set(doc(db, 'announcements', a.id), stripUndefined(a.data as Record<string, unknown>)),
  );

  // 11. System Settings sentinel (admin-only collection)
  if (isAdminActor) {
    batch.set(doc(db, 'settings', 'global'), {
      departmentName: 'Food Service Department',
      storeName: 'Grand Fresh Supermarket',
      currency: 'IDR',
      showDemoData: true,
      demoSeeded: true,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
    await logAudit({
      action: 'SEED_DEMO_DATA',
      module: 'Pengaturan',
      summary: 'Memuat dataset contoh (demo) terpisah untuk simulasi operasional.',
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_seed_demo');
  }
}

export async function purgeDemoData(actor: UserAccount) {
  const isAdminActor = actor.role === 'admin';
  const cols = [
    ...(isAdminActor ? ['employees', 'employeeHighlights', 'performanceAssessments'] : []),
    'orgPositions',
    'salesRecords',
    'workSchedules',
    'leaveRequests',
    'medicalCheckups',
    'rawMaterialStock',
    'announcements',
    'stockOpnameItems',
    'stockOpnameCounts',
    'stockOpnameFinancials',
  ];
  try {
    const ops: Array<{ type: 'set' | 'delete'; ref: ReturnType<typeof doc>; data?: Record<string, unknown> }> = [];
    let count = 0;
    for (const c of cols) {
      const snap = await getDocs(query(collection(db, c), where('isDemo', '==', true), limit(250)));
      snap.docs.forEach((d) => {
        ops.push({ type: 'delete', ref: doc(db, c, d.id) });
        count++;
      });
    }
    if (isAdminActor) {
      ops.push({
        type: 'set',
        ref: doc(db, 'settings', 'global'),
        data: {
          departmentName: 'Food Service Department',
          storeName: 'Grand Fresh Supermarket',
          currency: 'IDR',
          showDemoData: false,
          demoSeeded: false,
          updatedAt: new Date().toISOString(),
        },
      });
    }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      ops.slice(i, i + 400).forEach((op) => {
        if (op.type === 'delete') batch.delete(op.ref);
        else if (op.data) batch.set(op.ref, op.data, { merge: true });
      });
      await batch.commit();
    }
    await logAudit({
      action: 'PURGE_DEMO_DATA',
      module: 'Pengaturan',
      summary: `Menghapus ${count} data contoh (demo) tanpa menyentuh data produksi.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'batch_purge_demo');
  }
}

// ================= STOCK OPNAME DATABASE SYNC & AGGREGATION =================

function makeSafeOpnameItemId(category: StockOpnameCategory, opnameDate: string, sku: string): string {
  const catSlug = category.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const dateSlug = opnameDate.replace(/[^0-9]/g, '');
  const skuSlug = sku.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  return `so_${catSlug}_${dateSlug}_${skuSlug}`;
}

export async function batchUpsertStockOpnameItems(params: {
  category: StockOpnameCategory;
  opnameDate: string;
  rows: ParsedOpnameRow[];
  sourceFile: string;
  replaceExistingForDate: boolean;
  existingItems: StockOpnameItem[];
  existingCounts?: StockOpnameCountEntry[];
  actor: UserAccount;
}): Promise<number> {
  const { category, opnameDate, rows, sourceFile, replaceExistingForDate, existingItems, existingCounts, actor } = params;
  const now = new Date().toISOString();

  try {
    const ops: Array<{ type: 'set' | 'delete'; ref: ReturnType<typeof doc>; data?: Record<string, unknown> }> = [];
    const isManagerActor = actor.role === 'admin' || actor.role === 'department_manager';
    const canReplace = replaceExistingForDate && isManagerActor;
    const incomingIds = new Set(rows.map((r) => makeSafeOpnameItemId(category, opnameDate, r.sku)));

    const makeLocSlug = (loc: string) =>
      loc
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32) || 'loc';

    rows.forEach((row, idx) => {
      const id = makeSafeOpnameItemId(category, opnameDate, row.sku);
      const existing = existingItems.find((e) => e.id === id);

      // Deduplicate location counts whose slugified IDs collide so a batch never writes the same doc ref twice
      const dedupedLocCountsMap = new Map<string, { entryId: string; location: string; qty: number }>();
      if (row.locationCounts && row.locationCounts.length > 0) {
        row.locationCounts.forEach((lc) => {
          const locName = lc.location.trim().slice(0, 120);
          if (!locName) return;
          const entryId = `soce_${id}_${makeLocSlug(locName)}`.slice(0, 120);
          const prev = dedupedLocCountsMap.get(entryId);
          if (prev) {
            prev.qty += lc.qty;
          } else {
            dedupedLocCountsMap.set(entryId, { entryId, location: locName, qty: lc.qty });
          }
        });
      }
      const dedupedLocCounts = Array.from(dedupedLocCountsMap.values());
      const hasImportedLocCounts = dedupedLocCounts.length > 0;

      const keepExistingCounts =
        !canReplace &&
        !hasImportedLocCounts &&
        existing &&
        (existing.entryCount ?? 0) > 0;

      const qty = keepExistingCounts ? existing.qty : row.qty;
      const location = keepExistingCounts ? existing.location : row.location;
      const expDate = keepExistingCounts ? existing.expDate || '' : row.expDate || '';
      const entryCount = keepExistingCounts
        ? existing.entryCount ?? 0
        : hasImportedLocCounts
          ? dedupedLocCounts.length
          : 0;

      const metrics = calcStockOpnameMetrics({
        beginning: row.beginning,
        transferIn: row.transferIn,
        transferOut: row.transferOut,
        po: row.po,
        inventory: row.inventory,
        qty,
        cost: row.cost,
      });

      const payload: Omit<StockOpnameItem, 'id'> = {
        category,
        opnameDate,
        rowNo: idx + 1,
        sku: row.sku.slice(0, 64),
        inner: (row.inner || '').slice(0, 64),
        description: row.description.slice(0, 200),
        beginning: row.beginning,
        transferIn: row.transferIn,
        transferOut: row.transferOut,
        po: row.po,
        inventory: row.inventory,
        qty,
        location: (location || '').slice(0, 160),
        expDate: expDate.slice(0, 20),
        endingStock: metrics.endingStock,
        cogs: metrics.cogs,
        cost: row.cost,
        totalCost: metrics.totalCost,
        entryCount,
        sourceFile: sourceFile.slice(0, 160),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName.slice(0, 120),
        isDemo: false,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      ops.push({ type: 'set', ref: doc(db, 'stockOpnameItems', id), data: stripUndefined(payload as Record<string, unknown>) });

      // Sync each populated column from the 22-location Excel template into stockOpnameCounts
      if (hasImportedLocCounts) {
        const nextEntryIds = new Set(dedupedLocCounts.map((lc) => lc.entryId));
        dedupedLocCounts.forEach((lc) => {
          const entryPayload: Omit<StockOpnameCountEntry, 'id'> = {
            itemId: id,
            category,
            opnameDate,
            sku: row.sku.slice(0, 64),
            description: row.description.slice(0, 200),
            qty: lc.qty,
            location: lc.location,
            expDate: (row.expDate || '').slice(0, 20),
            createdByUid: actor.uid,
            createdByName: actor.displayName.slice(0, 120),
            isDemo: false,
            createdAt: now,
            updatedAt: now,
          };
          ops.push({
            type: 'set',
            ref: doc(db, 'stockOpnameCounts', lc.entryId),
            data: stripUndefined(entryPayload as Record<string, unknown>),
          });
        });

        // Remove stale Excel-synced location docs (soce_*) cleared in the new upload
        if (existingCounts) {
          existingCounts
            .filter((ec) => ec.itemId === id && ec.id.startsWith('soce_') && !nextEntryIds.has(ec.id))
            .forEach((staleEc) => {
              ops.push({ type: 'delete', ref: doc(db, 'stockOpnameCounts', staleEc.id) });
            });
        }
      }
    });

    // If replacing entire date batch and actor is manager, delete only stale items & their count docs (no delete+set collision)
    if (canReplace) {
      const staleItems = existingItems.filter(
        (it) => it.category === category && it.opnameDate === opnameDate && !incomingIds.has(it.id),
      );
      for (const stale of staleItems) {
        ops.push({ type: 'delete', ref: doc(db, 'stockOpnameItems', stale.id) });
        const snap = await getDocs(
          query(collection(db, 'stockOpnameCounts'), where('itemId', '==', stale.id), limit(200)),
        );
        snap.docs.forEach((d) => {
          ops.push({ type: 'delete', ref: doc(db, 'stockOpnameCounts', d.id) });
        });
      }
    }

    // Commit in chunks of 400 to respect Firestore 500-write batch limit
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      ops.slice(i, i + 400).forEach((op) => {
        if (op.type === 'delete') batch.delete(op.ref);
        else if (op.data) batch.set(op.ref, op.data);
      });
      await batch.commit();
    }

    await logAudit({
      action: 'STOCK_OPNAME_EXCEL_IMPORT',
      module: 'Stock Opname',
      summary: `[${category}] Impor ${rows.length} SKU dari "${sourceFile}" (${opnameDate}).`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stockOpnameItems/${category}_${opnameDate}`);
  }
}

export function combineStockOpnameEntries(
  item: StockOpnameItem,
  entries: StockOpnameCountEntry[],
) {
  const totalQty = entries.reduce((sum, e) => sum + (Number.isFinite(e.qty) ? e.qty : 0), 0);
  const uniqueLocations = Array.from(
    new Set(entries.map((e) => e.location.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));
  const locationStr = uniqueLocations.join(', ').slice(0, 160);

  const validDates = entries
    .map((e) => (e.expDate || '').trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const earliestExpDate = validDates[0] || '';

  const metrics = calcStockOpnameMetrics({
    beginning: item.beginning,
    transferIn: item.transferIn,
    transferOut: item.transferOut,
    po: item.po,
    inventory: item.inventory,
    qty: totalQty,
    cost: item.cost,
  });

  return {
    qty: totalQty,
    location: locationStr,
    expDate: earliestExpDate,
    entryCount: entries.length,
    endingStock: metrics.endingStock,
    cogs: metrics.cogs,
    totalCost: metrics.totalCost,
  };
}

export async function updateStockOpnameEditableFields(params: {
  item: StockOpnameItem;
  qty: number;
  location: string;
  expDate: string;
  actor: UserAccount;
}): Promise<void> {
  const { item, actor } = params;
  const qty = Number.isFinite(params.qty) && params.qty >= 0 ? params.qty : 0;
  const location = params.location.trim().slice(0, 160);
  const expDate = /^\d{4}-\d{2}-\d{2}$/.test(params.expDate.trim()) ? params.expDate.trim() : '';
  const now = new Date().toISOString();

  const metrics = calcStockOpnameMetrics({
    beginning: item.beginning,
    transferIn: item.transferIn,
    transferOut: item.transferOut,
    po: item.po,
    inventory: item.inventory,
    qty,
    cost: item.cost,
  });

  try {
    await updateDoc(doc(db, 'stockOpnameItems', item.id), {
      qty,
      location,
      expDate,
      endingStock: metrics.endingStock,
      cogs: metrics.cogs,
      totalCost: metrics.totalCost,
      entryCount: item.entryCount ?? 0,
      updatedByUid: actor.uid,
      updatedByName: actor.displayName.slice(0, 120),
      updatedAt: now,
    });

    await logAudit({
      action: 'STOCK_OPNAME_EDIT',
      module: 'Stock Opname',
      entityId: item.id,
      summary: `[${item.category}] SKU ${item.sku}: Qty=${qty}, Lokasi="${location || '-'}", Exp=${expDate || '-'}.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `stockOpnameItems/${item.id}`);
  }
}

export async function saveStockOpnameCountEntryAndSync(params: {
  item: StockOpnameItem;
  qty: number;
  location: string;
  expDate: string;
  replaceExistingAtSameLocation?: boolean;
  existingEntryId?: string;
  actor: UserAccount;
}): Promise<StockOpnameCountEntry> {
  const { item, actor, replaceExistingAtSameLocation = false, existingEntryId } = params;
  const qty = Number.isFinite(params.qty) && params.qty >= 0 ? params.qty : 0;
  const location = params.location.trim().slice(0, 120);
  const expDate = /^\d{4}-\d{2}-\d{2}$/.test(params.expDate.trim()) ? params.expDate.trim() : '';
  const now = new Date().toISOString();

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'stockOpnameCounts'), where('itemId', '==', item.id), limit(200)),
    );
    const existingEntries: StockOpnameCountEntry[] = existingSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StockOpnameCountEntry, 'id'>),
    }));

    // Reuse existing entry doc if explicitly editing or replacing same location
    let targetEntry = existingEntryId
      ? existingEntries.find((e) => e.id === existingEntryId)
      : replaceExistingAtSameLocation
        ? existingEntries.find(
            (e) =>
              e.location.trim().toLowerCase() === location.toLowerCase() &&
              (e.createdByUid === actor.uid ||
                actor.role === 'admin' ||
                actor.role === 'department_manager' ||
                (actor.role === 'supervisor' && e.id.startsWith('soce_'))),
          )
        : undefined;

    const entryId = targetEntry?.id || `soc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const entryPayload: Omit<StockOpnameCountEntry, 'id'> = {
      itemId: item.id,
      category: item.category,
      opnameDate: item.opnameDate,
      sku: item.sku.slice(0, 64),
      description: item.description.slice(0, 200),
      qty,
      location,
      expDate,
      createdByUid: targetEntry ? targetEntry.createdByUid : actor.uid,
      createdByName: targetEntry ? targetEntry.createdByName : actor.displayName.slice(0, 120),
      isDemo: item.isDemo,
      createdAt: targetEntry?.createdAt || now,
      updatedAt: now,
    };

    const allEntries: StockOpnameCountEntry[] = [
      ...existingEntries.filter((e) => e.id !== entryId),
      { id: entryId, ...entryPayload },
    ];
    const combined = combineStockOpnameEntries(item, allEntries);

    const batch = writeBatch(db);
    if (targetEntry) {
      batch.update(
        doc(db, 'stockOpnameCounts', entryId),
        stripUndefined(entryPayload as Record<string, unknown>),
      );
    } else {
      batch.set(
        doc(db, 'stockOpnameCounts', entryId),
        stripUndefined(entryPayload as Record<string, unknown>),
      );
    }
    batch.update(doc(db, 'stockOpnameItems', item.id), {
      qty: combined.qty,
      location: combined.location,
      expDate: combined.expDate,
      entryCount: combined.entryCount,
      endingStock: combined.endingStock,
      cogs: combined.cogs,
      totalCost: combined.totalCost,
      updatedByUid: actor.uid,
      updatedByName: actor.displayName.slice(0, 120),
      updatedAt: now,
    });
    await batch.commit();

    await logAudit({
      action: targetEntry ? 'STOCK_OPNAME_LOCATION_UPDATE' : 'STOCK_OPNAME_LOCATION_INPUT',
      module: 'Stock Opname',
      entityId: item.id,
      summary: `[${item.category}] SKU ${item.sku} @ "${location}": Qty=${qty}, Exp=${expDate || '-'}. Total gabungan=${combined.qty}.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });

    return { id: entryId, ...entryPayload };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stockOpnameCounts/${item.id}`);
  }
}

export async function deleteStockOpnameCountEntryAndSync(params: {
  entry: StockOpnameCountEntry;
  item: StockOpnameItem;
  actor: UserAccount;
}): Promise<void> {
  const { entry, item, actor } = params;
  const now = new Date().toISOString();
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'stockOpnameCounts'), where('itemId', '==', item.id), limit(200)),
    );
    const remaining: StockOpnameCountEntry[] = existingSnap.docs
      .filter((d) => d.id !== entry.id)
      .map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StockOpnameCountEntry, 'id'>),
      }));

    const batch = writeBatch(db);
    batch.delete(doc(db, 'stockOpnameCounts', entry.id));

    if (remaining.length > 0) {
      const combined = combineStockOpnameEntries(item, remaining);
      batch.update(doc(db, 'stockOpnameItems', item.id), {
        qty: combined.qty,
        location: combined.location,
        expDate: combined.expDate,
        entryCount: combined.entryCount,
        endingStock: combined.endingStock,
        cogs: combined.cogs,
        totalCost: combined.totalCost,
        updatedByUid: actor.uid,
        updatedByName: actor.displayName.slice(0, 120),
        updatedAt: now,
      });
    } else {
      const metrics = calcStockOpnameMetrics({
        beginning: item.beginning,
        transferIn: item.transferIn,
        transferOut: item.transferOut,
        po: item.po,
        inventory: item.inventory,
        qty: 0,
        cost: item.cost,
      });
      batch.update(doc(db, 'stockOpnameItems', item.id), {
        qty: 0,
        location: '',
        expDate: '',
        entryCount: 0,
        endingStock: metrics.endingStock,
        cogs: metrics.cogs,
        totalCost: metrics.totalCost,
        updatedByUid: actor.uid,
        updatedByName: actor.displayName.slice(0, 120),
        updatedAt: now,
      });
    }
    await batch.commit();

    await logAudit({
      action: 'STOCK_OPNAME_LOCATION_DELETE',
      module: 'Stock Opname',
      entityId: item.id,
      summary: `Hapus input lokasi "${entry.location}" (Qty=${entry.qty}) pada SKU ${item.sku}.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stockOpnameCounts/${entry.id}`);
  }
}

export async function deleteStockOpnameItemAndCounts(params: {
  item: StockOpnameItem;
  actor: UserAccount;
}): Promise<void> {
  const { item, actor } = params;
  try {
    const countsSnap = await getDocs(
      query(collection(db, 'stockOpnameCounts'), where('itemId', '==', item.id), limit(400)),
    );
    const refs = [
      doc(db, 'stockOpnameItems', item.id),
      ...countsSnap.docs.map((d) => doc(db, 'stockOpnameCounts', d.id)),
    ];
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    await logAudit({
      action: 'STOCK_OPNAME_ITEM_DELETE',
      module: 'Stock Opname',
      entityId: item.id,
      summary: `[${item.category}] Menghapus SKU ${item.sku} beserta ${countsSnap.docs.length} entri lokasi terkait.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `stockOpnameItems/${item.id}`);
  }
}

export async function bulkDeleteStockOpnameData(params: {
  items: StockOpnameItem[];
  countEntries: StockOpnameCountEntry[];
  financials: StockOpnameFinancial[];
  category: StockOpnameCategory | 'ALL';
  mode: 'month' | 'date' | 'all';
  targetValue?: string;
  includeFinancials: boolean;
  actor: UserAccount;
}): Promise<{ deletedItems: number; deletedCounts: number; deletedFinancials: number }> {
  const {
    items,
    countEntries,
    financials,
    category,
    mode,
    targetValue = '',
    includeFinancials,
    actor,
  } = params;

  if (actor.role !== 'admin' && actor.role !== 'department_manager') {
    throw new Error('Hanya Admin atau Manajer Departemen yang dapat menghapus data Stock Opname.');
  }

  const matchesCategory = (cat?: string) => category === 'ALL' || cat === category;
  const matchesDate = (dateStr?: string) => {
    const val = dateStr || '';
    if (mode === 'all') return true;
    if (mode === 'month') return Boolean(targetValue) && val.startsWith(targetValue);
    return Boolean(targetValue) && val === targetValue;
  };

  const matchedItems = items.filter((it) => matchesCategory(it.category) && matchesDate(it.opnameDate));
  const matchedItemIds = new Set(matchedItems.map((it) => it.id));

  const matchedCounts = countEntries.filter(
    (entry) =>
      matchedItemIds.has(entry.itemId) ||
      (matchesCategory(entry.category) && matchesDate(entry.opnameDate)),
  );

  const targetMonth = mode === 'month' ? targetValue : mode === 'date' ? targetValue.slice(0, 7) : '';
  const matchedFinancials = includeFinancials
    ? financials.filter((fin) => {
        if (!matchesCategory(fin.category)) return false;
        if (mode === 'all') return true;
        return Boolean(targetMonth) && fin.periodMonth === targetMonth;
      })
    : [];

  const uniqueRefs = new Map<string, ReturnType<typeof doc>>();
  matchedItems.forEach((it) => uniqueRefs.set(`stockOpnameItems/${it.id}`, doc(db, 'stockOpnameItems', it.id)));
  matchedCounts.forEach((c) => uniqueRefs.set(`stockOpnameCounts/${c.id}`, doc(db, 'stockOpnameCounts', c.id)));
  matchedFinancials.forEach((f) =>
    uniqueRefs.set(`stockOpnameFinancials/${f.id}`, doc(db, 'stockOpnameFinancials', f.id)),
  );

  const refs = Array.from(uniqueRefs.values());
  if (refs.length === 0) {
    return { deletedItems: 0, deletedCounts: 0, deletedFinancials: 0 };
  }

  try {
    const chunkSize = 400;
    for (let i = 0; i < refs.length; i += chunkSize) {
      const batch = writeBatch(db);
      refs.slice(i, i + chunkSize).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    const scopeLabel = category === 'ALL' ? 'Semua Kategori' : category;
    const periodLabel =
      mode === 'all' ? 'Semua Tanggal' : mode === 'month' ? `Bulan ${targetValue}` : `Tanggal ${targetValue}`;

    await logAudit({
      action: 'STOCK_OPNAME_BULK_DELETE',
      module: 'Stock Opname',
      entityId: `${category}_${mode}_${targetValue || 'all'}`,
      summary: `[${scopeLabel} · ${periodLabel}] Menghapus ${matchedItems.length} item, ${matchedCounts.length} entri lokasi, dan ${matchedFinancials.length} laporan keuangan.`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });

    return {
      deletedItems: matchedItems.length,
      deletedCounts: matchedCounts.length,
      deletedFinancials: matchedFinancials.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'stockOpname_bulk_delete');
  }
}

export async function upsertStockOpnameFinancial(params: {
  category: StockOpnameCategory;
  periodMonth: string;
  inventory: number;
  po: number;
  rtv: number;
  transferIn: number;
  interdept: number;
  transferOut: number;
  endingStockQty: number;
  endingStockValue: number;
  cogs: number;
  netSalesAfterDiscount: number;
  notes?: string;
  actor: UserAccount;
}): Promise<void> {
  const {
    category,
    periodMonth,
    inventory,
    po,
    rtv,
    transferIn,
    interdept,
    transferOut,
    endingStockQty,
    endingStockValue,
    cogs,
    netSalesAfterDiscount,
    notes = '',
    actor,
  } = params;
  const catSlug = category.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const id = `sof_${catSlug}_${periodMonth.replace(/[^0-9]/g, '')}`;
  const now = new Date().toISOString();

  const calc = calcFinancialMetrics({
    inventory,
    po,
    rtv,
    transferIn,
    interdept,
    transferOut,
    cogs,
    netSalesAfterDiscount,
  });

  const payload: Omit<StockOpnameFinancial, 'id'> = {
    category,
    periodMonth,
    inventory,
    po,
    rtv,
    transferIn,
    interdept,
    transferOut,
    beginningStock: calc.beginningStock,
    endingStockQty,
    endingStockValue,
    cogs,
    netSalesAfterDiscount,
    netSalesAfterTax: calc.netSalesAfterTax,
    marginValue: calc.marginValue,
    marginPct: calc.marginPct,
    notes: notes.trim().slice(0, 500),
    updatedByUid: actor.uid,
    updatedByName: actor.displayName.slice(0, 120),
    isDemo: false,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'stockOpnameFinancials', id), stripUndefined(payload as Record<string, unknown>));
    await logAudit({
      action: 'STOCK_OPNAME_FINANCIAL_SAVE',
      module: 'Stock Opname',
      entityId: id,
      summary: `[${category}] Simpan Laporan Keuangan periode ${periodMonth}: Beginning=${calc.beginningStock}, NetSalesTax=${calc.netSalesAfterTax}, Margin=${calc.marginValue} (${calc.marginPct}%).`,
      actorUid: actor.uid,
      actorName: actor.displayName,
      actorRole: actor.role,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stockOpnameFinancials/${id}`);
  }
}

