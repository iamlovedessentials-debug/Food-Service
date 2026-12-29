import React, { useMemo, useState } from 'react';
import { Plus, Search, Download, Pencil, Trash2 } from 'lucide-react';
import {
  MCU_STATUS_ID,
  type Employee,
  type McuStatus,
  type MedicalCheckup,
  type UserAccount,
} from '../../types';
import { exportToExcel, formatDateID, todayISO } from '../../utils/format';
import { logAudit, removeDocument, saveDocument } from '../../lib/firestoreService';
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

interface McuProps {
  user: UserAccount;
  checkups: MedicalCheckup[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const STATUS_OPTIONS: McuStatus[] = ['Scheduled', 'Completed', 'Pending', 'Rescheduled'];

export function MedicalCheckupModule({ user, checkups, employees, onRefresh, notify }: McuProps) {
  const canManage = user.role === 'admin' || user.role === 'department_manager';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | McuStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MedicalCheckup | null>(null);
  const [deleting, setDeleting] = useState<MedicalCheckup | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    employeeId: '',
    checkupDate: todayISO(),
    nextCheckupDate: '',
    status: 'Scheduled' as McuStatus,
    notes: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return checkups.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (!q) return true;
      return (
        m.employeeName.toLowerCase().includes(q) ||
        m.employeeCode.toLowerCase().includes(q) ||
        m.departmentSection.toLowerCase().includes(q)
      );
    });
  }, [checkups, search, statusFilter]);

  const upcomingCount = useMemo(
    () => checkups.filter((m) => (m.status === 'Scheduled' || m.status === 'Rescheduled') && m.checkupDate >= todayISO()).length,
    [checkups],
  );

  const openCreate = () => {
    setEditing(null);
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setForm({
      employeeId: employees[0]?.id || '',
      checkupDate: todayISO(),
      nextCheckupDate: nextYear.toISOString().slice(0, 10),
      status: 'Scheduled',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (m: MedicalCheckup) => {
    setEditing(m);
    setForm({
      employeeId: m.employeeId,
      checkupDate: m.checkupDate,
      nextCheckupDate: m.nextCheckupDate || '',
      status: m.status,
      notes: m.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === form.employeeId);
    if (!emp && !editing) {
      notify('error', 'Pilih karyawan terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const id = editing ? editing.id : `mcu_${Date.now()}`;
      await saveDocument(
        'medicalCheckups',
        id,
        {
          employeeId: emp?.id || editing!.employeeId,
          employeeCode: emp?.employeeCode || editing!.employeeCode,
          employeeName: emp?.fullName || editing!.employeeName,
          linkedUserId: emp?.linkedUserId || editing?.linkedUserId || '',
          departmentSection: emp?.departmentSection || editing!.departmentSection,
          checkupDate: form.checkupDate,
          nextCheckupDate: form.nextCheckupDate,
          status: form.status,
          notes: form.notes.trim(),
          isDemo: editing ? editing.isDemo : false,
          updatedAt: new Date().toISOString(),
        },
        !editing,
      );
      await logAudit({
        action: editing ? 'UPDATE_MCU' : 'CREATE_MCU',
        module: 'Medical Check-Up',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menambahkan'} jadwal MCU ${emp?.fullName || editing?.employeeName} (${MCU_STATUS_ID[form.status]}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Jadwal Medical Check-Up berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan jadwal MCU.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('medicalCheckups', deleting.id);
      await onRefresh();
      setDeleting(null);
      notify('success', 'Jadwal MCU berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus jadwal MCU.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    exportToExcel(
      `Jadwal_MCU_FoodService_${todayISO()}.xlsx`,
      'Medical Check-Up',
      filtered.map((m) => ({
        'ID Karyawan': m.employeeCode,
        Nama: m.employeeName,
        Seksi: m.departmentSection,
        'Tanggal MCU': m.checkupDate,
        'MCU Berikutnya': m.nextCheckupDate || '-',
        Status: MCU_STATUS_ID[m.status],
        Catatan: m.notes || '-',
      })),
    );
  };

  const statusTone = (status: McuStatus) =>
    status === 'Completed'
      ? 'text-emerald-400'
      : status === 'Scheduled'
        ? 'text-sky-400'
        : status === 'Rescheduled'
          ? 'text-amber-400'
          : 'text-slate-300';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medical Check-Up (MCU)"
        subtitle={`Pemantauan kesehatan berkala terlindungi · ${upcomingCount} jadwal mendatang`}
        action={
          <>
            {filtered.length > 0 && (
              <button type="button" onClick={handleExport} className={btnSecondaryClass}>
                <Download className="w-4 h-4" />
                <span>Ekspor Excel</span>
              </button>
            )}
            {canManage && (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Jadwalkan MCU</span>
              </button>
            )}
          </>
        }
      />

      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama, ID karyawan, atau seksi..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | McuStatus)}
          className={`${inputClass} md:w-52`}
        >
          <option value="ALL">Semua Status</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {MCU_STATUS_ID[s]}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Belum Ada Jadwal Medical Check-Up"
          description="Jadwal pemeriksaan kesehatan Anda atau tim akan tampil di sini."
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4">Karyawan</th>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Seksi</th>
                  <th className="py-3 px-4">Tanggal MCU</th>
                  <th className="py-3 px-4">Jadwal Berikutnya</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Catatan</th>
                  {canManage && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-[#1E293B]/40">
                    <td className="py-3 px-4 font-medium text-slate-100 whitespace-nowrap">
                      {m.employeeName}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                      {m.employeeCode}
                    </td>
                    <td className="py-3 px-4 text-slate-300 whitespace-nowrap">
                      {m.departmentSection}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-200 tabular-nums whitespace-nowrap">
                      {formatDateID(m.checkupDate)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateID(m.nextCheckupDate)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-medium ${statusTone(m.status)}`}>
                        {MCU_STATUS_ID[m.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 max-w-xs truncate">
                      {m.notes || '-'}
                    </td>
                    {canManage && (
                      <td className="py-3 px-4">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            title="Ubah"
                            className="p-1.5 rounded-md text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(m)}
                            title="Hapus"
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Perbarui Jadwal MCU' : 'Tambah Jadwal MCU'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <InputField label="Karyawan *">
            <select
              value={form.employeeId}
              disabled={Boolean(editing)}
              onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
              className={inputClass}
            >
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
          </InputField>
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Tanggal Pemeriksaan *">
              <input
                type="date"
                required
                value={form.checkupDate}
                onChange={(e) => setForm({ ...form, checkupDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Jadwal Berikutnya">
              <input
                type="date"
                value={form.nextCheckupDate}
                onChange={(e) => setForm({ ...form, nextCheckupDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
          </div>
          <InputField label="Status Pemeriksaan">
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as McuStatus })}
              className={inputClass}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {MCU_STATUS_ID[s]}
                </option>
              ))}
            </select>
          </InputField>
          <InputField label="Catatan Medis / Klinik">
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Catatan hasil atau jadwal klinik..."
              className={inputClass}
            />
          </InputField>
          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Jadwal MCU"
        message={`Hapus jadwal Medical Check-Up milik ${deleting?.employeeName}?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
