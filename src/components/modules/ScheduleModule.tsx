import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Plus,
  Download,
  Upload,
  FileSpreadsheet,
  Printer,
  ChevronLeft,
  ChevronRight,
  Trash2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  ALL_SECTIONS,
  SHIFT_DISPLAY_ID,
  SHIFT_LABELS_ID,
  SHIFT_OPTIONS,
  SHIFT_SHORT_ID,
  SHIFT_STYLES,
  SHIFT_TASK_OPTIONS,
  SHIFT_TASK_SHORT,
  SHIFT_TASK_STYLES,
  type Employee,
  type ShiftCategory,
  type ShiftTask,
  type UserAccount,
  type WorkSchedule,
} from '../../types';
import {
  SECTION_ORDER,
  downloadScheduleTemplate,
  exportToExcel,
  getPositionRank,
  normalizeExcelDate,
  normalizeShiftValue,
  todayISO,
} from '../../utils/format';
import { batchUpsertSchedules, logAudit, removeDocument, saveDocument } from '../../lib/firestoreService';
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

interface ScheduleProps {
  user: UserAccount;
  schedules: WorkSchedule[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ScheduleModule({ user, schedules, employees, onRefresh, notify }: ScheduleProps) {
  const canEdit =
    user.role === 'admin' || user.role === 'department_manager' || user.role === 'supervisor';

  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = useState<string>(todayISO());
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [employeeFilter, setEmployeeFilter] = useState<string>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WorkSchedule | null>(null);
  const [deleting, setDeleting] = useState<WorkSchedule | null>(null);
  const [saving, setSaving] = useState(false);

  // Excel import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importOverwrite, setImportOverwrite] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importRows, setImportRows] = useState<
    Array<{
      rowNum: number;
      date: string;
      employeeCode: string;
      employeeName: string;
      employee?: Employee;
      shift: ShiftCategory | null;
      notes: string;
      existingId?: string;
      error?: string;
    }>
  >([]);

  const [form, setForm] = useState({
    employeeId: '',
    date: todayISO(),
    shift: 'Morning Shift' as ShiftCategory,
    shiftTask: '' as ShiftTask | '',
    notes: '',
  });

  // Build visible date columns
  const dates = useMemo(() => {
    const base = new Date(`${anchorDate}T00:00:00`);
    if (viewMode === 'week') {
      const day = base.getDay();
      const diff = day === 0 ? -6 : 1 - day; // start Monday
      const start = new Date(base);
      start.setDate(base.getDate() + diff);
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
          d.getDate(),
        ).padStart(2, '0')}`;
      });
    }
    const y = base.getFullYear();
    const m = base.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      return `${y}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
    });
  }, [anchorDate, viewMode]);

  const assignableEmployees = useMemo(() => {
    const base =
      user.role === 'supervisor'
        ? employees.filter((e) => e.departmentSection === user.departmentSection)
        : employees;
    return [...base].sort((a, b) => (a.fullName || '').localeCompare(b.fullName || '', 'id'));
  }, [employees, user.role, user.departmentSection]);

  const shiftRange = (dir: -1 | 1) => {
    const d = new Date(`${anchorDate}T00:00:00`);
    if (viewMode === 'week') {
      d.setDate(d.getDate() + dir * 7);
    } else {
      d.setDate(1);
      d.setMonth(d.getMonth() + dir);
    }
    setAnchorDate(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate(),
      ).padStart(2, '0')}`,
    );
  };

  const visibleEmployees = useMemo(() => {
    const map = new Map<string, { id: string; name: string; section: string; position: string }>();
    employees
      .filter((e) => e.isActive)
      .forEach((e) =>
        map.set(e.id, {
          id: e.id,
          name: e.fullName || 'Tanpa Nama',
          section: e.departmentSection || 'Bread and Donut',
          position: e.jobPosition || '',
        }),
      );
    schedules.forEach((s) => {
      if (s.employeeId && !map.has(s.employeeId)) {
        map.set(s.employeeId, {
          id: s.employeeId,
          name: s.employeeName || 'Tanpa Nama',
          section: s.departmentSection || 'Bread and Donut',
          position: '',
        });
      }
    });
    return Array.from(map.values())
      .filter((e) => (sectionFilter === 'ALL' ? true : e.section === sectionFilter))
      .filter((e) => (employeeFilter === 'ALL' ? true : e.id === employeeFilter))
      .sort((a, b) => {
        const secA = SECTION_ORDER[a.section] ?? 99;
        const secB = SECTION_ORDER[b.section] ?? 99;
        if (secA !== secB) return secA - secB;
        const cmpSec = (a.section || '').localeCompare(b.section || '', 'id');
        if (cmpSec !== 0) return cmpSec;
        const rankA = getPositionRank(a.position);
        const rankB = getPositionRank(b.position);
        if (rankA !== rankB) return rankA - rankB;
        const cmpPos = (a.position || '').localeCompare(b.position || '', 'id');
        if (cmpPos !== 0) return cmpPos;
        return (a.name || '').localeCompare(b.name || '', 'id');
      });
  }, [employees, schedules, sectionFilter, employeeFilter]);

  const groupedVisibleEmployees = useMemo(() => {
    const groups = new Map<string, typeof visibleEmployees>();
    for (const emp of visibleEmployees) {
      const existing = groups.get(emp.section);
      if (existing) existing.push(emp);
      else groups.set(emp.section, [emp]);
    }
    return Array.from(groups.entries());
  }, [visibleEmployees]);

  const scheduleMap = useMemo(() => {
    const m = new Map<string, WorkSchedule>();
    schedules.forEach((s) => m.set(`${s.employeeId}_${s.date}`, s));
    return m;
  }, [schedules]);

  const taskScheduleMap = useMemo(() => {
    const m = new Map<string, WorkSchedule[]>();
    schedules.forEach((s) => {
      if (!s.shiftTask) return;
      if (sectionFilter !== 'ALL' && s.departmentSection !== sectionFilter) return;
      if (employeeFilter !== 'ALL' && s.employeeId !== employeeFilter) return;
      const key = `${s.shiftTask}_${s.date}`;
      const existing = m.get(key);
      if (existing) existing.push(s);
      else m.set(key, [s]);
    });
    m.forEach((list) =>
      list.sort((a, b) => (a.employeeName || '').localeCompare(b.employeeName || '', 'id')),
    );
    return m;
  }, [schedules, sectionFilter, employeeFilter]);

  const toSafeDocSegment = (raw: string, maxLen: number) =>
    (raw || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen) || 'item';

  const toSafeShiftTask = (val?: string | null): ShiftTask | '' =>
    val && (SHIFT_TASK_OPTIONS as readonly string[]).includes(val) ? (val as ShiftTask) : '';

  const formatScheduleSaveError = (err: unknown, fallback: string): string => {
    const raw = err instanceof Error ? err.message : '';
    if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
      return `${fallback} Akses ditolak oleh aturan keamanan Firestore.`;
    }
    return fallback;
  };

  const openAssign = (empId?: string, dateStr?: string, presetTask?: ShiftTask | '') => {
    const existing = empId && dateStr ? scheduleMap.get(`${empId}_${dateStr}`) : undefined;
    const validExistingShift =
      existing && SHIFT_OPTIONS.includes(existing.shift) ? existing.shift : 'Morning Shift';
    setEditing(existing || null);
    setForm({
      employeeId: empId || assignableEmployees[0]?.id || '',
      date: dateStr || todayISO(),
      shift: validExistingShift,
      shiftTask: toSafeShiftTask(existing?.shiftTask) || presetTask || '',
      notes: existing?.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === form.employeeId);
    if (!emp) {
      notify('error', 'Pilih karyawan terlebih dahulu.');
      return;
    }
    if (user.role === 'supervisor' && emp.departmentSection !== user.departmentSection) {
      notify('error', `Supervisor hanya dapat mengatur jadwal seksi ${user.departmentSection}.`);
      return;
    }

    // If creating from the Task Shift grid for an employee who already has a shift on this date,
    // update that existing record smoothly instead of blocking with a duplicate error.
    const existingSameDay = schedules.find(
      (s) => s.employeeId === form.employeeId && s.date === form.date,
    );
    const target = editing || existingSameDay || null;
    const validCreatedByUid =
      target?.createdByUid && /^[a-zA-Z0-9_-]{1,128}$/.test(target.createdByUid)
        ? target.createdByUid
        : user.uid;

    setSaving(true);
    try {
      const safeDate = toSafeDocSegment(form.date, 20);
      const safeEmpId = toSafeDocSegment(emp.id, 64);
      const id =
        target?.id && /^[a-zA-Z0-9_-]{1,128}$/.test(target.id)
          ? target.id
          : `sch_${safeDate}_${safeEmpId}`;
      const isCreate = !target || id !== target.id;
      await saveDocument(
        'workSchedules',
        id,
        {
          employeeId: emp.id.slice(0, 128),
          employeeName: (emp.fullName || 'Tanpa Nama').slice(0, 120),
          linkedUserId: (emp.linkedUserId || '').slice(0, 128),
          departmentSection: emp.departmentSection,
          date: form.date,
          shift: form.shift,
          shiftTask: toSafeShiftTask(form.shiftTask),
          notes: form.notes.trim().slice(0, 300),
          createdByUid: validCreatedByUid,
          isDemo: target ? target.isDemo === true : false,
        },
        isCreate,
      );
      await logAudit({
        action: target ? 'UPDATE_SCHEDULE' : 'CREATE_SCHEDULE',
        module: 'Jadwal Kerja',
        entityId: id,
        summary: `Menetapkan ${SHIFT_DISPLAY_ID[form.shift]}${form.shiftTask ? ` · Tugas: ${form.shiftTask}` : ''} untuk ${emp.fullName} pada ${form.date}.`.slice(0, 500),
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Jadwal kerja berhasil disimpan.');
    } catch (err) {
      notify('error', formatScheduleSaveError(err, 'Gagal menyimpan jadwal kerja.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('workSchedules', deleting.id);
      await onRefresh();
      setDeleting(null);
      notify('success', 'Jadwal berhasil dihapus.');
    } catch (err) {
      notify('error', formatScheduleSaveError(err, 'Gagal menghapus jadwal.'));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    exportToExcel(
      `Jadwal_Kerja_${viewMode}_${anchorDate}.xlsx`,
      'Jadwal Kerja',
      schedules
        .filter((s) => dates.includes(s.date))
        .map((s) => ({
          Tanggal: s.date,
          Karyawan: s.employeeName,
          Seksi: s.departmentSection,
          Kode: SHIFT_SHORT_ID[s.shift] || s.shift,
          Shift: SHIFT_LABELS_ID[s.shift] || s.shift,
          'Tugas Shift': s.shiftTask || '-',
          Catatan: s.notes || '-',
        })),
    );
  };

  const handleDownloadTemplate = async () => {
    const scopedEmps =
      user.role === 'supervisor'
        ? employees.filter((e) => e.departmentSection === user.departmentSection)
        : employees;
    try {
      await downloadScheduleTemplate({
        employees: scopedEmps,
        dates,
        viewMode,
        schedules,
        sectionFilter,
      });
      notify(
        'info',
        `Template Excel (${viewMode === 'week' ? 'Mingguan' : 'Bulanan'}) berhasil diunduh sesuai tampilan aplikasi.`,
      );
    } catch {
      notify('error', 'Gagal membuat template Excel jadwal kerja.');
    }
  };

  const pickField = (row: Record<string, unknown>, keys: string[]): unknown => {
    const normalizedKeys = Object.keys(row).map((k) => ({
      raw: k,
      clean: k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
    }));
    for (const candidate of keys) {
      const hit = normalizedKeys.find((n) => n.clean === candidate || n.clean.includes(candidate));
      if (hit) return row[hit.raw];
    }
    return undefined;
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
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', raw: true });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        notify('error', 'File Excel tidak memiliki sheet yang dapat dibaca.');
        return;
      }
      const ws = workbook.Sheets[firstSheetName];

      const byCode = new Map<string, Employee>();
      const byName = new Map<string, Employee>();
      employees.forEach((emp) => {
        byCode.set(emp.employeeCode.trim().toLowerCase(), emp);
        byName.set(emp.fullName.trim().toLowerCase(), emp);
      });

      const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        raw: true,
      });

      // Auto-detect matrix calendar layout (same layout as the app)
      let matrixHeaderIdx = -1;
      let idColIdx = -1;
      let nameColIdx = -1;
      for (let r = 0; r < Math.min(rawMatrix.length, 15); r++) {
        const row = rawMatrix[r] || [];
        const cleaned = row.map((cell) =>
          String(cell ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
        );
        const foundId = cleaned.findIndex(
          (c) => c === 'id karyawan' || c === 'kode karyawan' || c === 'employee code' || c === 'nik',
        );
        const foundName = cleaned.findIndex(
          (c) => c === 'nama karyawan' || c === 'employee name' || c === 'karyawan' || c === 'nama',
        );
        if (foundId !== -1 || foundName !== -1) {
          // Check if this row or the next row has >= 2 valid date columns
          const nextRow = rawMatrix[r + 1] || [];
          const dateHits = Math.max(
            row.filter((cell, ci) => ci !== foundId && ci !== foundName && normalizeExcelDate(cell)).length,
            nextRow.filter((cell, ci) => ci !== foundId && ci !== foundName && normalizeExcelDate(cell)).length,
          );
          if (dateHits >= 1) {
            matrixHeaderIdx = r;
            idColIdx = foundId;
            nameColIdx = foundName;
            break;
          }
        }
      }

      const seenInFile = new Set<string>();
      const parsed: Array<{
        rowNum: number;
        date: string;
        employeeCode: string;
        employeeName: string;
        employee?: Employee;
        shift: ShiftCategory | null;
        notes: string;
        existingId?: string;
        error?: string;
      }> = [];

      if (matrixHeaderIdx !== -1) {
        const headerRow = rawMatrix[matrixHeaderIdx] || [];
        const subHeaderRow = rawMatrix[matrixHeaderIdx + 1] || [];
        const useSubHeaderForDates =
          subHeaderRow.filter((c) => Boolean(normalizeExcelDate(c))).length >=
          headerRow.filter((c) => Boolean(normalizeExcelDate(c))).length;
        const dateRow = useSubHeaderForDates ? subHeaderRow : headerRow;
        const dataStartIdx = useSubHeaderForDates ? matrixHeaderIdx + 2 : matrixHeaderIdx + 1;

        const dateCols: Array<{ colIdx: number; date: string }> = [];
        dateRow.forEach((cell, ci) => {
          if (ci === idColIdx || ci === nameColIdx) return;
          const iso = normalizeExcelDate(cell);
          if (iso) dateCols.push({ colIdx: ci, date: iso });
        });

        for (let r = dataStartIdx; r < rawMatrix.length; r++) {
          const row = rawMatrix[r] || [];
          const rawCode = idColIdx !== -1 ? String(row[idColIdx] ?? '').trim() : '';
          const rawName = nameColIdx !== -1 ? String(row[nameColIdx] ?? '').trim() : '';
          const rowLabel = `${rawCode} ${rawName}`.trim().toLowerCase();

          // Stop at the summary section so auto-COUNTIF rows (including new shifts) are never imported
          if (rowLabel.includes('ringkasan jumlah')) break;
          // Skip blank rows, summary rows, and section divider rows
          if (!rawCode && !rawName) continue;
          if (rowLabel.startsWith('total ')) continue;
          // Section divider row (merged label across row, no shift cells or matches section name)
          const hasOnlyLabel =
            (rawCode && !rawName && dateCols.every((dc) => String(row[dc.colIdx] ?? '').trim() === '')) ||
            (SECTION_ORDER[rawCode.replace(/\s*\(\d+\s*karyawan\)\s*$/i, '').trim()] !== undefined && !rawName);
          if (hasOnlyLabel) continue;

          const emp =
            (rawCode ? byCode.get(rawCode.toLowerCase()) : undefined) ||
            (rawName ? byName.get(rawName.toLowerCase()) : undefined);

          // Check if row has any non-empty shift cells at all
          const filledCols = dateCols.filter((dc) => {
            const v = String(row[dc.colIdx] ?? '').trim();
            return v !== '' && v !== '-';
          });
          if (filledCols.length === 0) continue;

          filledCols.forEach((dc) => {
            const rawShift = row[dc.colIdx];
            const normShift = normalizeShiftValue(rawShift);
            let error: string | undefined;
            if (!emp) {
              error = `Karyawan "${rawCode || rawName || '-'}" tidak ditemukan.`;
            } else if (user.role === 'supervisor' && emp.departmentSection !== user.departmentSection) {
              error = `Di luar seksi Anda (${user.departmentSection}).`;
            } else if (!normShift) {
              error = `Shift "${String(rawShift || '-')}" tidak dikenali (gunakan P, M, S, 1 RTE, 2 RTE, 1 BAKE, M BAKE, 2 BAKE, OP, DUTY 1, DUTY 2, CL, M CNS, MCU, O, AL).`;
            } else {
              const dupKey = `${emp.id}_${dc.date}`;
              if (seenInFile.has(dupKey)) {
                error = 'Duplikat karyawan & tanggal di dalam file.';
              } else {
                seenInFile.add(dupKey);
              }
            }
            const existing = emp ? scheduleMap.get(`${emp.id}_${dc.date}`) : undefined;
            parsed.push({
              rowNum: r + 1,
              date: dc.date,
              employeeCode: rawCode || emp?.employeeCode || '-',
              employeeName: emp?.fullName || rawName || '-',
              employee: emp,
              shift: normShift,
              notes: existing?.notes || '',
              existingId: existing?.id,
              error,
            });
          });
        }

        if (parsed.length === 0) {
          notify('error', 'Tidak ada sel shift yang terisi di file Excel. Isi kode P, M, S, 1 RTE, 2 RTE, 1 BAKE, M BAKE, 2 BAKE, OP, DUTY 1, DUTY 2, CL, M CNS, MCU, O, atau AL pada kolom tanggal.');
          return;
        }
      } else {
        // Fallback: legacy flat vertical row format
        const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: true });
        if (jsonRows.length === 0) {
          notify('error', 'File Excel kosong. Gunakan template yang tersedia dan isi minimal 1 baris.');
          return;
        }

        jsonRows.forEach((row, idx) => {
          const rawDate = pickField(row, ['tanggal yyyy mm dd', 'tanggal', 'date', 'tgl']);
          const rawCode = String(pickField(row, ['id karyawan', 'kode karyawan', 'kode', 'employee code', 'nik', 'id']) ?? '').trim();
          const rawName = String(pickField(row, ['nama karyawan', 'employee name', 'nama', 'karyawan']) ?? '').trim();
          const rawShift = pickField(row, ['shift', 'jadwal', 'jam kerja']);
          const rawNotes = String(pickField(row, ['catatan', 'notes', 'keterangan']) ?? '').trim();

          const normDate = normalizeExcelDate(rawDate);
          const normShift = normalizeShiftValue(rawShift);
          const emp =
            (rawCode ? byCode.get(rawCode.toLowerCase()) : undefined) ||
            (rawName ? byName.get(rawName.toLowerCase()) : undefined);

          let error: string | undefined;
          if (!normDate) {
            error = 'Tanggal tidak valid (gunakan YYYY-MM-DD).';
          } else if (!emp) {
            error = `Karyawan "${rawCode || rawName || '-'}" tidak ditemukan.`;
          } else if (user.role === 'supervisor' && emp.departmentSection !== user.departmentSection) {
            error = `Di luar seksi Anda (${user.departmentSection}).`;
          } else if (!normShift) {
            error = `Shift "${String(rawShift || '-')}" tidak dikenali.`;
          } else {
            const dupKey = `${emp.id}_${normDate}`;
            if (seenInFile.has(dupKey)) {
              error = 'Duplikat karyawan & tanggal di dalam file.';
            } else {
              seenInFile.add(dupKey);
            }
          }

          const existing = emp && normDate ? scheduleMap.get(`${emp.id}_${normDate}`) : undefined;
          parsed.push({
            rowNum: idx + 2,
            date: normDate || String(rawDate || '-'),
            employeeCode: rawCode || emp?.employeeCode || '-',
            employeeName: emp?.fullName || rawName || '-',
            employee: emp,
            shift: normShift,
            notes: rawNotes.slice(0, 280),
            existingId: existing?.id,
            error,
          });
        });
      }

      setImportFileName(file.name);
      setImportRows(parsed);
      setImportModalOpen(true);
    } catch {
      notify('error', 'Gagal membaca file Excel. Pastikan file tidak rusak dan sesuai template.');
    }
  };

  const importSummary = useMemo(() => {
    const valid = importRows.filter((r) => !r.error && r.employee && r.shift);
    const toCreate = valid.filter((r) => !r.existingId);
    const toUpdate = valid.filter((r) => Boolean(r.existingId));
    const errors = importRows.filter((r) => Boolean(r.error));
    const willWrite = importOverwrite ? valid : toCreate;
    return { valid, toCreate, toUpdate, errors, willWrite };
  }, [importRows, importOverwrite]);

  const handleConfirmImport = async () => {
    if (importSummary.willWrite.length === 0) {
      notify('info', 'Tidak ada baris valid untuk diimpor.');
      return;
    }
    setImporting(true);
    try {
      const payload = importSummary.willWrite.map((r) => {
        const emp = r.employee!;
        const existing = scheduleMap.get(`${emp.id}_${r.date}`);
        const safeDate = toSafeDocSegment(r.date, 20);
        const safeEmpId = toSafeDocSegment(emp.id, 64);
        const id =
          r.existingId && /^[a-zA-Z0-9_-]{1,128}$/.test(r.existingId)
            ? r.existingId
            : `sch_${safeDate}_${safeEmpId}`;
        return {
          id,
          data: {
            employeeId: emp.id.slice(0, 128),
            employeeName: (emp.fullName || 'Tanpa Nama').slice(0, 120),
            linkedUserId: (emp.linkedUserId || '').slice(0, 128),
            departmentSection: emp.departmentSection,
            date: r.date,
            shift: r.shift!,
            shiftTask: toSafeShiftTask(existing?.shiftTask),
            notes: (r.notes || '').slice(0, 300),
            createdByUid: user.uid,
            isDemo: false,
          },
        };
      });
      const count = await batchUpsertSchedules(payload);
      await logAudit({
        action: 'IMPORT_SCHEDULE_EXCEL',
        module: 'Jadwal Kerja',
        summary: `Mengimpor ${count} jadwal kerja dari file Excel "${importFileName}".`.slice(0, 500),
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setImportModalOpen(false);
      setImportRows([]);
      notify('success', `${count} jadwal kerja berhasil disinkronkan dari Excel.`);
    } catch (err) {
      notify(
        'error',
        formatScheduleSaveError(err, 'Gagal mengimpor jadwal kerja. Periksa izin akses dan isi file.'),
      );
    } finally {
      setImporting(false);
    }
  };

  const dayName = (dateStr: string) =>
    new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(new Date(`${dateStr}T00:00:00`));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jadwal Kerja Harian"
        subtitle="Kalender penjadwalan shift mingguan dan bulanan dengan deteksi konflik otomatis."
        action={
          <>
            <button type="button" onClick={() => window.print()} className={`${btnSecondaryClass} no-print`}>
              <Printer className="w-4 h-4" />
              <span>Cetak</span>
            </button>
            <button type="button" onClick={handleExport} className={`${btnSecondaryClass} no-print`}>
              <Download className="w-4 h-4" />
              <span>Excel</span>
            </button>
            {canEdit && (
              <>
                <button type="button" onClick={handleDownloadTemplate} className={`${btnSecondaryClass} no-print`}>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Template Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`${btnSecondaryClass} no-print border-[#D4AF37]/40 text-[#E5C158]`}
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
                <button type="button" onClick={() => openAssign()} className={`${btnPrimaryClass} no-print`}>
                  <Plus className="w-4 h-4" />
                  <span>Tambah Jadwal</span>
                </button>
              </>
            )}
          </>
        }
      />

      {/* Legend & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45]">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'week' ? 'bg-[#D4AF37] text-[#0B1120] font-semibold' : 'text-slate-400'
              }`}
            >
              Mingguan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                viewMode === 'month' ? 'bg-[#D4AF37] text-[#0B1120] font-semibold' : 'text-slate-400'
              }`}
            >
              Bulanan
            </button>
          </div>
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#111827] border border-[#1F2D45] px-1 py-1">
            <button type="button" onClick={() => shiftRange(-1)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-slate-200 px-2 tabular-nums">
              {viewMode === 'week'
                ? `${dates[0].slice(5)} – ${dates[dates.length - 1].slice(5)}`
                : new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(
                    new Date(`${anchorDate}T00:00:00`),
                  )}
            </span>
            <button type="button" onClick={() => shiftRange(1)} className="p-1 text-slate-400 hover:text-white cursor-pointer">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value)}
            className={`${inputClass} w-auto`}
          >
            <option value="ALL">Semua Seksi</option>
            {ALL_SECTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className={`${inputClass} w-auto`}
          >
            <option value="ALL">Semua Karyawan</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Shift color legend */}
      <div className="flex flex-wrap items-center gap-2.5 text-xs">
        {SHIFT_OPTIONS.map((shift) => {
          const timeHint = SHIFT_LABELS_ID[shift].match(/\((\d{2}:\d{2}\s*-\s*\d{2}:\d{2})\)/)?.[1];
          return (
            <span key={shift} className={`px-2.5 py-1 rounded-md font-medium ${SHIFT_STYLES[shift]}`}>
              {SHIFT_DISPLAY_ID[shift]}
              {timeHint ? <span className="opacity-80 font-normal"> · {timeHint}</span> : null}
            </span>
          );
        })}
      </div>

      {visibleEmployees.length === 0 ? (
        <EmptyState
          title="Belum Ada Jadwal Kerja"
          description="Tambahkan data karyawan dan atur shift harian untuk melihat kalender penjadwalan."
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4 sticky left-0 bg-[#0F172A] z-10 min-w-[205px] border-r border-[#1F2D45]">
                    Karyawan
                  </th>
                  {dates.map((d) => {
                    const isToday = d === todayISO();
                    return (
                      <th
                        key={d}
                        className={`py-2.5 px-1.5 text-center whitespace-nowrap ${
                          viewMode === 'month' ? 'min-w-[44px]' : 'min-w-[68px]'
                        } ${isToday ? 'text-[#E5C158] bg-[#D4AF37]/10' : ''}`}
                      >
                        <div>{dayName(d)}</div>
                        <div className="font-mono text-[11px] tabular-nums">{d.slice(8)}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {groupedVisibleEmployees.map(([sectionName, sectionEmps]) => (
                  <React.Fragment key={sectionName}>
                    {sectionFilter === 'ALL' && (
                      <tr className="bg-[#0F172A]/90">
                        <td
                          colSpan={dates.length + 1}
                          className="py-2 px-4 text-xs font-semibold text-[#E5C158] tracking-wide sticky left-0"
                        >
                          {sectionName}{' '}
                          <span className="font-normal text-slate-400">({sectionEmps.length} karyawan)</span>
                        </td>
                      </tr>
                    )}
                    {sectionEmps.map((emp) => (
                      <tr key={emp.id} className="hover:bg-[#1E293B]/30">
                        <td className="py-2.5 px-4 sticky left-0 bg-[#111827] z-10 border-r border-[#1F2D45]">
                          <p className="text-sm font-medium text-slate-100 truncate">{emp.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">
                            {emp.position || emp.section}
                          </p>
                        </td>
                        {dates.map((d) => {
                          const item = scheduleMap.get(`${emp.id}_${d}`);
                          return (
                            <td key={d} className="p-1.5 text-center">
                              {item ? (
                                <button
                                  type="button"
                                  onClick={() => (canEdit ? openAssign(emp.id, d) : undefined)}
                                  title={`${SHIFT_DISPLAY_ID[item.shift] || item.shift} — ${SHIFT_LABELS_ID[item.shift] || item.shift}${item.shiftTask ? ` · Tugas: ${item.shiftTask}` : ''}${item.notes ? ` · ${item.notes}` : ''}`}
                                  className={`w-full py-1.5 px-1.5 rounded-md text-xs font-semibold whitespace-nowrap hover:opacity-85 ${
                                    canEdit ? 'cursor-pointer' : 'cursor-default'
                                  } ${
                                    SHIFT_STYLES[item.shift] ||
                                    'bg-slate-700/40 text-slate-400 border border-slate-600/40'
                                  }`}
                                >
                                  <div>{SHIFT_SHORT_ID[item.shift] || item.shift}</div>
                                  {item.shiftTask && (
                                    <div className="text-[9px] font-medium opacity-90 leading-tight mt-0.5">
                                      {SHIFT_TASK_SHORT[item.shiftTask as ShiftTask] || item.shiftTask}
                                    </div>
                                  )}
                                </button>
                              ) : canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => openAssign(emp.id, d)}
                                  aria-label={`Atur shift ${emp.name} ${d}`}
                                  className="w-full py-1.5 px-1 rounded-md text-[11px] text-slate-600 hover:text-slate-300 hover:bg-[#1E293B] cursor-pointer"
                                >
                                  +
                                </button>
                              ) : (
                                <span className="text-slate-600 text-xs">-</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Task Shift Schedule Section */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Jadwal Task Shift</h3>
            <p className="text-xs text-slate-400">
              Pembagian tugas harian (OP, Duty 1, Duty 2, CL, dan M CNS) berdasarkan periode yang sedang ditampilkan.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {SHIFT_TASK_OPTIONS.map((task) => (
              <span key={task} className={`px-2 py-0.5 rounded-md font-medium ${SHIFT_TASK_STYLES[task]}`}>
                {task}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4 sticky left-0 bg-[#0F172A] z-10 min-w-[205px] border-r border-[#1F2D45]">
                    Task Shift
                  </th>
                  {dates.map((d) => {
                    const isToday = d === todayISO();
                    return (
                      <th
                        key={d}
                        className={`py-2.5 px-1.5 text-center whitespace-nowrap ${
                          viewMode === 'month' ? 'min-w-[88px]' : 'min-w-[110px]'
                        } ${isToday ? 'text-[#E5C158] bg-[#D4AF37]/10' : ''}`}
                      >
                        <div>{dayName(d)}</div>
                        <div className="font-mono text-[11px] tabular-nums">{d.slice(8)}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {SHIFT_TASK_OPTIONS.map((task) => (
                  <tr key={task} className="hover:bg-[#1E293B]/25">
                    <td className="py-2.5 px-4 sticky left-0 bg-[#111827] z-10 border-r border-[#1F2D45]">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold ${SHIFT_TASK_STYLES[task]}`}>
                        {task}
                      </span>
                    </td>
                    {dates.map((d) => {
                      const assigned = taskScheduleMap.get(`${task}_${d}`) || [];
                      return (
                        <td key={d} className="p-1.5 align-top">
                          <div className="flex flex-col gap-1 min-h-[34px]">
                            {assigned.map((entry) => (
                              <button
                                key={entry.id}
                                type="button"
                                onClick={() => (canEdit ? openAssign(entry.employeeId, d) : undefined)}
                                title={`${entry.employeeName} · ${SHIFT_LABELS_ID[entry.shift] || entry.shift}${entry.notes ? ` · ${entry.notes}` : ''}`}
                                className={`w-full text-left px-2 py-1 rounded-md text-[11px] leading-tight transition-opacity hover:opacity-85 ${
                                  canEdit ? 'cursor-pointer' : 'cursor-default'
                                } ${SHIFT_STYLES[entry.shift] || 'bg-slate-700/40 text-slate-300 border border-slate-600/40'}`}
                              >
                                <div className="font-semibold truncate">{entry.employeeName}</div>
                                <div className="text-[10px] opacity-80 truncate">
                                  {SHIFT_SHORT_ID[entry.shift] || entry.shift}
                                </div>
                              </button>
                            ))}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => openAssign(undefined, d, task)}
                                aria-label={`Tetapkan ${task} tanggal ${d}`}
                                className="w-full py-1 px-1.5 rounded-md text-[10px] text-slate-500 hover:text-[#E5C158] hover:bg-[#1E293B] border border-dashed border-transparent hover:border-[#D4AF37]/40 cursor-pointer"
                              >
                                {assigned.length === 0 ? '+ Tetapkan' : '+ Tambah'}
                              </button>
                            )}
                            {!canEdit && assigned.length === 0 && (
                              <span className="text-slate-600 text-xs text-center block py-1.5">-</span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Ubah Jadwal Shift' : 'Tetapkan Jadwal Shift'}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <InputField label="Karyawan *">
            <select
              value={form.employeeId}
              disabled={Boolean(editing)}
              onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
              className={inputClass}
            >
              {(editing ? employees : assignableEmployees).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.departmentSection})
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Tanggal *">
            <input
              type="date"
              required
              disabled={Boolean(editing)}
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className={inputClass}
            />
          </InputField>
          <InputField label="Kategori Shift *">
            <select
              value={form.shift}
              onChange={(e) => setForm({ ...form, shift: e.target.value as ShiftCategory })}
              className={inputClass}
            >
              {SHIFT_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {SHIFT_LABELS_ID[s]}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Task Shift (Opsional)">
            <select
              value={form.shiftTask}
              onChange={(e) => setForm({ ...form, shiftTask: e.target.value as ShiftTask | '' })}
              className={inputClass}
            >
              <option value="">— Tanpa Task Shift —</option>
              {SHIFT_TASK_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Catatan">
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Contoh: Fokus display promo akhir pekan"
              className={inputClass}
            />
          </InputField>

          <div className="flex items-center justify-between pt-3 border-t border-[#1F2D45]">
            {editing ? (
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setDeleting(editing);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
                Batal
              </button>
              <button type="submit" disabled={saving} className={btnPrimaryClass}>
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Jadwal Shift"
        message={`Hapus jadwal ${deleting?.employeeName} tanggal ${deleting?.date}?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />

      {/* Excel Import Preview & Validation Modal */}
      <Modal
        open={importModalOpen}
        onClose={() => {
          if (!importing) setImportModalOpen(false);
        }}
        title="Pratinjau & Validasi Impor Excel"
        maxWidth="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span>
              File: <strong className="text-slate-100">{importFileName}</strong> ({importRows.length} baris terdeteksi)
            </span>
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={importOverwrite}
                onChange={(e) => setImportOverwrite(e.target.checked)}
                className="rounded border-[#293548] bg-[#0B1120] accent-[#D4AF37]"
              />
              <span>Timpa jadwal yang sudah ada pada tanggal yang sama</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">{importSummary.toCreate.length}</p>
              <p className="text-[11px] text-slate-400">Jadwal Baru</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-sky-400 tabular-nums">{importSummary.toUpdate.length}</p>
              <p className="text-[11px] text-slate-400">Pembaruan</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] py-2.5">
              <p className="font-mono text-lg font-semibold text-rose-400 tabular-nums">{importSummary.errors.length}</p>
              <p className="text-[11px] text-slate-400">Perlu Perbaikan</p>
            </div>
            <div className="rounded-lg bg-[#0B1120] border border-[#D4AF37]/40 py-2.5">
              <p className="font-mono text-lg font-semibold text-[#E5C158] tabular-nums">{importSummary.willWrite.length}</p>
              <p className="text-[11px] text-slate-400">Akan Disinkronkan</p>
            </div>
          </div>

          <div className="rounded-xl border border-[#1F2D45] overflow-hidden max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#0F172A] border-b border-[#1F2D45] text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Baris</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Tanggal</th>
                  <th className="py-2.5 px-3">Karyawan</th>
                  <th className="py-2.5 px-3">Shift</th>
                  <th className="py-2.5 px-3">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45] bg-[#111827]">
                {importRows.slice(0, 150).map((r, idx) => (
                  <tr key={`${r.rowNum}_${r.date}_${r.employeeCode}_${idx}`} className={r.error ? 'bg-rose-500/5' : ''}>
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
                          {importOverwrite ? 'Perbarui' : 'Dilewati'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Baru
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-200 whitespace-nowrap">{r.date}</td>
                    <td className="py-2 px-3 text-slate-200">
                      {r.employeeName}{' '}
                      <span className="text-[10px] text-slate-400">({r.employeeCode})</span>
                    </td>
                    <td className="py-2 px-3 text-slate-200 whitespace-nowrap">
                      {r.shift ? SHIFT_DISPLAY_ID[r.shift] : '-'}
                    </td>
                    <td className="py-2 px-3 text-slate-400">
                      {r.error ? <span className="text-rose-300">{r.error}</span> : r.notes || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {importRows.length > 150 && (
            <p className="text-[11px] text-slate-400">
              Menampilkan 150 baris pertama dari total {importRows.length} baris. Seluruh baris valid tetap akan disinkronkan.
            </p>
          )}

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
              disabled={importing || importSummary.willWrite.length === 0}
              onClick={handleConfirmImport}
              className={btnPrimaryClass}
            >
              {importing
                ? 'Menyinkronkan...'
                : `Impor & Sinkronkan (${importSummary.willWrite.length})`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
