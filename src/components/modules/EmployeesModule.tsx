import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Eye,
  Download,
  Upload,
  X,
  Cake,
  FileWarning,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Layers,
  Database,
  RotateCcw,
} from 'lucide-react';
import {
  ALL_SECTIONS,
  GENERATED_ASSETS,
  type DepartmentSection,
  type Employee,
  type EmployeeHighlight,
  type EmploymentStatus,
  type UserAccount,
} from '../../types';
import {
  exportToExcel,
  formatDateID,
  formatDayMonthID,
  getExpiringContractsThisMonth,
  getUpcomingBirthdays,
} from '../../utils/format';
import {
  fetchEmployeesFromFirestore,
  logAudit,
  removeDocument,
  removeEmployeeHighlight,
  restoreMissingEmployeesFromHighlights,
  saveDocument,
  syncAllEmployeeHighlights,
  syncEmployeeHighlight,
} from '../../lib/firestoreService';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  InputField,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';

interface EmployeesProps {
  user: UserAccount;
  employees: Employee[];
  highlights: EmployeeHighlight[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  employeeCode: '',
  fullName: '',
  photoUrl: '',
  gender: 'Laki-laki' as 'Laki-laki' | 'Perempuan',
  dateOfBirth: '',
  phone: '',
  email: '',
  address: '',
  jobPosition: '',
  departmentSection: 'Bread and Donut' as DepartmentSection,
  startDate: new Date().toISOString().slice(0, 10),
  employmentStatus: 'Tetap' as EmploymentStatus,
  supervisorName: '',
  emergencyContact: '',
  notes: '',
  linkedUserId: '',
  isActive: true,
};

const PRESET_AVATARS = [
  { label: 'Tanpa Foto (Inisial)', url: '' },
  { label: 'Potret Manajer', url: GENERATED_ASSETS.avatarManager },
  { label: 'Potret Bread & Donut', url: GENERATED_ASSETS.avatarBakery },
  { label: 'Potret Hot Food', url: GENERATED_ASSETS.avatarMeat },
  { label: 'Potret Cake & Pastry', url: GENERATED_ASSETS.avatarProduce },
];

export function EmployeesModule({ user, employees, highlights, onRefresh, notify }: EmployeesProps) {
  const canManage = user.role === 'admin' || user.role === 'department_manager';
  const isAdmin = user.role === 'admin';
  const isEmployeeRole = user.role === 'employee';

  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [positionFilter, setPositionFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<
    'section_position' | 'position_rank' | 'position_az' | 'section_az' | 'name'
  >('section_position');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [groupBySection, setGroupBySection] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [viewingHighlight, setViewingHighlight] = useState<EmployeeHighlight | null>(null);
  const [deleting, setDeleting] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncingHighlights, setSyncingHighlights] = useState(false);
  const [loadingFirestore, setLoadingFirestore] = useState(false);
  const [restoringFromHighlights, setRestoringFromHighlights] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Fall back gracefully to employee records for managers if highlights haven't been synced yet
  const effectiveHighlights = useMemo<EmployeeHighlight[]>(() => {
    if (highlights.length > 0) return highlights;
    if (canManage && employees.length > 0) {
      return employees.map((emp) => {
        let birthMonth: number | undefined;
        let birthDay: number | undefined;
        if (emp.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(emp.dateOfBirth)) {
          const p = emp.dateOfBirth.split('-');
          birthMonth = Number(p[1]);
          birthDay = Number(p[2]);
        }
        return {
          id: emp.id,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          fullName: emp.fullName,
          photoUrl: emp.photoUrl || '',
          jobPosition: emp.jobPosition,
          departmentSection: emp.departmentSection,
          employmentStatus: emp.employmentStatus,
          birthMonth,
          birthDay,
          startDate: emp.startDate,
          isActive: emp.isActive,
          isDemo: emp.isDemo,
        };
      });
    }
    return [];
  }, [highlights, employees, canManage]);

  const upcomingBirthdays = useMemo(
    () => getUpcomingBirthdays(effectiveHighlights, 30),
    [effectiveHighlights],
  );
  const expiringContracts = useMemo(
    () => getExpiringContractsThisMonth(effectiveHighlights),
    [effectiveHighlights],
  );
  const needsHighlightSync = useMemo(() => {
    if (!canManage || employees.length === 0) return false;
    const hIds = new Set(highlights.map((h) => h.employeeId));
    return employees.some((e) => !hIds.has(e.id));
  }, [canManage, employees, highlights]);

  const missingFromEmployees = useMemo(() => {
    if (!canManage || highlights.length === 0) return [];
    const empIds = new Set(employees.map((e) => e.id));
    const empCodes = new Set(
      employees.map((e) => (e.employeeCode || '').trim().toLowerCase()).filter(Boolean),
    );
    const seen = new Set<string>();
    return highlights.filter((h) => {
      const code = (h.employeeCode || '').trim().toLowerCase();
      if (empIds.has(h.employeeId) || (code && empCodes.has(code))) return false;
      const dedupKey = h.employeeId || code || h.id;
      if (seen.has(dedupKey)) return false;
      seen.add(dedupKey);
      return true;
    });
  }, [canManage, employees, highlights]);

  const openFromHighlight = (h: EmployeeHighlight) => {
    const hCode = (h.employeeCode || '').toLowerCase();
    const match = employees.find(
      (e) => e.id === h.employeeId || (hCode && (e.employeeCode || '').toLowerCase() === hCode),
    );
    if (match) {
      setViewingHighlight(null);
      setViewing(match);
    } else {
      setViewing(null);
      setViewingHighlight(h);
    }
  };

  const formatTenure = (startDate?: string): string => {
    if (!startDate) return '-';
    const start = new Date(startDate.includes('T') ? startDate : `${startDate}T00:00:00`);
    if (Number.isNaN(start.getTime())) return '-';
    const now = new Date();
    let totalMonths =
      (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
    if (now.getDate() < start.getDate()) totalMonths -= 1;
    if (totalMonths < 0) return 'Belum mulai';
    if (totalMonths < 1) return 'Kurang dari 1 bulan';
    const years = Math.floor(totalMonths / 12);
    const months = totalMonths % 12;
    if (years === 0) return `${months} bulan`;
    if (months === 0) return `${years} tahun`;
    return `${years} tahun ${months} bulan`;
  };

  const formatAge = (dob?: string): string => {
    if (!dob) return '-';
    const birth = new Date(dob.includes('T') ? dob : `${dob}T00:00:00`);
    if (Number.isNaN(birth.getTime())) return '-';
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
    return age >= 0 && age <= 120 ? `${age} tahun` : '-';
  };

  const handleSyncHighlights = async () => {
    setSyncingHighlights(true);
    try {
      await syncAllEmployeeHighlights(employees);
      await onRefresh();
      notify('success', 'Sorotan ulang tahun & akhir kontrak berhasil disinkronkan untuk semua pengguna.');
    } catch {
      notify('error', 'Gagal menyinkronkan sorotan karyawan.');
    } finally {
      setSyncingHighlights(false);
    }
  };

  const handleLoadFromFirestore = async () => {
    setLoadingFirestore(true);
    try {
      const result = await fetchEmployeesFromFirestore();
      await onRefresh();
      if (result.totalEmployees === 0 && result.highlightsCount === 0) {
        notify('info', 'Belum ada dokumen karyawan di Firestore (koleksi employees masih kosong).');
      } else if (result.totalEmployees === 0 && result.highlightsCount > 0) {
        notify(
          'info',
          `Koleksi employees kosong, namun ditemukan ${result.highlightsCount} data pada sorotan karyawan. Gunakan tombol Pulihkan dari Sorotan.`,
        );
      } else if (result.productionCount === 0 && result.demoCount > 0) {
        notify(
          'info',
          `Ditemukan ${result.totalEmployees} data karyawan di Firestore (${result.demoCount} data contoh). Aktifkan Tampilkan Data Contoh di Pengaturan jika tidak muncul.`,
        );
      } else {
        notify(
          'success',
          `Berhasil memuat ${result.totalEmployees} data karyawan dari Firestore (${result.productionCount} produksi, ${result.demoCount} contoh).`,
        );
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const isPermission = rawMsg.toLowerCase().includes('permission');
      notify(
        'error',
        isPermission
          ? 'Akses membaca data karyawan di Firestore ditolak. Periksa status akun atau izin Anda.'
          : 'Gagal memuat data karyawan dari Firestore. Periksa koneksi internet lalu coba lagi.',
      );
    } finally {
      setLoadingFirestore(false);
    }
  };

  const handleRestoreFromHighlights = async () => {
    if (missingFromEmployees.length === 0) return;
    setRestoringFromHighlights(true);
    try {
      const restoredCount = await restoreMissingEmployeesFromHighlights(
        missingFromEmployees,
        employees,
        user,
      );
      await onRefresh();
      if (restoredCount > 0) {
        notify(
          'success',
          `Berhasil memulihkan ${restoredCount} data karyawan dari sorotan Firestore. Lengkapi kontak/data pribadi bila diperlukan.`,
        );
      } else {
        notify('info', 'Tidak ada data karyawan tambahan yang perlu dipulihkan.');
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      notify(
        'error',
        rawMsg || 'Gagal memulihkan data karyawan dari sorotan Firestore.',
      );
    } finally {
      setRestoringFromHighlights(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      notify('error', 'Format file tidak didukung. Gunakan foto JPG, PNG, atau WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      notify('error', 'Ukuran file maksimal 5 MB.');
      return;
    }

    setUploadingPhoto(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('File gambar tidak valid.'));
          img.onload = () => {
            const size = 240;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Gagal memproses gambar.'));
              return;
            }
            const minSide = Math.min(img.width, img.height);
            const sx = (img.width - minSide) / 2;
            const sy = (img.height - minSide) / 2;
            ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

            let quality = 0.8;
            let result = canvas.toDataURL('image/jpeg', quality);
            while (result.length > 100000 && quality > 0.35) {
              quality -= 0.1;
              result = canvas.toDataURL('image/jpeg', quality);
            }
            if (result.length > 118000) {
              reject(new Error('Ukuran foto setelah kompresi masih terlalu besar.'));
              return;
            }
            resolve(result);
          };
          img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
      });
      setForm((prev) => ({ ...prev, photoUrl: dataUrl }));
      notify('success', 'Foto berhasil diunggah. Klik simpan untuk menerapkan perubahan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const getPositionRank = (title?: string): number => {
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
  };

  const SECTION_ORDER: Record<string, number> = {
    'Food Service Management': 0,
    'Bread and Donut': 1,
    Cake: 2,
    Pastry: 3,
    'Hot Food': 4,
  };

  const positions = useMemo(
    () =>
      Array.from(new Set(employees.map((e) => e.jobPosition || '').filter(Boolean))).sort(
        (a, b) => getPositionRank(a) - getPositionRank(b) || a.localeCompare(b),
      ),
    [employees],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const dir = sortDir === 'asc' ? 1 : -1;
    const list = employees.filter((e) => {
      const sec = e.departmentSection || '';
      const pos = e.jobPosition || '';
      const name = e.fullName || '';
      const code = e.employeeCode || '';
      if (sectionFilter !== 'ALL' && sec !== sectionFilter) return false;
      if (positionFilter !== 'ALL' && pos !== positionFilter) return false;
      if (!q) return true;
      return (
        name.toLowerCase().includes(q) ||
        code.toLowerCase().includes(q) ||
        pos.toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const secA = a.departmentSection || '';
      const secB = b.departmentSection || '';
      const posA = a.jobPosition || '';
      const posB = b.jobPosition || '';
      const nameA = a.fullName || '';
      const nameB = b.fullName || '';
      const secRankA = SECTION_ORDER[secA] ?? 99;
      const secRankB = SECTION_ORDER[secB] ?? 99;
      const posRankA = getPositionRank(posA);
      const posRankB = getPositionRank(posB);
      const cmpPos = posA.localeCompare(posB, 'id');
      const cmpSec = secA.localeCompare(secB, 'id');
      const cmpName = nameA.localeCompare(nameB, 'id');

      let res = 0;
      if (sortBy === 'section_position') {
        res = secRankA - secRankB || cmpSec || posRankA - posRankB || cmpPos || cmpName;
      } else if (sortBy === 'position_rank') {
        res = posRankA - posRankB || cmpPos || secRankA - secRankB || cmpName;
      } else if (sortBy === 'position_az') {
        res = cmpPos || secRankA - secRankB || cmpName;
      } else if (sortBy === 'section_az') {
        res = cmpSec || posRankA - posRankB || cmpPos || cmpName;
      } else {
        res = cmpName;
      }
      return res * dir;
    });
  }, [employees, search, sectionFilter, positionFilter, sortBy, sortDir]);

  const showSectionGroups =
    groupBySection &&
    sectionFilter === 'ALL' &&
    (sortBy === 'section_position' || sortBy === 'section_az');

  const groupedBySection = useMemo(() => {
    if (!showSectionGroups) return [];
    const groups = new Map<string, Employee[]>();
    for (const emp of filtered) {
      const existing = groups.get(emp.departmentSection);
      if (existing) existing.push(emp);
      else groups.set(emp.departmentSection, [emp]);
    }
    return Array.from(groups.entries()).map(([section, members]) => ({ section, members }));
  }, [filtered, showSectionGroups]);

  const toggleHeaderSort = (target: 'name' | 'position_rank' | 'section_position') => {
    if (sortBy === target) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(target);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (active: boolean) => {
    if (!active) return <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-[#E5C158]" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-[#E5C158]" />
    );
  };

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      employeeCode: `FS-${String(1001 + employees.length).padStart(4, '0')}`,
    });
    setErrors({});
    setModalOpen(true);
  };

  const openEdit = (emp: Employee) => {
    setEditing(emp);
    setForm({
      employeeCode: emp.employeeCode,
      fullName: emp.fullName,
      photoUrl: emp.photoUrl || '',
      gender: emp.gender,
      dateOfBirth: emp.dateOfBirth || '',
      phone: emp.phone || '',
      email: emp.email || '',
      address: emp.address || '',
      jobPosition: emp.jobPosition,
      departmentSection: emp.departmentSection,
      startDate: emp.startDate,
      employmentStatus: emp.employmentStatus,
      supervisorName: emp.supervisorName || '',
      emergencyContact: emp.emergencyContact || '',
      notes: emp.notes || '',
      linkedUserId: emp.linkedUserId || '',
      isActive: emp.isActive,
    });
    setErrors({});
    setModalOpen(true);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.employeeCode.trim()) e.employeeCode = 'ID karyawan wajib diisi.';
    if (!form.fullName.trim()) e.fullName = 'Nama lengkap wajib diisi.';
    if (!form.jobPosition.trim()) e.jobPosition = 'Jabatan wajib diisi.';
    if (!form.startDate) e.startDate = 'Tanggal mulai wajib diisi.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = editing ? editing.id : `emp_${Date.now()}`;
      const isActive = form.employmentStatus !== 'Nonaktif' && form.isActive;
      const empPayload: Omit<Employee, 'id'> = {
        employeeCode: form.employeeCode.trim(),
        fullName: form.fullName.trim(),
        photoUrl: form.photoUrl.trim(),
        gender: form.gender,
        dateOfBirth: form.dateOfBirth,
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
        jobPosition: form.jobPosition.trim(),
        departmentSection: form.departmentSection,
        startDate: form.startDate,
        employmentStatus: form.employmentStatus,
        supervisorName: form.supervisorName.trim(),
        emergencyContact: form.emergencyContact.trim(),
        notes: form.notes.trim(),
        linkedUserId: form.linkedUserId.trim(),
        isActive,
        isDemo: editing ? editing.isDemo : false,
        ...(editing ? {} : { createdAt: now }),
        updatedAt: now,
      };
      await saveDocument('employees', id, empPayload as Record<string, unknown>, !editing);
      await syncEmployeeHighlight(id, empPayload);
      await logAudit({
        action: editing ? 'UPDATE_EMPLOYEE' : 'CREATE_EMPLOYEE',
        module: 'Manajemen Karyawan',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menambahkan'} data karyawan ${form.fullName} (${form.employeeCode}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', editing ? 'Data karyawan berhasil diperbarui.' : 'Karyawan baru berhasil ditambahkan.');
    } catch {
      notify('error', 'Gagal menyimpan data karyawan. Pastikan Anda memiliki izin yang sesuai.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('employees', deleting.id);
      await removeEmployeeHighlight(deleting.id);
      await logAudit({
        action: 'DELETE_EMPLOYEE',
        module: 'Manajemen Karyawan',
        entityId: deleting.id,
        summary: `Menghapus data karyawan ${deleting.fullName} (${deleting.employeeCode}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setDeleting(null);
      notify('success', 'Data karyawan telah dihapus.');
    } catch {
      notify('error', 'Gagal menghapus data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    exportToExcel(
      `Data_Karyawan_FoodService_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Karyawan',
      filtered.map((e) => ({
        'ID Karyawan': e.employeeCode,
        'Nama Lengkap': e.fullName,
        'Jenis Kelamin': e.gender,
        Jabatan: e.jobPosition,
        Seksi: e.departmentSection,
        'Status Kerja': e.employmentStatus,
        'Tanggal Masuk': e.startDate,
        Telepon: e.phone || '-',
        Email: e.email || '-',
        'Atasan Langsung': e.supervisorName || '-',
        'Kontak Darurat': e.emergencyContact || '-',
        'Jenis Data': e.isDemo ? 'Demo' : 'Produksi',
      })),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Karyawan"
        subtitle={`Database terpusat departemen Food Service · ${filtered.length} dari ${employees.length} karyawan`}
        action={
          <>
            <button
              type="button"
              onClick={handleLoadFromFirestore}
              disabled={loadingFirestore}
              className={btnSecondaryClass}
            >
              <Database className={`w-4 h-4 text-[#E5C158] ${loadingFirestore ? 'animate-pulse' : ''}`} />
              <span>{loadingFirestore ? 'Memuat...' : 'Muat dari Firestore'}</span>
            </button>
            {needsHighlightSync && (
              <button
                type="button"
                onClick={handleSyncHighlights}
                disabled={syncingHighlights}
                className={btnSecondaryClass}
              >
                <RefreshCw className="w-4 h-4" />
                <span>{syncingHighlights ? 'Menyinkronkan...' : 'Sinkronkan Sorotan'}</span>
              </button>
            )}
            {employees.length > 0 && (
              <button type="button" onClick={handleExport} className={btnSecondaryClass}>
                <Download className="w-4 h-4" />
                <span>Ekspor Excel</span>
              </button>
            )}
            {canManage && (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Tambah Karyawan</span>
              </button>
            )}
          </>
        }
      />

      {canManage && missingFromEmployees.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-amber-200">
              Ditemukan {missingFromEmployees.length} data karyawan di sorotan Firestore yang belum ada di daftar utama.
            </p>
            <p className="text-xs text-amber-200/75">
              Anda dapat memulihkannya kembali ke database karyawan utama tanpa menimpa data yang sudah ada.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRestoreFromHighlights}
            disabled={restoringFromHighlights}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B1120] font-semibold px-4 py-2 text-xs transition-colors shrink-0 disabled:opacity-60 cursor-pointer"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${restoringFromHighlights ? 'animate-spin' : ''}`} />
            <span>
              {restoringFromHighlights
                ? 'Memulihkan...'
                : `Pulihkan dari Sorotan (${missingFromEmployees.length})`}
            </span>
          </button>
        </div>
      )}

      {/* Visible-to-ALL Highlights: Upcoming Birthdays & Expiring Contracts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Upcoming Birthdays */}
        <section className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
                <Cake className="w-4 h-4 text-[#E5C158]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Ulang Tahun Mendatang</h3>
                <p className="text-xs text-slate-400">30 hari ke depan · terbuka untuk semua tim</p>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-[#E5C158] tabular-nums">
              {upcomingBirthdays.length} orang
            </span>
          </div>

          {upcomingBirthdays.length === 0 ? (
            <p className="text-xs text-slate-400 py-5 text-center rounded-lg bg-[#0B1120] border border-[#1F2D45]">
              Tidak ada ulang tahun karyawan dalam 30 hari ke depan.
            </p>
          ) : (
            <div className="divide-y divide-[#1F2D45] max-h-60 overflow-y-auto pr-1">
              {upcomingBirthdays.map((item) => (
                <button
                  key={item.employee.id}
                  type="button"
                  onClick={() => openFromHighlight(item.employee)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E293B]/45 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={item.employee.photoUrl} name={item.employee.fullName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 group-hover:text-[#E5C158] transition-colors truncate">
                        {item.employee.fullName}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.employee.jobPosition} · {item.employee.departmentSection}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-semibold text-slate-200 tabular-nums">
                      {formatDayMonthID(item.birthMonth, item.birthDay)}
                    </p>
                    <p
                      className={`text-[11px] font-medium ${
                        item.isToday
                          ? 'text-[#E5C158]'
                          : item.daysUntil <= 7
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {item.isToday
                        ? 'Hari ini!'
                        : item.daysUntil === 1
                          ? 'Besok'
                          : `${item.daysUntil} hari lagi`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Expiring Employment Contracts This Month */}
        <section className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <FileWarning className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Kontrak Berakhir Bulan Ini</h3>
                <p className="text-xs text-slate-400">
                  Berdasarkan tanggal mulai dari tahun sebelumnya
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-amber-400 tabular-nums">
              {expiringContracts.length} kontrak
            </span>
          </div>

          {expiringContracts.length === 0 ? (
            <p className="text-xs text-slate-400 py-5 text-center rounded-lg bg-[#0B1120] border border-[#1F2D45]">
              Tidak ada kontrak karyawan yang berakhir pada bulan ini.
            </p>
          ) : (
            <div className="divide-y divide-[#1F2D45] max-h-60 overflow-y-auto pr-1">
              {expiringContracts.map((item) => (
                <button
                  key={item.employee.id}
                  type="button"
                  onClick={() => openFromHighlight(item.employee)}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E293B]/45 px-2 -mx-2 rounded-lg transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={item.employee.photoUrl} name={item.employee.fullName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 group-hover:text-[#E5C158] transition-colors truncate">
                        {item.employee.fullName}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.employee.departmentSection} · Mulai {formatDateID(item.startDate)}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono font-semibold text-slate-200 tabular-nums">
                      {formatDateID(item.expiryDate)}
                    </p>
                    <p
                      className={`text-[11px] font-medium ${
                        item.daysRemaining < 0
                          ? 'text-rose-400'
                          : item.daysRemaining === 0
                            ? 'text-amber-400'
                            : item.daysRemaining <= 7
                              ? 'text-amber-300'
                              : 'text-sky-400'
                      }`}
                    >
                      {item.daysRemaining < 0
                        ? `Lewat ${Math.abs(item.daysRemaining)} hari`
                        : item.daysRemaining === 0
                          ? 'Berakhir hari ini'
                          : `${item.daysRemaining} hari lagi`}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Filters & Sorting */}
      <div className="space-y-2.5">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, ID karyawan, jabatan, atau email..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className={`${inputClass} md:w-52`}
            aria-label="Filter seksi"
          >
            <option value="ALL">Semua Seksi</option>
            {ALL_SECTIONS.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>
          <select
            value={positionFilter}
            onChange={(e) => setPositionFilter(e.target.value)}
            className={`${inputClass} md:w-52`}
            aria-label="Filter jabatan"
          >
            <option value="ALL">Semua Jabatan</option>
            {positions.map((pos) => (
              <option key={pos} value={pos}>
                {pos}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Urutkan:</span>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as typeof sortBy);
                setSortDir('asc');
              }}
              className={`${inputClass} w-auto py-1.5 text-xs`}
              aria-label="Urutkan daftar karyawan"
            >
              <option value="section_position">Seksi &amp; Jabatan (Hierarki)</option>
              <option value="position_rank">Jabatan (Manager → Staff)</option>
              <option value="position_az">Jabatan (A–Z)</option>
              <option value="section_az">Seksi (A–Z)</option>
              <option value="name">Nama (A–Z)</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] hover:bg-[#1E293B] border border-[#293548] px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
              title="Balik urutan"
            >
              {sortDir === 'asc' ? (
                <>
                  <ArrowUp className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Menaik</span>
                </>
              ) : (
                <>
                  <ArrowDown className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Menurun</span>
                </>
              )}
            </button>
          </div>

          {(sortBy === 'section_position' || sortBy === 'section_az') && sectionFilter === 'ALL' && (
            <button
              type="button"
              onClick={() => setGroupBySection((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                groupBySection
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#E5C158]'
                  : 'bg-[#111827] border-[#293548] text-slate-300 hover:bg-[#1E293B]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Kelompokkan per Seksi</span>
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Tidak Ada Data Karyawan"
          description={
            employees.length === 0
              ? 'Belum ada data karyawan yang tersimpan.'
              : 'Tidak ada karyawan yang cocok dengan filter pencarian Anda.'
          }
          action={
            employees.length === 0 ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadFromFirestore}
                  disabled={loadingFirestore}
                  className={btnSecondaryClass}
                >
                  <Database className={`w-4 h-4 text-[#E5C158] ${loadingFirestore ? 'animate-pulse' : ''}`} />
                  <span>{loadingFirestore ? 'Memuat...' : 'Muat dari Firestore'}</span>
                </button>
                {canManage && missingFromEmployees.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreFromHighlights}
                    disabled={restoringFromHighlights}
                    className={btnSecondaryClass}
                  >
                    <RotateCcw className="w-4 h-4 text-amber-400" />
                    <span>
                      {restoringFromHighlights
                        ? 'Memulihkan...'
                        : `Pulihkan (${missingFromEmployees.length})`}
                    </span>
                  </button>
                )}
                {canManage && (
                  <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                    <Plus className="w-4 h-4" />
                    <span>Tambah Karyawan</span>
                  </button>
                )}
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] text-xs font-medium text-slate-400 bg-[#0F172A]">
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleHeaderSort('name')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-100 cursor-pointer"
                    >
                      <span>Karyawan</span>
                      {renderSortIcon(sortBy === 'name')}
                    </button>
                  </th>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleHeaderSort('position_rank')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-100 cursor-pointer"
                    >
                      <span>Jabatan</span>
                      {renderSortIcon(sortBy === 'position_rank' || sortBy === 'position_az')}
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleHeaderSort('section_position')}
                      className="inline-flex items-center gap-1.5 hover:text-slate-100 cursor-pointer"
                    >
                      <span>Seksi</span>
                      {renderSortIcon(sortBy === 'section_position' || sortBy === 'section_az')}
                    </button>
                  </th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Kontak</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {(showSectionGroups
                  ? groupedBySection
                  : [{ section: '', members: filtered }]
                ).map((group) => (
                  <React.Fragment key={group.section || '__all'}>
                    {showSectionGroups && (
                      <tr className="bg-[#0B1120]/90">
                        <td
                          colSpan={7}
                          className="py-2 px-4 border-y border-[#1F2D45]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                              {group.section}
                            </span>
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {group.members.length} karyawan
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    {group.members.map((emp) => (
                      <tr key={emp.id} className="hover:bg-[#1E293B]/45">
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setViewingHighlight(null);
                              setViewing(emp);
                            }}
                            className="flex items-center gap-3 min-w-[200px] text-left group cursor-pointer"
                            title="Klik untuk melihat detail karyawan"
                          >
                            <Avatar src={emp.photoUrl} name={emp.fullName} size="sm" />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-100 group-hover:text-[#E5C158] group-hover:underline underline-offset-2 truncate">
                                {emp.fullName}
                                {emp.isDemo && (
                                  <span className="ml-2 text-[10px] text-amber-400/90 font-normal no-underline">
                                    Contoh
                                  </span>
                                )}
                              </p>
                              <p className="text-xs text-slate-400 truncate">{emp.gender}</p>
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                          {emp.employeeCode}
                        </td>
                        <td className="py-3 px-4 text-slate-200 whitespace-nowrap">{emp.jobPosition}</td>
                        <td className="py-3 px-4 text-slate-300 whitespace-nowrap">{emp.departmentSection}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${
                              emp.isActive ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {emp.employmentStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400 tabular-nums whitespace-nowrap">
                          {emp.phone || emp.email || '-'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setViewingHighlight(null);
                                setViewing(emp);
                              }}
                              title="Lihat detail karyawan"
                              className="p-1.5 rounded-md text-slate-400 hover:text-sky-400 hover:bg-[#1E293B] cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openEdit(emp)}
                                title="Ubah data"
                                className="p-1.5 rounded-md text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => setDeleting(emp)}
                                title="Hapus"
                                className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail Profile Modal (Full Record or Non-PII Highlight Summary) */}
      <Modal
        open={Boolean(viewing || viewingHighlight)}
        onClose={() => {
          setViewing(null);
          setViewingHighlight(null);
        }}
        title="Detail Informasi Karyawan"
        subtitle={
          viewing
            ? `${viewing.employeeCode} · ${viewing.departmentSection}`
            : viewingHighlight
              ? `${viewingHighlight.employeeCode} · ${viewingHighlight.departmentSection}`
              : ''
        }
        maxWidth="max-w-2xl"
      >
        {viewing ? (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b border-[#1F2D45]">
              <Avatar src={viewing.photoUrl} name={viewing.fullName} size="xl" />
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-xl font-semibold text-slate-100">{viewing.fullName}</h4>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                      viewing.isActive
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    }`}
                  >
                    {viewing.isActive ? 'Aktif' : 'Nonaktif'}
                  </span>
                  {viewing.isDemo && (
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      Data Contoh
                    </span>
                  )}
                </div>
                <p className="text-sm font-medium text-[#E5C158]">{viewing.jobPosition}</p>
                <p className="text-xs text-slate-400">
                  {viewing.departmentSection} · {viewing.employmentStatus} · Masa kerja{' '}
                  {formatTenure(viewing.startDate)}
                </p>
              </div>
            </div>

            {/* Structured Detailed Information Table */}
            <div className="rounded-xl border border-[#1F2D45] overflow-hidden">
              <div className="px-4 py-2 bg-[#0F172A] border-b border-[#1F2D45] text-[11px] font-semibold uppercase tracking-wider text-[#E5C158]">
                Informasi Kepegawaian
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#1F2D45] bg-[#0B1120]/50">
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400 w-44">ID Karyawan</th>
                    <td className="py-2.5 px-4 text-slate-100 font-mono tabular-nums">{viewing.employeeCode}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Jabatan</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.jobPosition}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Seksi / Departemen</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.departmentSection}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Status Kepegawaian</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.employmentStatus}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Tanggal Mulai Kerja</th>
                    <td className="py-2.5 px-4 text-slate-100 tabular-nums">{formatDateID(viewing.startDate)}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Masa Kerja</th>
                    <td className="py-2.5 px-4 text-slate-100">{formatTenure(viewing.startDate)}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Atasan Langsung</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.supervisorName || '-'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="rounded-xl border border-[#1F2D45] overflow-hidden">
              <div className="px-4 py-2 bg-[#0F172A] border-b border-[#1F2D45] text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                Data Pribadi &amp; Kontak
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#1F2D45] bg-[#0B1120]/50">
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400 w-44">Jenis Kelamin</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.gender}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Tanggal Lahir / Usia</th>
                    <td className="py-2.5 px-4 text-slate-100">
                      {viewing.dateOfBirth
                        ? `${formatDateID(viewing.dateOfBirth)} (${formatAge(viewing.dateOfBirth)})`
                        : '-'}
                    </td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Nomor Telepon</th>
                    <td className="py-2.5 px-4 text-slate-100 font-mono tabular-nums">{viewing.phone || '-'}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Email</th>
                    <td className="py-2.5 px-4 text-slate-100 break-all">{viewing.email || '-'}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Alamat Rumah</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.address || '-'}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Kontak Darurat</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewing.emergencyContact || '-'}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400 align-top">Catatan Tambahan</th>
                    <td className="py-2.5 px-4 text-slate-300 leading-relaxed">{viewing.notes || '-'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewing;
                    setViewing(null);
                    openEdit(target);
                  }}
                  className={btnSecondaryClass}
                >
                  <Pencil className="w-4 h-4 text-[#E5C158]" />
                  <span>Ubah Data</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewing(null)}
                className={btnPrimaryClass}
              >
                Tutup
              </button>
            </div>
          </div>
        ) : viewingHighlight ? (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b border-[#1F2D45]">
              <Avatar src={viewingHighlight.photoUrl} name={viewingHighlight.fullName} size="xl" />
              <div className="space-y-1">
                <h4 className="text-xl font-semibold text-slate-100">{viewingHighlight.fullName}</h4>
                <p className="text-sm font-medium text-[#E5C158]">{viewingHighlight.jobPosition}</p>
                <p className="text-xs text-slate-400">
                  {viewingHighlight.departmentSection} · {viewingHighlight.employmentStatus}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#1F2D45] overflow-hidden">
              <div className="px-4 py-2 bg-[#0F172A] border-b border-[#1F2D45] text-[11px] font-semibold uppercase tracking-wider text-[#E5C158]">
                Ringkasan Informasi Karyawan
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#1F2D45] bg-[#0B1120]/50">
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400 w-44">ID Karyawan</th>
                    <td className="py-2.5 px-4 text-slate-100 font-mono tabular-nums">{viewingHighlight.employeeCode}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Jabatan</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewingHighlight.jobPosition}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Seksi / Departemen</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewingHighlight.departmentSection}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Status Kepegawaian</th>
                    <td className="py-2.5 px-4 text-slate-100">{viewingHighlight.employmentStatus}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Tanggal Mulai Kerja</th>
                    <td className="py-2.5 px-4 text-slate-100 tabular-nums">{formatDateID(viewingHighlight.startDate)}</td>
                  </tr>
                  <tr>
                    <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Masa Kerja</th>
                    <td className="py-2.5 px-4 text-slate-100">{formatTenure(viewingHighlight.startDate)}</td>
                  </tr>
                  {viewingHighlight.birthMonth && viewingHighlight.birthDay && (
                    <tr>
                      <th className="py-2.5 px-4 text-left text-xs font-medium text-slate-400">Ulang Tahun</th>
                      <td className="py-2.5 px-4 text-slate-100">
                        {formatDayMonthID(viewingHighlight.birthMonth, viewingHighlight.birthDay)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <p className="text-[11px] text-slate-400">
              Untuk menjaga privasi karyawan, kontak pribadi dan alamat hanya dapat dilihat oleh pemilik profil dan manajemen yang berwenang.
            </p>

            <div className="flex justify-end pt-2 border-t border-[#1F2D45]">
              <button
                type="button"
                onClick={() => setViewingHighlight(null)}
                className={btnPrimaryClass}
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Create/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Ubah Data Karyawan' : 'Tambah Karyawan Baru'}
        subtitle="Lengkapi informasi personal, posisi kerja, dan kontak darurat."
        maxWidth="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <Avatar src={form.photoUrl} name={form.fullName || 'Karyawan'} size="lg" />
              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-xs font-medium text-slate-300">Foto Profil Karyawan</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E293B] hover:bg-[#293548] border border-[#293548] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span>{uploadingPhoto ? 'Memproses...' : 'Unggah dari File'}</span>
                  </button>
                  {form.photoUrl && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, photoUrl: '' })}
                      className="inline-flex items-center gap-1 rounded-lg bg-transparent hover:bg-rose-500/10 border border-[#293548] hover:border-rose-500/30 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Format JPG, PNG, atau WebP (maks. 5 MB). Otomatis dipotong &amp; dioptimalkan.
                </p>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#1F2D45]">
              <InputField label="Atau Pilih Preset Foto">
                <select
                  value={PRESET_AVATARS.some((a) => a.url === form.photoUrl) ? form.photoUrl : '__custom'}
                  onChange={(e) => {
                    if (e.target.value !== '__custom') {
                      setForm({ ...form, photoUrl: e.target.value });
                    }
                  }}
                  className={inputClass}
                >
                  {PRESET_AVATARS.map((a) => (
                    <option key={a.label} value={a.url}>
                      {a.label}
                    </option>
                  ))}
                  {!PRESET_AVATARS.some((a) => a.url === form.photoUrl) && (
                    <option value="__custom">
                      {form.photoUrl.startsWith('data:image/') ? 'Foto Unggahan Pribadi' : 'URL Kustom'}
                    </option>
                  )}
                </select>
              </InputField>
              <InputField label="Atau URL Foto (HTTPS)">
                <input
                  type="text"
                  value={form.photoUrl.startsWith('data:image/') ? '' : form.photoUrl}
                  onChange={(e) => setForm({ ...form, photoUrl: e.target.value })}
                  placeholder={
                    form.photoUrl.startsWith('data:image/')
                      ? 'Menggunakan foto unggahan pribadi'
                      : 'https://...'
                  }
                  className={inputClass}
                />
              </InputField>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="ID Karyawan *" error={errors.employeeCode}>
              <input
                type="text"
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Nama Lengkap *" error={errors.fullName}>
              <input
                type="text"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Jenis Kelamin">
              <select
                value={form.gender}
                onChange={(e) =>
                  setForm({ ...form, gender: e.target.value as 'Laki-laki' | 'Perempuan' })
                }
                className={inputClass}
              >
                <option value="Laki-laki">Laki-laki</option>
                <option value="Perempuan">Perempuan</option>
              </select>
            </InputField>
            <InputField label="Tanggal Lahir">
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Jabatan *" error={errors.jobPosition}>
              <input
                type="text"
                value={form.jobPosition}
                onChange={(e) => setForm({ ...form, jobPosition: e.target.value })}
                placeholder="Contoh: Pastry Supervisor"
                className={inputClass}
              />
            </InputField>
            <InputField label="Seksi Departemen">
              <select
                value={form.departmentSection}
                onChange={(e) =>
                  setForm({ ...form, departmentSection: e.target.value as DepartmentSection })
                }
                className={inputClass}
              >
                {ALL_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Tanggal Mulai Kerja *" error={errors.startDate}>
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Status Kepegawaian">
              <select
                value={form.employmentStatus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    employmentStatus: e.target.value as EmploymentStatus,
                    isActive: e.target.value !== 'Nonaktif',
                  })
                }
                className={inputClass}
              >
                <option value="Tetap">Tetap</option>
                <option value="Kontrak">Kontrak</option>
                <option value="Harian">Harian</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </InputField>
            <InputField label="Nomor Telepon">
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="0812-xxxx-xxxx"
                className={inputClass}
              />
            </InputField>
            <InputField label="Email">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Atasan Langsung">
              <input
                type="text"
                value={form.supervisorName}
                onChange={(e) => setForm({ ...form, supervisorName: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Kontak Darurat">
              <input
                type="text"
                value={form.emergencyContact}
                onChange={(e) => setForm({ ...form, emergencyContact: e.target.value })}
                placeholder="Nama & nomor telepon"
                className={inputClass}
              />
            </InputField>
          </div>
          <InputField label="Alamat Rumah">
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputClass}
            />
          </InputField>
          <InputField label="Catatan Tambahan">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputClass}
            />
          </InputField>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#1F2D45]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className={btnSecondaryClass}
            >
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Tambah Karyawan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Data Karyawan"
        message={`Apakah Anda yakin ingin menghapus data ${deleting?.fullName} (${deleting?.employeeCode}) secara permanen?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
