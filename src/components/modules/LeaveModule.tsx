import React, { useMemo, useState } from 'react';
import { Plus, CheckCircle2, XCircle } from 'lucide-react';
import {
  LEAVE_STATUS_ID,
  type Employee,
  type LeaveRequest,
  type LeaveStatus,
  type LeaveType,
  type UserAccount,
} from '../../types';
import { daysBetweenInclusive, formatDateID, todayISO } from '../../utils/format';
import { logAudit, pushNotification, saveDocument } from '../../lib/firestoreService';
import {
  EmptyState,
  InputField,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';

interface LeaveProps {
  user: UserAccount;
  leaveRequests: LeaveRequest[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const LEAVE_TYPES: LeaveType[] = ['Cuti Tahunan', 'Cuti Khusus', 'Izin Pribadi', 'Cuti Sakit'];

export function LeaveModule({ user, leaveRequests, employees, onRefresh, notify }: LeaveProps) {
  const canApprove = user.role === 'admin' || user.role === 'department_manager';
  const [statusFilter, setStatusFilter] = useState<'ALL' | LeaveStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [reviewing, setReviewing] = useState<{ item: LeaveRequest; decision: 'Approved' | 'Rejected' } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    employeeId: '',
    leaveType: 'Cuti Tahunan' as LeaveType,
    startDate: todayISO(),
    endDate: todayISO(),
    reason: '',
  });

  const filtered = useMemo(
    () => leaveRequests.filter((l) => (statusFilter === 'ALL' ? true : l.status === statusFilter)),
    [leaveRequests, statusFilter],
  );

  const openCreate = () => {
    const selfEmp = employees.find((e) => e.linkedUserId === user.uid) || employees[0];
    setForm({
      employeeId: selfEmp?.id || user.uid,
      leaveType: 'Cuti Tahunan',
      startDate: todayISO(),
      endDate: todayISO(),
      reason: '',
    });
    setModalOpen(true);
  };

  const durationDays = daysBetweenInclusive(form.startDate, form.endDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.reason.trim()) {
      notify('error', 'Alasan pengajuan cuti wajib diisi.');
      return;
    }
    if (form.endDate < form.startDate) {
      notify('error', 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }

    setSaving(true);
    try {
      const emp = employees.find((x) => x.id === form.employeeId);
      const now = new Date().toISOString();
      const id = `leave_${Date.now()}`;
      const empName = emp?.fullName || user.displayName;
      const section = emp?.departmentSection || user.departmentSection;

      await saveDocument(
        'leaveRequests',
        id,
        {
          employeeId: emp?.id || user.uid,
          employeeName: empName,
          requesterUid: user.uid,
          departmentSection: section,
          leaveType: form.leaveType,
          startDate: form.startDate,
          endDate: form.endDate,
          durationDays,
          reason: form.reason.trim(),
          status: 'Pending',
          isDemo: false,
          createdAt: now,
          updatedAt: now,
        },
        true,
      );
      await pushNotification({
        title: 'Pengajuan Cuti Baru',
        message: `${empName} (${section}) mengajukan ${form.leaveType} selama ${durationDays} hari.`,
        category: 'leave',
        targetRole: 'department_manager',
      });
      await logAudit({
        action: 'CREATE_LEAVE',
        module: 'Manajemen Cuti',
        entityId: id,
        summary: `${empName} mengajukan ${form.leaveType} (${form.startDate} s/d ${form.endDate}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Pengajuan cuti berhasil dikirim untuk persetujuan.');
    } catch {
      notify('error', 'Gagal mengirim pengajuan cuti.');
    } finally {
      setSaving(false);
    }
  };

  const handleDecision = async () => {
    if (!reviewing) return;
    setSaving(true);
    try {
      const { item, decision } = reviewing;
      await saveDocument(
        'leaveRequests',
        item.id,
        {
          status: decision,
          reviewerUid: user.uid,
          reviewerName: user.displayName,
          reviewNotes: reviewNotes.trim(),
          updatedAt: new Date().toISOString(),
        },
        false,
      );
      await pushNotification({
        title: decision === 'Approved' ? 'Cuti Disetujui' : 'Cuti Ditolak',
        message: `Pengajuan ${item.leaveType} (${item.startDate}) untuk ${item.employeeName} telah ${
          decision === 'Approved' ? 'disetujui' : 'ditolak'
        }.`,
        category: 'leave',
        targetUid: item.requesterUid,
      });
      await logAudit({
        action: decision === 'Approved' ? 'APPROVE_LEAVE' : 'REJECT_LEAVE',
        module: 'Manajemen Cuti',
        entityId: item.id,
        summary: `${decision === 'Approved' ? 'Menyetujui' : 'Menolak'} cuti ${item.employeeName}.`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setReviewing(null);
      setReviewNotes('');
      notify('success', `Pengajuan cuti berhasil ${decision === 'Approved' ? 'disetujui' : 'ditolak'}.`);
    } catch {
      notify('error', 'Gagal memperbarui status cuti.');
    } finally {
      setSaving(false);
    }
  };

  const statusTone = (status: LeaveStatus) =>
    status === 'Approved'
      ? 'text-emerald-400'
      : status === 'Rejected'
        ? 'text-rose-400'
        : 'text-amber-400';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Cuti"
        subtitle="Pengajuan cuti karyawan, pemantauan status, serta alur persetujuan manajer."
        action={
          <button type="button" onClick={openCreate} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            <span>Ajukan Cuti</span>
          </button>
        }
      />

      <div className="inline-flex items-center p-1 rounded-lg bg-[#111827] border border-[#1F2D45]">
        {(['ALL', 'Pending', 'Approved', 'Rejected'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              statusFilter === s
                ? 'bg-[#D4AF37] text-[#0B1120] font-semibold'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            {s === 'ALL' ? 'Semua' : LEAVE_STATUS_ID[s]}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Belum Ada Pengajuan Cuti"
          description="Ajukan cuti tahunan, khusus, pribadi, atau sakit melalui tombol di atas."
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4">Karyawan</th>
                  <th className="py-3 px-4">Jenis Cuti</th>
                  <th className="py-3 px-4">Periode</th>
                  <th className="py-3 px-4 text-right">Durasi</th>
                  <th className="py-3 px-4">Alasan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#1E293B]/40">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-100">{item.employeeName}</p>
                      <p className="text-xs text-slate-400">{item.departmentSection}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-200 whitespace-nowrap">{item.leaveType}</td>
                    <td className="py-3 px-4 text-xs text-slate-300 tabular-nums whitespace-nowrap">
                      {formatDateID(item.startDate)} – {formatDateID(item.endDate)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-200 tabular-nums whitespace-nowrap">
                      {item.durationDays} hr
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 max-w-xs truncate" title={item.reason}>
                      {item.reason}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-medium ${statusTone(item.status)}`}>
                        {LEAVE_STATUS_ID[item.status]}
                      </span>
                      {item.reviewerName && (
                        <p className="text-[11px] text-slate-500">Oleh {item.reviewerName}</p>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {canApprove && item.status === 'Pending' ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setReviewing({ item, decision: 'Approved' });
                              setReviewNotes('');
                            }}
                            title="Setujui"
                            className="p-1.5 rounded-md text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReviewing({ item, decision: 'Rejected' });
                              setReviewNotes('');
                            }}
                            title="Tolak"
                            className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <span className="block text-right text-xs text-slate-500">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Submit Leave Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Ajukan Permohonan Cuti"
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {canApprove && employees.length > 0 && (
            <InputField label="Karyawan">
              <select
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                className={inputClass}
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.departmentSection})
                  </option>
                ))}
              </select>
            </InputField>
          )}
          <InputField label="Jenis Cuti *">
            <select
              value={form.leaveType}
              onChange={(e) => setForm({ ...form, leaveType: e.target.value as LeaveType })}
              className={inputClass}
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </InputField>
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Tanggal Mulai *">
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Tanggal Selesai *">
              <input
                type="date"
                required
                min={form.startDate}
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
          </div>
          <p className="text-xs text-[#E5C158] font-mono tabular-nums">
            Durasi otomatis: {durationDays} hari
          </p>
          <InputField label="Alasan Cuti *">
            <textarea
              rows={3}
              required
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              placeholder="Jelaskan keperluan cuti Anda..."
              className={inputClass}
            />
          </InputField>
          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Mengirim...' : 'Kirim Pengajuan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Review Decision Modal */}
      <Modal
        open={Boolean(reviewing)}
        onClose={() => setReviewing(null)}
        title={reviewing?.decision === 'Approved' ? 'Setujui Cuti Karyawan' : 'Tolak Cuti Karyawan'}
        maxWidth="max-w-md"
      >
        {reviewing && (
          <div className="space-y-4">
            <p className="text-sm text-slate-300">
              {reviewing.item.employeeName} · {reviewing.item.leaveType} ({reviewing.item.durationDays}{' '}
              hari, {formatDateID(reviewing.item.startDate)}).
            </p>
            <InputField label="Catatan Manajer (Opsional)">
              <textarea
                rows={3}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Tambahkan catatan persetujuan atau alasan penolakan..."
                className={inputClass}
              />
            </InputField>
            <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
              <button type="button" onClick={() => setReviewing(null)} className={btnSecondaryClass}>
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleDecision}
                className={`px-4 py-2 text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-50 ${
                  reviewing.decision === 'Approved'
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-rose-600 hover:bg-rose-500 text-white'
                }`}
              >
                {saving ? 'Memproses...' : reviewing.decision === 'Approved' ? 'Setujui' : 'Tolak'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
