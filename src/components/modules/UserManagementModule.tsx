import React, { useState } from 'react';
import {
  ALL_SECTIONS,
  ROLE_LABELS_ID,
  type AuditLog,
  type DepartmentSection,
  type UserAccount,
  type UserRole,
} from '../../types';
import { formatDateTimeID } from '../../utils/format';
import { logAudit, saveDocument } from '../../lib/firestoreService';
import { Avatar, PageHeader, inputClass } from '../ui/Primitives';

interface UserMgmtProps {
  currentUser: UserAccount;
  users: UserAccount[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function UserManagementModule({
  currentUser,
  users,
  auditLogs,
  onRefresh,
  notify,
}: UserMgmtProps) {
  const isAdmin = currentUser.role === 'admin';
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const handleUpdate = async (target: UserAccount, patch: Partial<UserAccount>) => {
    if (!isAdmin) return;
    setUpdatingId(target.id);
    try {
      await saveDocument(
        'users',
        target.id,
        {
          ...patch,
          updatedAt: new Date().toISOString(),
        },
        false,
      );
      await logAudit({
        action: 'UPDATE_USER_ACCESS',
        module: 'Manajemen Pengguna',
        entityId: target.id,
        summary: `Mengubah izin akun ${target.displayName} (${ROLE_LABELS_ID[patch.role || target.role]}).`,
        actorUid: currentUser.uid,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
      });
      await onRefresh();
      notify('success', `Izin pengguna ${target.displayName} berhasil diperbarui.`);
    } catch {
      notify('error', 'Gagal memperbarui hak akses pengguna.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Pengguna & Akses"
        subtitle="Pengaturan peran (RBAC), otorisasi evaluasi rahasia untuk Supervisor, dan jejak audit sistem."
      />

      <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45]">
          <h3 className="text-sm font-semibold text-slate-100">Daftar Akun Pengguna ({users.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                <th className="py-3 px-4">Pengguna</th>
                <th className="py-3 px-4">Peran (Role)</th>
                <th className="py-3 px-4">Seksi Penugasan</th>
                <th className="py-3 px-4">Akses Evaluasi Rahasia</th>
                <th className="py-3 px-4">Status Akun</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1F2D45]">
              {users.map((u) => {
                const disabled = !isAdmin || updatingId === u.id;
                return (
                  <tr key={u.id} className="hover:bg-[#1E293B]/35">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <Avatar src={u.photoUrl} name={u.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-100 truncate">{u.displayName}</p>
                          <p className="text-xs text-slate-400 truncate font-mono">
                            {u.userId ? `ID: ${u.userId}` : u.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        disabled={disabled}
                        value={u.role}
                        onChange={(e) =>
                          handleUpdate(u, {
                            role: e.target.value as UserRole,
                            canAccessEvaluations:
                              e.target.value === 'admin' || e.target.value === 'department_manager'
                                ? true
                                : u.canAccessEvaluations,
                          })
                        }
                        className={`${inputClass} py-1.5 text-xs w-44`}
                      >
                        {(Object.keys(ROLE_LABELS_ID) as UserRole[]).map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS_ID[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        disabled={disabled}
                        value={u.departmentSection}
                        onChange={(e) =>
                          handleUpdate(u, { departmentSection: e.target.value as DepartmentSection })
                        }
                        className={`${inputClass} py-1.5 text-xs w-48`}
                      >
                        {ALL_SECTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={disabled || u.role === 'admin' || u.role === 'department_manager' || u.role === 'employee'}
                          checked={
                            u.role === 'admin' ||
                            u.role === 'department_manager' ||
                            (u.role === 'supervisor' && u.canAccessEvaluations)
                          }
                          onChange={(e) =>
                            handleUpdate(u, { canAccessEvaluations: e.target.checked })
                          }
                          className="accent-[#D4AF37] h-4 w-4 rounded"
                        />
                        <span>
                          {u.role === 'employee'
                            ? 'Dibatasi'
                            : u.role === 'admin' || u.role === 'department_manager'
                              ? 'Otomatis Diizinkan'
                              : u.canAccessEvaluations
                                ? 'Diizinkan'
                                : 'Tidak Diizinkan'}
                        </span>
                      </label>
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={disabled || u.uid === currentUser.uid}
                        onClick={() => handleUpdate(u, { isActive: !u.isActive })}
                        className={`text-xs font-medium px-2.5 py-1 rounded-md border transition-colors cursor-pointer disabled:opacity-50 ${
                          u.isActive
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                        }`}
                      >
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Audit Logs */}
      <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1F2D45]">
          <h3 className="text-sm font-semibold text-slate-100">Jejak Audit Aktivitas</h3>
        </div>
        {auditLogs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">Belum ada aktivitas tercatat.</p>
        ) : (
          <div className="divide-y divide-[#1F2D45] max-h-80 overflow-y-auto">
            {auditLogs.slice(0, 40).map((log) => (
              <div key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="text-slate-200">{log.summary}</p>
                  <p className="text-slate-500 mt-0.5">
                    {log.module} · Oleh {log.actorName}
                  </p>
                </div>
                <span className="font-mono text-slate-400 tabular-nums shrink-0">
                  {formatDateTimeID(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
