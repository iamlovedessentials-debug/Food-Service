import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  Radar,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Plus, Lock, Pencil, Trash2, Download, FileText } from 'lucide-react';
import {
  PERFORMANCE_CATEGORY_ID,
  type Employee,
  type EvaluationScores,
  type PerformanceAssessment,
  type PerformanceCategory,
  type UserAccount,
} from '../../types';
import {
  calcEvaluationAverage,
  currentMonthISO,
  exportToExcel,
  exportToPDF,
  formatDateTimeID,
  getPerformanceCategory,
  monthLabelID,
} from '../../utils/format';
import { logAudit, removeDocument, saveDocument } from '../../lib/firestoreService';
import {
  ConfirmDialog,
  EmptyState,
  InputField,
  MetricBlock,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';

interface PerformanceProps {
  user: UserAccount;
  assessments: PerformanceAssessment[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const INDICATOR_FIELDS: Array<{ key: keyof EvaluationScores; label: string }> = [
  { key: 'discipline', label: '1. Disiplin (Discipline)' },
  { key: 'responsibility', label: '2. Tanggung Jawab (Responsibility)' },
  { key: 'teamwork', label: '3. Kerja Sama (Teamwork)' },
  { key: 'productivity', label: '4. Produktivitas (Productivity)' },
  { key: 'jobKnowledge', label: '5. Pengetahuan Kerja (Job Knowledge)' },
  { key: 'initiative', label: '6. Inisiatif (Initiative)' },
  { key: 'leadership', label: '7. Kepemimpinan (Leadership)' },
];

const DEFAULT_SCORES: EvaluationScores = {
  discipline: 80,
  responsibility: 80,
  teamwork: 80,
  productivity: 80,
  jobKnowledge: 80,
  initiative: 80,
  leadership: 80,
};

export function PerformanceModule({
  user,
  assessments,
  employees,
  onRefresh,
  notify,
}: PerformanceProps) {
  const isAdmin = user.role === 'admin';
  const [selectedEmpFilter, setSelectedEmpFilter] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PerformanceAssessment | null>(null);
  const [deleting, setDeleting] = useState<PerformanceAssessment | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    employeeId: '',
    periodMonth: currentMonthISO(),
    scores: { ...DEFAULT_SCORES },
    strengths: '',
    weaknesses: '',
    managerComments: '',
  });

  const months = useMemo(
    () => Array.from(new Set(assessments.map((a) => a.periodMonth))).sort().reverse(),
    [assessments],
  );

  const filtered = useMemo(
    () =>
      assessments.filter((a) => {
        if (selectedEmpFilter !== 'ALL' && a.employeeId !== selectedEmpFilter) return false;
        if (selectedMonth !== 'ALL' && a.periodMonth !== selectedMonth) return false;
        return true;
      }),
    [assessments, selectedEmpFilter, selectedMonth],
  );

  const avgDept = useMemo(() => {
    if (filtered.length === 0) return 0;
    return (
      Math.round((filtered.reduce((s, a) => s + a.averageScore, 0) / filtered.length) * 10) / 10
    );
  }, [filtered]);

  // Annual accumulated ranking
  const ranking = useMemo(() => {
    const map = new Map<
      string,
      { employeeId: string; name: string; section: string; sum: number; count: number }
    >();
    filtered.forEach((a) => {
      const cur = map.get(a.employeeId) || {
        employeeId: a.employeeId,
        name: a.employeeName,
        section: a.departmentSection,
        sum: 0,
        count: 0,
      };
      cur.sum += a.averageScore;
      cur.count += 1;
      map.set(a.employeeId, cur);
    });
    return Array.from(map.values())
      .map((r) => {
        const avg = Math.round((r.sum / r.count) * 10) / 10;
        return { ...r, avg, category: getPerformanceCategory(avg) };
      })
      .sort((a, b) => b.avg - a.avg);
  }, [filtered]);

  // Radar averages across the 7 indicators
  const radarData = useMemo(() => {
    if (filtered.length === 0) return [];
    return INDICATOR_FIELDS.map((f) => {
      const avg =
        filtered.reduce((sum, a) => sum + Number(a.scores[f.key] || 0), 0) / filtered.length;
      return {
        indikator: f.label.replace(/^\d+\.\s*/, '').split(' (')[0],
        nilai: Math.round(avg * 10) / 10,
      };
    });
  }, [filtered]);

  // Monthly comparison trend
  const trendData = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    assessments
      .filter((a) => selectedEmpFilter === 'ALL' || a.employeeId === selectedEmpFilter)
      .forEach((a) => {
        const cur = map.get(a.periodMonth) || { sum: 0, count: 0 };
        cur.sum += a.averageScore;
        cur.count += 1;
        map.set(a.periodMonth, cur);
      });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([m, v]) => ({
        bulan: monthLabelID(m),
        rata: Math.round((v.sum / v.count) * 10) / 10,
      }));
  }, [assessments, selectedEmpFilter]);

  const previewAvg = calcEvaluationAverage(form.scores);
  const previewCat = getPerformanceCategory(previewAvg);

  const openCreate = () => {
    setEditing(null);
    setForm({
      employeeId: employees[0]?.id || '',
      periodMonth: currentMonthISO(),
      scores: { ...DEFAULT_SCORES },
      strengths: '',
      weaknesses: '',
      managerComments: '',
    });
    setModalOpen(true);
  };

  const openEdit = (a: PerformanceAssessment) => {
    setEditing(a);
    setForm({
      employeeId: a.employeeId,
      periodMonth: a.periodMonth,
      scores: { ...a.scores },
      strengths: a.strengths,
      weaknesses: a.weaknesses,
      managerComments: a.managerComments || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === form.employeeId);
    if (!emp && !editing) {
      notify('error', 'Pilih karyawan yang akan dinilai.');
      return;
    }
    if (!form.strengths.trim() || !form.weaknesses.trim()) {
      notify('error', 'Kelebihan dan area pengembangan karyawan wajib diisi.');
      return;
    }
    const vals = Object.values(form.scores);
    if (vals.some((v) => !Number.isFinite(v) || v < 1 || v > 100)) {
      notify('error', 'Semua nilai indikator harus berada di antara 1 sampai 100.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = editing ? editing.id : `eval_${Date.now()}`;
      const avg = calcEvaluationAverage(form.scores);
      const cat = getPerformanceCategory(avg);
      const periodYear = Number(form.periodMonth.slice(0, 4)) || new Date().getFullYear();

      await saveDocument(
        'performanceAssessments',
        id,
        {
          employeeId: emp?.id || editing!.employeeId,
          employeeCode: emp?.employeeCode || editing?.employeeCode || '',
          employeeName: emp?.fullName || editing!.employeeName,
          departmentSection: emp?.departmentSection || editing!.departmentSection,
          periodMonth: form.periodMonth,
          periodYear,
          scores: form.scores,
          averageScore: avg,
          category: cat,
          strengths: form.strengths.trim(),
          weaknesses: form.weaknesses.trim(),
          managerComments: form.managerComments.trim(),
          evaluatorUid: editing ? editing.evaluatorUid : user.uid,
          evaluatorName: editing ? editing.evaluatorName : user.displayName,
          lastModifiedByUid: user.uid,
          lastModifiedByName: user.displayName,
          isDemo: editing ? editing.isDemo : false,
          ...(editing ? {} : { createdAt: now }),
          updatedAt: now,
        },
        !editing,
      );
      await logAudit({
        action: editing ? 'UPDATE_EVALUATION' : 'CREATE_EVALUATION',
        module: 'Evaluasi Kinerja (Rahasia)',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Membuat'} evaluasi rahasia ${emp?.fullName || editing?.employeeName} periode ${form.periodMonth} (Rata-rata: ${avg}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Evaluasi kinerja rahasia berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan evaluasi kinerja. Periksa izin akses Anda.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('performanceAssessments', deleting.id);
      await logAudit({
        action: 'DELETE_EVALUATION',
        module: 'Evaluasi Kinerja (Rahasia)',
        entityId: deleting.id,
        summary: `Menghapus evaluasi ${deleting.employeeName} periode ${deleting.periodMonth}.`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setDeleting(null);
      notify('success', 'Evaluasi berhasil dihapus.');
    } catch {
      notify('error', 'Hanya Administrator yang dapat menghapus evaluasi.');
    } finally {
      setSaving(false);
    }
  };

  const catColor = (cat: PerformanceCategory) =>
    cat === 'Excellent'
      ? 'text-emerald-400'
      : cat === 'Very Good'
        ? 'text-sky-400'
        : cat === 'Good'
          ? 'text-[#E5C158]'
          : cat === 'Fair'
            ? 'text-amber-400'
            : 'text-rose-400';

  const handleExportExcel = () => {
    exportToExcel(
      `Evaluasi_Kinerja_Rahasia_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Evaluasi Kinerja',
      filtered.map((a) => ({
        Periode: a.periodMonth,
        Karyawan: a.employeeName,
        Seksi: a.departmentSection,
        Disiplin: a.scores.discipline,
        'Tanggung Jawab': a.scores.responsibility,
        'Kerja Sama': a.scores.teamwork,
        Produktivitas: a.scores.productivity,
        'Pengetahuan Kerja': a.scores.jobKnowledge,
        Inisiatif: a.scores.initiative,
        Kepemimpinan: a.scores.leadership,
        'Rata-rata': a.averageScore,
        Kategori: PERFORMANCE_CATEGORY_ID[a.category],
        Kelebihan: a.strengths,
        Kekurangan: a.weaknesses,
        'Catatan Manajer': a.managerComments || '-',
        Penilai: a.evaluatorName,
      })),
    );
  };

  const handleExportPDF = () => {
    exportToPDF(
      `Evaluasi_Kinerja_Rahasia_${new Date().toISOString().slice(0, 10)}.pdf`,
      'Laporan Evaluasi Kinerja (Rahasia)',
      `Departemen Food Service · Rata-rata: ${avgDept} / 100`,
      ['Periode', 'Karyawan', 'Seksi', 'Rata-rata', 'Kategori', 'Penilai'],
      filtered.map((a) => [
        a.periodMonth,
        a.employeeName,
        a.departmentSection,
        a.averageScore,
        PERFORMANCE_CATEGORY_ID[a.category],
        a.evaluatorName,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Evaluasi Kinerja Karyawan"
        subtitle="Modul rahasia manajemen · Penilaian 7 indikator (skala 1–100) dengan jejak audit otomatis."
        action={
          <>
            {filtered.length > 0 && (
              <>
                <button type="button" onClick={handleExportExcel} className={btnSecondaryClass}>
                  <Download className="w-4 h-4" />
                  <span>Excel</span>
                </button>
                <button type="button" onClick={handleExportPDF} className={btnSecondaryClass}>
                  <FileText className="w-4 h-4" />
                  <span>PDF</span>
                </button>
              </>
            )}
            <button type="button" onClick={openCreate} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              <span>Buat Evaluasi</span>
            </button>
          </>
        }
      />

      {/* Quiet confidentiality line */}
      <div className="flex items-center gap-2.5 text-xs text-slate-300 bg-[#172033] border border-[#293548] rounded-lg px-4 py-2.5">
        <Lock className="w-4 h-4 text-[#E5C158] shrink-0" />
        <span>
          Data rahasia: hanya Administrator, Manajer Departemen, dan Supervisor dengan otorisasi khusus yang dapat membuka serta mengelola halaman ini.
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <select
          value={selectedEmpFilter}
          onChange={(e) => setSelectedEmpFilter(e.target.value)}
          className={`${inputClass} w-auto min-w-[210px]`}
        >
          <option value="ALL">Semua Karyawan</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.fullName}
            </option>
          ))}
        </select>
        <select
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className={`${inputClass} w-auto min-w-[160px]`}
        >
          <option value="ALL">Semua Periode</option>
          {months.map((m) => (
            <option key={m} value={m}>
              {monthLabelID(m)}
            </option>
          ))}
        </select>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricBlock label="Total Penilaian" value={`${filtered.length}`} tone="default" />
        <MetricBlock
          label="Rata-rata Skor"
          value={avgDept > 0 ? `${avgDept}` : '-'}
          meta={avgDept > 0 ? PERFORMANCE_CATEGORY_ID[getPerformanceCategory(avgDept)] : 'Belum ada data'}
          tone="gold"
        />
        <MetricBlock
          label="Peringkat Tertinggi"
          value={ranking[0]?.name || '-'}
          meta={ranking[0] ? `Skor ${ranking[0].avg} · ${ranking[0].section}` : undefined}
          tone="blue"
        />
      </div>

      {/* Charts */}
      {filtered.length > 0 && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">Profil 7 Indikator Kinerja</h3>
            <p className="text-xs text-slate-400 mb-3">Rata-rata pencapaian pada seluruh indikator penilaian</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid stroke="#293548" />
                  <PolarAngleAxis dataKey="indikator" stroke="#94A3B8" fontSize={11} />
                  <Radar dataKey="nilai" stroke="#D4AF37" fill="#D4AF37" fillOpacity={0.28} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5">
            <h3 className="text-sm font-semibold text-slate-100 mb-1">Tren Skor Bulanan</h3>
            <p className="text-xs text-slate-400 mb-3">Perbandingan rata-rata performa antar bulan</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData}>
                  <CartesianGrid stroke="#1F2D45" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="bulan" stroke="#64748B" fontSize={11} />
                  <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: '#0F172A', border: '1px solid #293548', borderRadius: 8, fontSize: 12 }} />
                  <Bar dataKey="rata" name="Rata-rata Skor" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Ranking & History */}
      {filtered.length === 0 ? (
        <EmptyState
          title="Belum Ada Evaluasi Kinerja"
          description="Tambahkan penilaian karyawan untuk melihat peringkat, radar kompetensi, dan tren tahunan."
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1F2D45] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">Riwayat & Peringkat Evaluasi</h3>
            <span className="text-xs text-slate-400">Tercatat dengan jejak audit</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4">Periode</th>
                  <th className="py-3 px-4">Karyawan</th>
                  <th className="py-3 px-4 text-right">Rata-rata</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Kelebihan</th>
                  <th className="py-3 px-4">Area Pengembangan</th>
                  <th className="py-3 px-4">Penilai & Audit</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filtered.map((a) => (
                  <tr key={a.id} className="hover:bg-[#1E293B]/40 align-top">
                    <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap tabular-nums">
                      {monthLabelID(a.periodMonth)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-medium text-slate-100">{a.employeeName}</p>
                      <p className="text-xs text-slate-400">{a.departmentSection}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-100 tabular-nums">
                      {a.averageScore.toFixed(1)}
                    </td>
                    <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${catColor(a.category)}`}>
                      {PERFORMANCE_CATEGORY_ID[a.category]}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 max-w-[220px]">{a.strengths}</td>
                    <td className="py-3 px-4 text-xs text-slate-400 max-w-[220px]">{a.weaknesses}</td>
                    <td className="py-3 px-4 text-[11px] text-slate-400 whitespace-nowrap">
                      <p>{a.evaluatorName}</p>
                      <p className="text-slate-500">{formatDateTimeID(a.updatedAt)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(a)}
                          title="Ubah evaluasi"
                          className="p-1.5 rounded-md text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeleting(a)}
                            title="Hapus"
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Evaluation Form Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Ubah Evaluasi Kinerja' : 'Buat Evaluasi Kinerja Baru'}
        subtitle="Nilai setiap indikator antara 1 hingga 100. Skor rata-rata dan kategori dihitung otomatis."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Karyawan *">
              <select
                value={form.employeeId}
                disabled={Boolean(editing)}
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
            <InputField label="Periode Bulan *">
              <input
                type="month"
                required
                value={form.periodMonth}
                onChange={(e) => setForm({ ...form, periodMonth: e.target.value })}
                className={inputClass}
              />
            </InputField>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5 pt-2 border-t border-[#1F2D45]">
            {INDICATOR_FIELDS.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3 bg-[#0B1120] border border-[#1F2D45] rounded-lg px-3 py-2">
                <span className="text-xs text-slate-300">{f.label}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={form.scores[f.key]}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      scores: {
                        ...form.scores,
                        [f.key]: Math.min(100, Math.max(1, Number(e.target.value || 1))),
                      },
                    })
                  }
                  className="w-16 text-right font-mono text-sm font-semibold rounded bg-[#111827] border border-[#293548] px-2 py-1 text-[#E5C158] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 bg-[#172033] border border-[#D4AF37]/40 rounded-lg px-3 py-2">
              <span className="text-xs font-medium text-slate-200">Rata-rata Otomatis</span>
              <span className="font-mono text-sm font-semibold text-[#E5C158] tabular-nums">
                {previewAvg.toFixed(1)} · {PERFORMANCE_CATEGORY_ID[previewCat]}
              </span>
            </div>
          </div>

          <InputField label="Kelebihan Karyawan (Strengths) *">
            <textarea
              rows={2}
              required
              value={form.strengths}
              onChange={(e) => setForm({ ...form, strengths: e.target.value })}
              placeholder="Tuliskan pencapaian, sikap kerja positif, dan keunggulan kompetensi..."
              className={inputClass}
            />
          </InputField>
          <InputField label="Kelemahan / Area Pengembangan (Weaknesses) *">
            <textarea
              rows={2}
              required
              value={form.weaknesses}
              onChange={(e) => setForm({ ...form, weaknesses: e.target.value })}
              placeholder="Tuliskan aspek yang memerlukan perbaikan atau pelatihan..."
              className={inputClass}
            />
          </InputField>
          <InputField label="Catatan & Rekomendasi Manajer">
            <textarea
              rows={2}
              value={form.managerComments}
              onChange={(e) => setForm({ ...form, managerComments: e.target.value })}
              placeholder="Rekomendasi promosi, pelatihan, atau tindak lanjut..."
              className={inputClass}
            />
          </InputField>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : 'Simpan Evaluasi'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Evaluasi Kinerja"
        message={`Hapus dokumen evaluasi ${deleting?.employeeName} periode ${deleting?.periodMonth}?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
