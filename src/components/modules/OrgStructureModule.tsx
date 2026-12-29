import React, { useMemo, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Upload, X } from 'lucide-react';
import {
  ALL_SECTIONS,
  GENERATED_ASSETS,
  type DepartmentSection,
  type Employee,
  type OrgPosition,
  type UserAccount,
} from '../../types';
import { logAudit, removeDocument, saveDocument } from '../../lib/firestoreService';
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

interface OrgProps {
  user: UserAccount;
  positions: OrgPosition[];
  employees: Employee[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PRESET_AVATARS = [
  { label: 'Tanpa Foto (Inisial)', url: '' },
  { label: 'Potret Manajer', url: GENERATED_ASSETS.avatarManager },
  { label: 'Potret Bread & Donut', url: GENERATED_ASSETS.avatarBakery },
  { label: 'Potret Hot Food', url: GENERATED_ASSETS.avatarMeat },
  { label: 'Potret Cake & Pastry', url: GENERATED_ASSETS.avatarProduce },
];

export function OrgStructureModule({ user, positions, employees, onRefresh, notify }: OrgProps) {
  const canManage = user.role === 'admin' || user.role === 'department_manager';
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<OrgPosition | null>(null);
  const [deleting, setDeleting] = useState<OrgPosition | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
      notify('success', 'Foto berhasil diunggah. Klik Simpan untuk menerapkan perubahan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal mengunggah foto.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const [form, setForm] = useState({
    title: '',
    employeeId: '',
    employeeName: '',
    photoUrl: '',
    departmentSection: 'Bread and Donut' as DepartmentSection,
    parentPositionId: '',
    level: 1,
    sortOrder: 1,
  });

  const childrenMap = useMemo(() => {
    const map = new Map<string, OrgPosition[]>();
    positions.forEach((p) => {
      const parentKey = p.parentPositionId || '__root__';
      const arr = map.get(parentKey) || [];
      arr.push(p);
      map.set(parentKey, arr);
    });
    map.forEach((arr) => arr.sort((a, b) => a.sortOrder - b.sortOrder));
    return map;
  }, [positions]);

  const managers = useMemo(
    () =>
      positions
        .filter((p) => p.level === 0)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.employeeName.localeCompare(b.employeeName)),
    [positions],
  );

  const supervisors = useMemo(
    () =>
      positions
        .filter((p) => p.level === 1)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.employeeName.localeCompare(b.employeeName)),
    [positions],
  );

  const staffList = useMemo(
    () =>
      positions
        .filter((p) => p.level >= 2)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.employeeName.localeCompare(b.employeeName)),
    [positions],
  );

  const staffSections = useMemo(() => {
    const coreSections: DepartmentSection[] = ['Bread and Donut', 'Cake', 'Pastry', 'Hot Food'];
    const usedSections = new Set<DepartmentSection>([
      ...supervisors.map((s) => s.departmentSection),
      ...staffList.map((s) => s.departmentSection),
    ]);
    return ALL_SECTIONS.filter(
      (sec) => coreSections.includes(sec) || usedSections.has(sec),
    ).map((sec) => ({
      section: sec,
      supervisor: supervisors.find((s) => s.departmentSection === sec),
      members: staffList.filter((m) => m.departmentSection === sec),
    }));
  }, [supervisors, staffList]);

  const roots = managers;

  const openCreate = (parent?: OrgPosition) => {
    setEditing(null);
    setForm({
      title: '',
      employeeId: '',
      employeeName: '',
      photoUrl: '',
      departmentSection: parent?.departmentSection || 'Food Service Management',
      parentPositionId: parent?.id || '',
      level: parent ? parent.level + 1 : 0,
      sortOrder: (parent ? (childrenMap.get(parent.id) || []).length : roots.length) + 1,
    });
    setModalOpen(true);
  };

  const openEdit = (pos: OrgPosition) => {
    setEditing(pos);
    setForm({
      title: pos.title,
      employeeId: pos.employeeId || '',
      employeeName: pos.employeeName,
      photoUrl: pos.photoUrl || '',
      departmentSection: pos.departmentSection,
      parentPositionId: pos.parentPositionId || '',
      level: pos.level,
      sortOrder: pos.sortOrder,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.employeeName.trim()) {
      notify('error', 'Nama posisi dan nama pemegang jabatan wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const id = editing ? editing.id : `org_${Date.now()}`;
      const parentPos = positions.find((p) => p.id === form.parentPositionId);
      const level = parentPos ? parentPos.level + 1 : 0;
      await saveDocument(
        'orgPositions',
        id,
        {
          title: form.title.trim(),
          employeeId: form.employeeId.trim(),
          employeeName: form.employeeName.trim(),
          photoUrl: form.photoUrl.trim(),
          departmentSection: form.departmentSection,
          parentPositionId: form.parentPositionId.trim(),
          level,
          sortOrder: Number(form.sortOrder) || 1,
          isDemo: editing ? editing.isDemo : false,
        },
        !editing,
      );
      await logAudit({
        action: editing ? 'UPDATE_ORG' : 'CREATE_ORG',
        module: 'Struktur Organisasi',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menambahkan'} posisi ${form.title} (${form.employeeName}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', 'Struktur organisasi berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan posisi organisasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('orgPositions', deleting.id);
      await onRefresh();
      setDeleting(null);
      notify('success', 'Posisi organisasi berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus posisi organisasi.');
    } finally {
      setSaving(false);
    }
  };

  const renderActions = (node: OrgPosition, compact = false) =>
    canManage ? (
      <div
        className={`flex items-center justify-end gap-1 ${
          compact ? 'mt-2 pt-2 border-t border-[#1F2D45]/80' : 'mt-4 pt-3 border-t border-[#1F2D45]'
        }`}
      >
        {node.level < 2 && (
          <button
            type="button"
            onClick={() => openCreate(node)}
            title="Tambah bawahan"
            className="p-1.5 rounded-md text-slate-400 hover:text-emerald-400 hover:bg-[#1E293B] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => openEdit(node)}
          title="Ubah posisi"
          className="p-1.5 rounded-md text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setDeleting(node)}
          title="Hapus posisi"
          className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    ) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Struktur Organisasi"
        subtitle="Hierarki jabatan departemen Food Service: Manager (puncak), Supervisor (tengah), dan Staff (dikelompokkan per seksi)."
        action={
          canManage ? (
            <button type="button" onClick={() => openCreate()} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              <span>Tambah Posisi</span>
            </button>
          ) : undefined
        }
      />

      {positions.length === 0 ? (
        <EmptyState
          title="Struktur Organisasi Belum Tersedia"
          description="Tambahkan posisi Department Manager terlebih dahulu untuk membangun bagan organisasi."
          action={
            canManage ? (
              <button type="button" onClick={() => openCreate()} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Tambah Posisi Utama</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-2xl bg-[#0D1424] border border-[#1F2D45] p-5 sm:p-8 space-y-0">
          {/* Tier 1: Manager (Largest, Top) */}
          <div className="flex flex-col items-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#E5C158] mb-3">
              Manager
            </p>
            {managers.length === 0 ? (
              <p className="text-xs text-slate-400 rounded-xl border border-dashed border-[#293548] px-6 py-4">
                Belum ada posisi Manager.
              </p>
            ) : (
              <div className="flex flex-wrap justify-center gap-6 w-full">
                {managers.map((mgr) => (
                  <div
                    key={mgr.id}
                    className="w-full max-w-md rounded-2xl bg-gradient-to-br from-[#172236] via-[#131D30] to-[#0F172A] border-2 border-[#D4AF37]/70 shadow-xl shadow-[#D4AF37]/10 p-6"
                  >
                    <div className="flex items-center gap-5">
                      <div className="shrink-0 rounded-2xl p-0.5 bg-gradient-to-br from-[#E5C158] to-[#9A7B1C]">
                        <Avatar
                          src={mgr.photoUrl}
                          name={mgr.employeeName}
                          size="xl"
                          className="rounded-[14px]"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-[#0B1120] bg-[#E5C158] px-2 py-0.5 rounded">
                          Manager
                        </span>
                        <h3 className="text-xl font-bold text-white leading-tight truncate">
                          {mgr.employeeName}
                        </h3>
                        <p className="text-sm font-semibold text-[#E5C158] truncate">
                          {mgr.title}
                        </p>
                        <p className="text-xs text-slate-300 truncate">{mgr.departmentSection}</p>
                      </div>
                    </div>
                    {renderActions(mgr)}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Connector: Manager -> Supervisors */}
          {(supervisors.length > 0 || staffList.length > 0) && (
            <div className="flex flex-col items-center py-2" aria-hidden="true">
              <div className="w-0.5 h-8 bg-gradient-to-b from-[#D4AF37]/70 to-sky-400/50" />
              <div className="w-2.5 h-2.5 rounded-full bg-sky-400/70 ring-4 ring-sky-400/15" />
              <div className="w-full max-w-4xl h-px bg-gradient-to-r from-transparent via-sky-400/40 to-transparent mt-0" />
            </div>
          )}

          {/* Tier 2: Supervisors (Medium, Below Manager) */}
          {supervisors.length > 0 && (
            <div className="flex flex-col items-center pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-400 mb-4">
                Supervisor
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full">
                {supervisors.map((sup) => (
                  <div
                    key={sup.id}
                    className="rounded-xl bg-[#111827] border border-sky-400/45 shadow-lg shadow-black/25 p-4 flex flex-col justify-between hover:border-sky-400/80 transition-colors"
                  >
                    <div className="flex items-center gap-3.5">
                      <Avatar
                        src={sup.photoUrl}
                        name={sup.employeeName}
                        size="lg"
                        className="rounded-xl shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                          Supervisor
                        </p>
                        <p className="text-base font-semibold text-slate-100 truncate leading-snug">
                          {sup.employeeName}
                        </p>
                        <p className="text-xs font-medium text-[#E5C158] truncate">{sup.title}</p>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {sup.departmentSection}
                        </p>
                      </div>
                    </div>
                    {renderActions(sup, true)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Connector: Supervisors -> Staff Grouped by Section */}
          {staffSections.length > 0 && (
            <div className="flex flex-col items-center py-4" aria-hidden="true">
              <div className="w-0.5 h-6 bg-gradient-to-b from-sky-400/50 to-[#293548]" />
              <div className="w-full h-px bg-gradient-to-r from-transparent via-[#293548] to-transparent" />
            </div>
          )}

          {/* Tier 3: Staff (Grouped by Section / Department) */}
          {staffSections.length > 0 && (
            <div className="space-y-4">
              <div className="text-center">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                  Staff per Seksi / Departemen
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                {staffSections.map(({ section, supervisor, members }) => (
                  <section
                    key={section}
                    className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#1F2D45]">
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-slate-100 truncate">{section}</h4>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {supervisor
                            ? `SPV: ${supervisor.employeeName}`
                            : `${members.length} staf`}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-[#E5C158] shrink-0 tabular-nums">
                        {members.length} staf
                      </span>
                    </div>

                    {members.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-4 rounded-lg bg-[#111827]/60 border border-dashed border-[#1F2D45]">
                        Belum ada staf terdaftar.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {members.map((staff) => (
                          <div
                            key={staff.id}
                            className="rounded-lg bg-[#111827] border border-[#1F2D45] p-3 hover:border-[#293548] transition-colors"
                          >
                            <div className="flex items-center gap-2.5">
                              <Avatar src={staff.photoUrl} name={staff.employeeName} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-slate-100 truncate">
                                  {staff.employeeName}
                                </p>
                                <p className="text-[11px] text-slate-400 truncate">
                                  {staff.title}
                                </p>
                              </div>
                            </div>
                            {renderActions(staff, true)}
                          </div>
                        ))}
                      </div>
                    )}

                    {canManage && supervisor && (
                      <button
                        type="button"
                        onClick={() => openCreate(supervisor)}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-dashed border-[#293548] text-xs font-medium text-slate-400 hover:text-[#E5C158] hover:border-[#D4AF37]/50 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tambah Staff</span>
                      </button>
                    )}
                  </section>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Ubah Posisi Organisasi' : 'Tambah Posisi Organisasi'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <InputField label="Pilih dari Data Karyawan (Opsional)">
            <select
              value={form.employeeId}
              onChange={(e) => {
                const emp = employees.find((x) => x.id === e.target.value);
                if (emp) {
                  setForm({
                    ...form,
                    employeeId: emp.id,
                    employeeName: emp.fullName,
                    title: form.title || emp.jobPosition,
                    departmentSection: emp.departmentSection,
                    photoUrl: emp.photoUrl || form.photoUrl,
                  });
                } else {
                  setForm({ ...form, employeeId: '' });
                }
              }}
              className={inputClass}
            >
              <option value="">-- Isi manual atau pilih karyawan --</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.jobPosition})
                </option>
              ))}
            </select>
          </InputField>

          <InputField label="Nama Pemegang Jabatan *">
            <input
              type="text"
              required
              value={form.employeeName}
              onChange={(e) => setForm({ ...form, employeeName: e.target.value })}
              className={inputClass}
            />
          </InputField>

          <InputField label="Nama Jabatan / Posisi *">
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Contoh: Pastry Supervisor"
              className={inputClass}
            />
          </InputField>

          <div className="grid sm:grid-cols-2 gap-4">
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
            <InputField label="Atasan Langsung (Parent)">
              <select
                value={form.parentPositionId}
                onChange={(e) => setForm({ ...form, parentPositionId: e.target.value })}
                className={inputClass}
              >
                <option value="">Posisi Puncak (Top Level)</option>
                {positions
                  .filter((p) => p.id !== editing?.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} — {p.employeeName}
                    </option>
                  ))}
              </select>
            </InputField>
          </div>

          <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-3.5 space-y-3">
            <div className="flex items-center gap-3.5">
              <Avatar src={form.photoUrl} name={form.employeeName || form.title || 'P'} size="lg" />
              <div className="flex-1 min-w-0 space-y-2">
                <p className="text-xs font-medium text-slate-300">Foto Profil</p>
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
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Atau Pilih Preset Foto">
              <select
                value={PRESET_AVATARS.some((a) => a.url === form.photoUrl) ? form.photoUrl : '__custom'}
                onChange={(e) => {
                  if (e.target.value !== '__custom') setForm({ ...form, photoUrl: e.target.value });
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
            <InputField label="Urutan Tampil">
              <input
                type="number"
                min="1"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                className={inputClass}
              />
            </InputField>
          </div>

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
        title="Hapus Posisi Organisasi"
        message={`Hapus posisi ${deleting?.title} (${deleting?.employeeName}) dari struktur organisasi?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
