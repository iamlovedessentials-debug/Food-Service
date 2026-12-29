import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CalendarClock,
  Download,
  FileText,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  ALL_SECTIONS,
  RAW_MATERIAL_CATEGORIES,
  RAW_MATERIAL_UNITS,
  type DepartmentSection,
  type RawMaterialCategory,
  type RawMaterialItem,
  type UserAccount,
} from '../../types';
import {
  exportToExcel,
  exportToPDF,
  formatDateID,
  getRawMaterialStatus,
  makeSafeDocId,
  todayISO,
} from '../../utils/format';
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

interface RawMaterialStockProps {
  user: UserAccount;
  items: RawMaterialItem[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type StockFilter = 'ALL' | 'overstock' | 'low_stock' | 'expiring' | 'normal';

const EMPTY_FORM = {
  itemCode: '',
  name: '',
  category: 'Bahan Bakery' as RawMaterialCategory,
  departmentSection: 'Bread and Donut' as DepartmentSection,
  unit: 'kg',
  currentStock: 0,
  minStock: 5,
  maxStock: 25,
  expiryDate: '',
  warningDaysBeforeExpiry: 14,
  supplier: '',
  storageLocation: '',
  notes: '',
};

export function RawMaterialStockModule({ user, items, onRefresh, notify }: RawMaterialStockProps) {
  const canEdit =
    user.role === 'admin' || user.role === 'department_manager' || user.role === 'supervisor';
  const canDelete = user.role === 'admin' || user.role === 'department_manager';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StockFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RawMaterialItem | null>(null);
  const [deleting, setDeleting] = useState<RawMaterialItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  const enriched = useMemo(
    () => items.map((item) => ({ item, status: getRawMaterialStatus(item) })),
    [items],
  );

  const counts = useMemo(() => {
    let overstock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    let expiring = 0;
    let expired = 0;
    let normal = 0;
    for (const { status } of enriched) {
      if (status.isOverstock) overstock++;
      if (status.isLowStock) lowStock++;
      if (status.isOutOfStock) outOfStock++;
      if (status.isExpired) expired++;
      if (status.isExpiringSoon || status.isExpired) expiring++;
      if (!status.hasAlert) normal++;
    }
    return { total: enriched.length, overstock, lowStock, outOfStock, expiring, expired, normal };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter(({ item, status }) => {
        if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
        if (sectionFilter !== 'ALL' && item.departmentSection !== sectionFilter) return false;
        if (statusFilter === 'overstock' && !status.isOverstock) return false;
        if (statusFilter === 'low_stock' && !status.isLowStock) return false;
        if (statusFilter === 'expiring' && !(status.isExpiringSoon || status.isExpired)) return false;
        if (statusFilter === 'normal' && status.hasAlert) return false;
        if (q) {
          const hay = `${item.itemCode} ${item.name} ${item.supplier || ''} ${item.storageLocation || ''} ${item.category}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Prioritize urgent alerts first (expired / out of stock / low stock / expiring / overstock)
        const rank = (s: typeof a.status) => {
          if (s.isExpired || s.isOutOfStock) return 0;
          if (s.isLowStock || s.isExpiringSoon) return 1;
          if (s.isOverstock) return 2;
          return 3;
        };
        return rank(a.status) - rank(b.status) || a.item.name.localeCompare(b.item.name);
      });
  }, [enriched, categoryFilter, sectionFilter, statusFilter, search]);

  const openCreate = () => {
    setEditing(null);
    const nextNum = String(items.length + 1).padStart(3, '0');
    setForm({
      ...EMPTY_FORM,
      itemCode: `RM-${nextNum}`,
      departmentSection: user.role === 'supervisor' ? user.departmentSection : 'Bread and Donut',
    });
    setModalOpen(true);
  };

  const openEdit = (item: RawMaterialItem) => {
    setEditing(item);
    setForm({
      itemCode: item.itemCode,
      name: item.name,
      category: item.category,
      departmentSection: item.departmentSection,
      unit: item.unit,
      currentStock: item.currentStock,
      minStock: item.minStock,
      maxStock: item.maxStock,
      expiryDate: item.expiryDate || '',
      warningDaysBeforeExpiry: item.warningDaysBeforeExpiry || 14,
      supplier: item.supplier || '',
      storageLocation: item.storageLocation || '',
      notes: item.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;

    const itemCode = form.itemCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const name = form.name.trim();
    const unit = form.unit.trim();
    const currentStock = Math.max(0, Number(form.currentStock));
    const minStock = Math.max(0, Number(form.minStock));
    const maxStock = Math.max(0, Number(form.maxStock));
    const warningDays = Math.min(365, Math.max(1, Math.round(Number(form.warningDaysBeforeExpiry) || 14)));

    if (!itemCode || !name || !unit) {
      notify('error', 'Kode bahan, nama bahan, dan satuan wajib diisi.');
      return;
    }
    if (!Number.isFinite(currentStock) || !Number.isFinite(minStock) || !Number.isFinite(maxStock)) {
      notify('error', 'Nilai stok harus berupa angka yang valid.');
      return;
    }
    if (maxStock > 0 && maxStock < minStock) {
      notify('error', 'Batas maksimum (overstock) tidak boleh lebih kecil dari batas minimum.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = editing ? editing.id : makeSafeDocId('rm', `${itemCode}_${Date.now().toString(36)}`);
      await saveDocument(
        'rawMaterialStock',
        id,
        {
          itemCode,
          name,
          category: form.category,
          departmentSection: form.departmentSection,
          unit,
          currentStock,
          minStock,
          maxStock,
          expiryDate: form.expiryDate || undefined,
          warningDaysBeforeExpiry: warningDays,
          supplier: form.supplier.trim() || undefined,
          storageLocation: form.storageLocation.trim() || undefined,
          notes: form.notes.trim() || undefined,
          updatedByUid: user.uid,
          updatedByName: user.displayName,
          isDemo: editing ? editing.isDemo : false,
          createdAt: editing?.createdAt || now,
          updatedAt: now,
        },
        !editing,
      );
      await logAudit({
        action: editing ? 'UPDATE_RAW_MATERIAL' : 'CREATE_RAW_MATERIAL',
        module: 'Stok Bahan Baku',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menambahkan'} stok ${name} (${currentStock} ${unit})${form.expiryDate ? ` · ED ${form.expiryDate}` : ''}.`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setModalOpen(false);
      notify('success', editing ? 'Data bahan baku berhasil diperbarui.' : 'Bahan baku baru berhasil ditambahkan.');
    } catch {
      notify('error', 'Gagal menyimpan data bahan baku. Periksa hak akses Anda.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAdjust = async (item: RawMaterialItem, delta: number) => {
    if (!canEdit) return;
    const nextVal = Math.max(0, Math.round((item.currentStock + delta) * 100) / 100);
    if (nextVal === item.currentStock) return;
    setAdjustingId(item.id);
    try {
      await saveDocument(
        'rawMaterialStock',
        item.id,
        {
          itemCode: item.itemCode,
          name: item.name,
          category: item.category,
          departmentSection: item.departmentSection,
          unit: item.unit,
          currentStock: nextVal,
          minStock: item.minStock,
          maxStock: item.maxStock,
          expiryDate: item.expiryDate || undefined,
          warningDaysBeforeExpiry: item.warningDaysBeforeExpiry || 14,
          supplier: item.supplier || undefined,
          storageLocation: item.storageLocation || undefined,
          notes: item.notes || undefined,
          updatedByUid: user.uid,
          updatedByName: user.displayName,
          isDemo: item.isDemo,
          createdAt: item.createdAt,
          updatedAt: new Date().toISOString(),
        },
        false,
      );
      await onRefresh();
      notify('success', `Stok ${item.name} diperbarui menjadi ${nextVal} ${item.unit}.`);
    } catch {
      notify('error', 'Gagal memperbarui jumlah stok.');
    } finally {
      setAdjustingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting || !canDelete) return;
    setSaving(true);
    try {
      await removeDocument('rawMaterialStock', deleting.id);
      await logAudit({
        action: 'DELETE_RAW_MATERIAL',
        module: 'Stok Bahan Baku',
        entityId: deleting.id,
        summary: `Menghapus bahan baku ${deleting.name} (${deleting.itemCode}).`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setDeleting(null);
      notify('success', 'Data bahan baku berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus bahan baku.');
    } finally {
      setSaving(false);
    }
  };

  const buildExportRows = () =>
    filtered.map(({ item, status }) => ({
      Kode: item.itemCode,
      'Nama Bahan': item.name,
      Kategori: item.category,
      Seksi: item.departmentSection,
      'Stok Saat Ini': item.currentStock,
      Satuan: item.unit,
      'Batas Minimum': item.minStock,
      'Batas Maksimum': item.maxStock,
      'Tanggal Kadaluarsa': item.expiryDate || '-',
      'Sisa Hari ED': status.daysToExpiry === null ? '-' : status.daysToExpiry,
      Status: status.labels.join(', '),
      Lokasi: item.storageLocation || '-',
      Supplier: item.supplier || '-',
    }));

  const handleExportExcel = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    exportToExcel(`Stok_Bahan_Baku_${todayISO()}.xlsx`, 'Stok Bahan Baku', rows);
  };

  const handleExportPDF = () => {
    const rows = buildExportRows();
    if (rows.length === 0) return;
    const cols = Object.keys(rows[0]);
    exportToPDF(
      `Stok_Bahan_Baku_${todayISO()}.pdf`,
      'Laporan Monitoring Stok Bahan Baku',
      `Dicetak: ${todayISO()} · ${rows.length} item`,
      cols,
      rows.map((r) => cols.map((c) => r[c as keyof typeof r])),
    );
  };

  const statusTabClass = (active: boolean) =>
    `px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
      active
        ? 'bg-[#D4AF37] text-[#0B1120] font-semibold'
        : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E293B]/60'
    }`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Monitoring Stok Bahan Baku"
        subtitle="Pantau item overstock, stok minimum/habis, serta bahan baku yang mendekati tanggal kadaluarsa."
        action={
          <>
            {filtered.length > 0 && (
              <>
                <button type="button" onClick={handleExportPDF} className={btnSecondaryClass}>
                  <FileText className="w-4 h-4" />
                  <span>PDF</span>
                </button>
                <button type="button" onClick={handleExportExcel} className={btnSecondaryClass}>
                  <Download className="w-4 h-4" />
                  <span>Excel</span>
                </button>
              </>
            )}
            {canEdit && (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Tambah Bahan</span>
              </button>
            )}
          </>
        }
      />

      {!canEdit && (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] px-4 py-3 text-xs text-slate-300">
          Mode baca saja. Hanya Administrator, Manajer Departemen, dan Supervisor yang dapat menambah atau memperbarui jumlah stok serta tanggal kadaluarsa.
        </div>
      )}

      {/* Clickable Summary Alert Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`rounded-xl bg-[#111827] border p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'ALL'
              ? 'border-[#D4AF37] ring-1 ring-[#D4AF37]/30'
              : 'border-[#1F2D45] hover:border-[#293548]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Total Item Terpantau</span>
            <Package className="w-4 h-4 text-[#E5C158]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {counts.total}
          </p>
          <p className="mt-1 text-xs text-slate-400">{counts.normal} item dalam kondisi normal</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('overstock')}
          className={`rounded-xl bg-[#111827] border p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'overstock'
              ? 'border-indigo-400 ring-1 ring-indigo-400/30'
              : 'border-[#1F2D45] hover:border-indigo-500/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Item Overstock</span>
            <ArrowUpCircle className="w-4 h-4 text-indigo-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-indigo-300 tabular-nums">
            {counts.overstock}
          </p>
          <p className="mt-1 text-xs text-slate-400">Melebihi batas maksimum</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('low_stock')}
          className={`rounded-xl bg-[#111827] border p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'low_stock'
              ? 'border-rose-400 ring-1 ring-rose-400/30'
              : 'border-[#1F2D45] hover:border-rose-500/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Stok Minimum / Habis</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-rose-300 tabular-nums">
            {counts.lowStock}
          </p>
          <p className="mt-1 text-xs text-slate-400">{counts.outOfStock} item stok habis (0)</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('expiring')}
          className={`rounded-xl bg-[#111827] border p-4 text-left transition-all cursor-pointer ${
            statusFilter === 'expiring'
              ? 'border-amber-400 ring-1 ring-amber-400/30'
              : 'border-[#1F2D45] hover:border-amber-500/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Mendekati Kadaluarsa</span>
            <CalendarClock className="w-4 h-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-300 tabular-nums">
            {counts.expiring}
          </p>
          <p className="mt-1 text-xs text-slate-400">{counts.expired} item sudah melewati ED</p>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#111827] border border-[#1F2D45]">
          <button type="button" onClick={() => setStatusFilter('ALL')} className={statusTabClass(statusFilter === 'ALL')}>
            Semua ({counts.total})
          </button>
          <button type="button" onClick={() => setStatusFilter('overstock')} className={statusTabClass(statusFilter === 'overstock')}>
            Overstock ({counts.overstock})
          </button>
          <button type="button" onClick={() => setStatusFilter('low_stock')} className={statusTabClass(statusFilter === 'low_stock')}>
            Stok Minimum ({counts.lowStock})
          </button>
          <button type="button" onClick={() => setStatusFilter('expiring')} className={statusTabClass(statusFilter === 'expiring')}>
            Mendekati ED ({counts.expiring})
          </button>
          <button type="button" onClick={() => setStatusFilter('normal')} className={statusTabClass(statusFilter === 'normal')}>
            Normal ({counts.normal})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1 sm:flex-none">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode, nama, supplier..."
              className={`${inputClass} pl-9`}
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={`${inputClass} w-auto`}
          >
            <option value="ALL">Semua Kategori</option>
            {RAW_MATERIAL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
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
        </div>
      </div>

      {/* Stock Table */}
      {filtered.length === 0 ? (
        <EmptyState
          title={items.length === 0 ? 'Belum Ada Data Stok Bahan Baku' : 'Tidak Ada Item yang Sesuai'}
          description={
            items.length === 0
              ? 'Tambahkan item bahan baku secara manual untuk mulai memantau overstock, stok minimum, dan tanggal kadaluarsa.'
              : 'Coba ubah filter status, kategori, atau kata kunci pencarian.'
          }
          action={
            items.length === 0 && canEdit ? (
              <button type="button" onClick={openCreate} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Tambah Bahan Pertama</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1F2D45] bg-[#0F172A] text-xs font-medium text-slate-400">
                  <th className="py-3 px-4 min-w-[220px]">Bahan Baku</th>
                  <th className="py-3 px-4 whitespace-nowrap">Seksi &amp; Kategori</th>
                  <th className="py-3 px-4 min-w-[180px]">Stok Saat Ini</th>
                  <th className="py-3 px-4 whitespace-nowrap text-center">Min / Max</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kadaluarsa (ED)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  {canEdit && <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1F2D45]">
                {filtered.map(({ item, status }) => {
                  const denom = item.maxStock > 0 ? item.maxStock : Math.max(item.minStock * 2, item.currentStock, 1);
                  const pct = Math.min(100, Math.round((item.currentStock / denom) * 100));
                  const barColor = status.isOutOfStock
                    ? 'bg-rose-500'
                    : status.isLowStock
                      ? 'bg-rose-400'
                      : status.isOverstock
                        ? 'bg-indigo-400'
                        : 'bg-emerald-400';

                  return (
                    <tr key={item.id} className="hover:bg-[#1E293B]/30 align-top">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-[#E5C158] bg-[#D4AF37]/10 border border-[#D4AF37]/25 px-1.5 py-0.5 rounded">
                            {item.itemCode}
                          </span>
                          <p className="font-medium text-slate-100">{item.name}</p>
                        </div>
                        {(item.storageLocation || item.supplier) && (
                          <p className="text-[11px] text-slate-400 mt-1">
                            {[item.storageLocation, item.supplier].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="text-xs text-slate-200">{item.departmentSection}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">{item.category}</p>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-100 tabular-nums">
                            {item.currentStock} <span className="text-xs font-normal text-slate-400">{item.unit}</span>
                          </span>
                          {canEdit && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={adjustingId === item.id || item.currentStock <= 0}
                                onClick={() => handleQuickAdjust(item, -1)}
                                title="Kurangi 1"
                                aria-label={`Kurangi stok ${item.name}`}
                                className="w-6 h-6 rounded bg-[#0B1120] border border-[#293548] hover:border-rose-400/60 text-slate-300 hover:text-rose-300 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={adjustingId === item.id}
                                onClick={() => handleQuickAdjust(item, 1)}
                                title="Tambah 1"
                                aria-label={`Tambah stok ${item.name}`}
                                className="w-6 h-6 rounded bg-[#0B1120] border border-[#293548] hover:border-emerald-400/60 text-slate-300 hover:text-emerald-300 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#1E293B] overflow-hidden">
                          <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.max(pct, item.currentStock > 0 ? 4 : 0)}%` }} />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap font-mono text-xs text-slate-300 tabular-nums">
                        {item.minStock} / {item.maxStock > 0 ? item.maxStock : '-'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.expiryDate ? (
                          <div>
                            <p className="text-xs text-slate-200 tabular-nums">{formatDateID(item.expiryDate)}</p>
                            {status.daysToExpiry !== null && (
                              <p
                                className={`text-[11px] mt-0.5 tabular-nums ${
                                  status.isExpired
                                    ? 'text-rose-400 font-medium'
                                    : status.isExpiringSoon
                                      ? 'text-amber-400 font-medium'
                                      : 'text-slate-400'
                                }`}
                              >
                                {status.isExpired
                                  ? `Lewat ${Math.abs(status.daysToExpiry)} hari`
                                  : status.daysToExpiry === 0
                                    ? 'Kadaluarsa hari ini'
                                    : `${status.daysToExpiry} hari lagi`}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">Tidak ada ED</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1">
                          {status.isExpired && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/35">
                              Kadaluarsa
                            </span>
                          )}
                          {!status.isExpired && status.isExpiringSoon && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/35">
                              Mendekati ED
                            </span>
                          )}
                          {status.isOutOfStock && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/20 text-rose-300 border border-rose-500/35">
                              Stok Habis
                            </span>
                          )}
                          {!status.isOutOfStock && status.isLowStock && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30">
                              Stok Minimum
                            </span>
                          )}
                          {status.isOverstock && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-500/15 text-indigo-300 border border-indigo-500/35">
                              Overstock
                            </span>
                          )}
                          {!status.hasAlert && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Normal
                            </span>
                          )}
                        </div>
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              title="Edit stok & tanggal kadaluarsa"
                              aria-label={`Edit ${item.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleting(item)}
                                title="Hapus item"
                                aria-label={`Hapus ${item.name}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-[#1F2D45] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Menampilkan {filtered.length} dari {items.length} item bahan baku</span>
            <span>Diurutkan otomatis berdasarkan tingkat urgensi (Kadaluarsa / Habis → Minimum / Mendekati ED → Overstock → Normal)</span>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Stok & Kadaluarsa Bahan Baku' : 'Tambah Bahan Baku Baru'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <InputField label="Kode Bahan *">
              <input
                type="text"
                required
                value={form.itemCode}
                onChange={(e) => setForm({ ...form, itemCode: e.target.value })}
                placeholder="RM-101"
                className={inputClass}
              />
            </InputField>
            <div className="sm:col-span-2">
              <InputField label="Nama Bahan Baku *">
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Contoh: Tepung Terigu Protein Tinggi"
                  className={inputClass}
                />
              </InputField>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <InputField label="Kategori *">
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as RawMaterialCategory })}
                className={inputClass}
              >
                {RAW_MATERIAL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Seksi *">
              <select
                value={form.departmentSection}
                onChange={(e) => setForm({ ...form, departmentSection: e.target.value as DepartmentSection })}
                className={inputClass}
              >
                {ALL_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Satuan *">
              <input
                list="rm-unit-list"
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="kg, liter, sak..."
                className={inputClass}
              />
              <datalist id="rm-unit-list">
                {RAW_MATERIAL_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-3.5 rounded-xl bg-[#0B1120] border border-[#1F2D45]">
            <InputField label="Stok Saat Ini *">
              <input
                type="number"
                step="any"
                min={0}
                required
                value={form.currentStock}
                onChange={(e) => setForm({ ...form, currentStock: Number(e.target.value) })}
                className={inputClass}
              />
            </InputField>
            <InputField label="Batas Minimum *">
              <input
                type="number"
                step="any"
                min={0}
                required
                value={form.minStock}
                onChange={(e) => setForm({ ...form, minStock: Number(e.target.value) })}
                className={inputClass}
              />
              <p className="text-[11px] text-slate-500 mt-1">Peringatan stok menipis</p>
            </InputField>
            <InputField label="Batas Maksimum (Overstock)">
              <input
                type="number"
                step="any"
                min={0}
                value={form.maxStock}
                onChange={(e) => setForm({ ...form, maxStock: Number(e.target.value) })}
                className={inputClass}
              />
              <p className="text-[11px] text-slate-500 mt-1">Isi 0 jika tanpa batas</p>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="Tanggal Kadaluarsa (ED)">
              <input
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                className={inputClass}
              />
              <p className="text-[11px] text-slate-500 mt-1">Kosongkan untuk kemasan/non-ED</p>
            </InputField>
            <InputField label="Pengingat Sebelum ED (hari)">
              <input
                type="number"
                min={1}
                max={365}
                value={form.warningDaysBeforeExpiry}
                onChange={(e) => setForm({ ...form, warningDaysBeforeExpiry: Number(e.target.value) })}
                className={inputClass}
              />
              <p className="text-[11px] text-slate-500 mt-1">Default 14 hari sebelum kadaluarsa</p>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <InputField label="Lokasi Penyimpanan">
              <input
                type="text"
                value={form.storageLocation}
                onChange={(e) => setForm({ ...form, storageLocation: e.target.value })}
                placeholder="Contoh: Chiller Cake #1 / Gudang Kering"
                className={inputClass}
              />
            </InputField>
            <InputField label="Supplier">
              <input
                type="text"
                value={form.supplier}
                onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                placeholder="Nama pemasok"
                className={inputClass}
              />
            </InputField>
          </div>

          <InputField label="Catatan">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Catatan tambahan FIFO, pemesanan ulang, atau tindakan khusus"
              className={inputClass}
            />
          </InputField>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Simpan Bahan'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Bahan Baku"
        message={`Hapus "${deleting?.name}" (${deleting?.itemCode}) dari daftar monitoring stok?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
