import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Heart,
  ImagePlus,
  Search,
  Trash2,
  Upload,
  X,
  Calendar,
} from 'lucide-react';
import {
  GALLERY_CATEGORIES,
  ROLE_LABELS_ID,
  type ActivityPhoto,
  type GalleryCategory,
  type UserAccount,
  type UserRole,
} from '../../types';
import {
  compressImageFile,
  formatDateID,
  safeImageUrl,
  todayISO,
} from '../../utils/format';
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

interface ActivityGalleryProps {
  user: UserAccount;
  photos: ActivityPhoto[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ActivityGalleryModule({
  user,
  photos,
  onRefresh,
  notify,
}: ActivityGalleryProps) {
  const isMgrOrAdmin = user.role === 'admin' || user.role === 'department_manager';
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | GalleryCategory>('ALL');
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [processingImg, setProcessingImg] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState<ActivityPhoto | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    title: '',
    caption: '',
    category: 'Kegiatan Tim' as GalleryCategory,
    activityDate: todayISO(),
    imageUrl: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return photos.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.caption || '').toLowerCase().includes(q) ||
        p.uploaderName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [photos, categoryFilter, search]);

  const activePhoto = lightboxIdx !== null ? filtered[lightboxIdx] : null;

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((i) => (i === null ? null : (i + 1) % filtered.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((i) => (i === null ? null : (i - 1 + filtered.length) % filtered.length));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, filtered.length]);

  const resetForm = () => {
    setForm({
      title: '',
      caption: '',
      category: 'Kegiatan Tim',
      activityDate: todayISO(),
      imageUrl: '',
    });
  };

  const handleSelectedFile = async (file?: File) => {
    if (!file) return;
    setProcessingImg(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'landscape',
        maxWidth: 1200,
        maxHeight: 800,
        maxChars: 320000,
        maxFileBytes: 8 * 1024 * 1024,
      });
      setForm((prev) => ({
        ...prev,
        imageUrl: dataUrl,
        title: prev.title || file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').slice(0, 60),
      }));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setProcessingImg(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.imageUrl) {
      notify('error', 'Pilih foto dari perangkat Anda terlebih dahulu.');
      return;
    }
    if (!form.title.trim()) {
      notify('error', 'Judul foto aktivitas wajib diisi.');
      return;
    }

    setUploading(true);
    try {
      const now = new Date().toISOString();
      const id = `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await saveDocument(
        'activityGallery',
        id,
        {
          title: form.title.trim(),
          caption: form.caption.trim(),
          category: form.category,
          activityDate: form.activityDate || todayISO(),
          imageUrl: form.imageUrl,
          uploaderUid: user.uid,
          uploaderName: user.displayName,
          uploaderRole: user.role,
          uploaderPhotoUrl: user.photoUrl && user.photoUrl.length <= 500 ? user.photoUrl : '',
          likedByUids: [],
          createdAt: now,
        },
        true,
      );
      await logAudit({
        action: 'UPLOAD_GALLERY_PHOTO',
        module: 'Galeri Aktivitas',
        entityId: id,
        summary: `${user.displayName} mengunggah foto aktivitas "${form.title.trim()}".`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      resetForm();
      setUploadOpen(false);
      notify('success', 'Foto aktivitas berhasil dipublikasikan ke galeri.');
    } catch {
      notify('error', 'Gagal mengunggah foto aktivitas.');
    } finally {
      setUploading(false);
    }
  };

  const handleToggleLike = async (photo: ActivityPhoto, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (likingId === photo.id) return;
    setLikingId(photo.id);
    const hasLiked = (photo.likedByUids || []).includes(user.uid);
    const nextLikes = hasLiked
      ? photo.likedByUids.filter((u) => u !== user.uid)
      : [...(photo.likedByUids || []), user.uid].slice(0, 500);

    try {
      await saveDocument('activityGallery', photo.id, { likedByUids: nextLikes }, false);
      await onRefresh();
    } catch {
      notify('error', 'Gagal memperbarui apresiasi foto.');
    } finally {
      setLikingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setUploading(true);
    try {
      await removeDocument('activityGallery', deleting.id);
      await onRefresh();
      setLightboxIdx(null);
      setDeleting(null);
      notify('success', 'Foto berhasil dihapus dari galeri.');
    } catch {
      notify('error', 'Gagal menghapus foto.');
    } finally {
      setUploading(false);
    }
  };

  const canDeletePhoto = (photo: ActivityPhoto) =>
    isMgrOrAdmin || photo.uploaderUid === user.uid;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Galeri Aktivitas"
        subtitle={`Dokumentasi momen, produksi harian, display produk, dan kebersamaan tim Food Service · ${photos.length} foto`}
        action={
          <button
            type="button"
            onClick={() => {
              resetForm();
              setUploadOpen(true);
            }}
            className={btnPrimaryClass}
          >
            <ImagePlus className="w-4 h-4" />
            <span>Unggah Foto</span>
          </button>
        }
      />

      {/* Interactive Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(['ALL', ...GALLERY_CATEGORIES] as Array<'ALL' | GalleryCategory>).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D4AF37] text-[#0B1120] font-semibold'
                    : 'bg-[#111827] border border-[#1F2D45] text-slate-400 hover:text-slate-100 hover:border-[#293548]'
                }`}
              >
                {cat === 'ALL' ? 'Semua Kategori' : cat}
              </button>
            );
          })}
        </div>

        <div className="relative lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul, keterangan, pengunggah..."
            className={`${inputClass} pl-9`}
          />
        </div>
      </div>

      {/* Gallery Grid */}
      {filtered.length === 0 ? (
        <EmptyState
          title={photos.length === 0 ? 'Galeri Aktivitas Masih Kosong' : 'Foto Tidak Ditemukan'}
          description={
            photos.length === 0
              ? 'Bagikan momen terbaik tim Food Service—hasil produksi bakery, display hot food, pelatihan, atau kegiatan bersama.'
              : 'Tidak ada foto yang cocok dengan kategori atau kata kunci pencarian Anda.'
          }
          action={
            <button
              type="button"
              onClick={() => {
                resetForm();
                setUploadOpen(true);
              }}
              className={btnPrimaryClass}
            >
              <Camera className="w-4 h-4" />
              <span>Unggah Foto Pertama</span>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((photo, idx) => {
            const imgSrc = safeImageUrl(photo.imageUrl);
            const liked = (photo.likedByUids || []).includes(user.uid);
            const likeCount = (photo.likedByUids || []).length;
            return (
              <article
                key={photo.id}
                onClick={() => setLightboxIdx(idx)}
                className="group rounded-2xl bg-[#111827] border border-[#1F2D45] overflow-hidden cursor-pointer hover:border-[#D4AF37]/50 flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0B1120]">
                  {imgSrc && (
                    <img
                      src={imgSrc}
                      alt={photo.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120]/90 via-transparent to-transparent opacity-80 group-hover:opacity-100" />

                  <div className="absolute top-3 left-3">
                    <span className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-[#0B1120]/80 backdrop-blur-xs text-[#E5C158] border border-[#D4AF37]/30">
                      {photo.category}
                    </span>
                  </div>

                  {canDeletePhoto(photo) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleting(photo);
                      }}
                      title="Hapus foto"
                      className="absolute top-3 right-3 p-1.5 rounded-lg bg-[#0B1120]/80 backdrop-blur-xs text-slate-300 hover:text-rose-400 border border-[#293548] opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <div className="absolute inset-x-0 bottom-0 p-4">
                    <h3 className="text-sm font-semibold text-white line-clamp-1">
                      {photo.title}
                    </h3>
                    {photo.caption && (
                      <p className="text-xs text-slate-300/90 line-clamp-1 mt-0.5">
                        {photo.caption}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar src={photo.uploaderPhotoUrl} name={photo.uploaderName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200 truncate">
                        {photo.uploaderName}
                      </p>
                      <p className="text-[11px] text-slate-400 flex items-center gap-1 tabular-nums">
                        <Calendar className="w-3 h-3" />
                        <span>{formatDateID(photo.activityDate)}</span>
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleToggleLike(photo, e)}
                    disabled={likingId === photo.id}
                    aria-label={liked ? 'Batalkan suka' : 'Sukai foto'}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                      liked
                        ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                        : 'bg-[#0B1120] text-slate-400 hover:text-rose-400 border border-[#1F2D45]'
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-rose-400' : ''}`} />
                    <span>{likeCount}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Interactive Lightbox */}
      {activePhoto && lightboxIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-[#070C17]/95 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxIdx(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            aria-label="Tutup pratinjau"
            className="absolute top-4 right-4 p-2 rounded-full bg-[#111827]/90 border border-[#293548] text-slate-200 hover:text-white cursor-pointer z-10"
          >
            <X className="w-5 h-5" />
          </button>

          {filtered.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx - 1 + filtered.length) % filtered.length);
                }}
                aria-label="Foto sebelumnya"
                className="absolute left-3 sm:left-6 p-2.5 rounded-full bg-[#111827]/90 border border-[#293548] text-slate-200 hover:text-[#E5C158] cursor-pointer z-10"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((lightboxIdx + 1) % filtered.length);
                }}
                aria-label="Foto berikutnya"
                className="absolute right-3 sm:right-6 p-2.5 rounded-full bg-[#111827]/90 border border-[#293548] text-slate-200 hover:text-[#E5C158] cursor-pointer z-10"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-3 rounded-2xl overflow-hidden bg-[#111827] border border-[#293548] shadow-2xl max-h-[90vh]"
          >
            <div className="lg:col-span-2 bg-[#070C17] flex items-center justify-center max-h-[55vh] lg:max-h-[90vh]">
              <img
                src={safeImageUrl(activePhoto.imageUrl)}
                alt={activePhoto.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain max-h-[55vh] lg:max-h-[85vh]"
              />
            </div>
            <div className="p-6 flex flex-col justify-between gap-5 overflow-y-auto">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/30">
                    {activePhoto.category}
                  </span>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {lightboxIdx + 1} / {filtered.length}
                  </span>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-slate-100 leading-snug">
                    {activePhoto.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    {formatDateID(activePhoto.activityDate)}
                  </p>
                </div>
                {activePhoto.caption && (
                  <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                    {activePhoto.caption}
                  </p>
                )}
              </div>

              <div className="space-y-4 pt-4 border-t border-[#1F2D45]">
                <div className="flex items-center gap-3">
                  <Avatar
                    src={activePhoto.uploaderPhotoUrl}
                    name={activePhoto.uploaderName}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">
                      {activePhoto.uploaderName}
                    </p>
                    <p className="text-xs text-slate-400">
                      {ROLE_LABELS_ID[activePhoto.uploaderRole as UserRole] || activePhoto.uploaderRole}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(activePhoto)}
                    disabled={likingId === activePhoto.id}
                    className={`flex-1 inline-flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-medium transition-colors cursor-pointer ${
                      (activePhoto.likedByUids || []).includes(user.uid)
                        ? 'bg-rose-500/15 text-rose-400 border border-rose-500/40'
                        : 'bg-[#1E293B] text-slate-200 hover:bg-[#293548] border border-[#293548]'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${
                        (activePhoto.likedByUids || []).includes(user.uid) ? 'fill-rose-400' : ''
                      }`}
                    />
                    <span className="tabular-nums">
                      {(activePhoto.likedByUids || []).length} Suka
                    </span>
                  </button>

                  {canDeletePhoto(activePhoto) && (
                    <button
                      type="button"
                      onClick={() => setDeleting(activePhoto)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Photo Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        title="Unggah Foto Aktivitas"
        subtitle="Semua anggota tim dapat berbagi dokumentasi kegiatan Food Service."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleUploadSubmit} className="space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleSelectedFile(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`relative rounded-xl border-2 border-dashed transition-colors cursor-pointer overflow-hidden ${
              dragging
                ? 'border-[#D4AF37] bg-[#D4AF37]/10'
                : 'border-[#293548] bg-[#0B1120] hover:border-[#D4AF37]/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                handleSelectedFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {form.imageUrl ? (
              <div className="relative aspect-[16/10] w-full">
                <img
                  src={form.imageUrl}
                  alt="Pratinjau foto"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-[#0B1120]/40 opacity-0 hover:opacity-100 flex items-center justify-center">
                  <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B1120]/90 text-xs font-medium text-slate-100 border border-[#293548]">
                    <Upload className="w-3.5 h-3.5 text-[#E5C158]" />
                    Ganti Foto
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-10 px-6 text-center space-y-2">
                <div className="w-12 h-12 rounded-full bg-[#1E293B] border border-[#293548] flex items-center justify-center mx-auto">
                  <Upload className="w-5 h-5 text-[#E5C158]" />
                </div>
                <p className="text-sm font-medium text-slate-200">
                  {processingImg
                    ? 'Mengoptimalkan foto...'
                    : 'Seret foto ke sini atau klik untuk memilih file'}
                </p>
                <p className="text-xs text-slate-400">
                  JPG, PNG, atau WebP (maks. 8 MB). Otomatis dioptimalkan agar ringan.
                </p>
              </div>
            )}
          </div>

          <InputField label="Judul Aktivitas *">
            <input
              type="text"
              required
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Contoh: Persiapan Display Pastry Akhir Pekan"
              className={inputClass}
            />
          </InputField>

          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Kategori">
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value as GalleryCategory })
                }
                className={inputClass}
              >
                {GALLERY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </InputField>
            <InputField label="Tanggal Aktivitas">
              <input
                type="date"
                required
                value={form.activityDate}
                onChange={(e) => setForm({ ...form, activityDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
          </div>

          <InputField label="Keterangan / Cerita Singkat">
            <textarea
              rows={3}
              maxLength={500}
              value={form.caption}
              onChange={(e) => setForm({ ...form, caption: e.target.value })}
              placeholder="Ceritakan singkat momen atau pencapaian tim..."
              className={inputClass}
            />
          </InputField>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setUploadOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={uploading || processingImg} className={btnPrimaryClass}>
              {uploading ? 'Mengunggah...' : 'Publikasikan Foto'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Foto Aktivitas"
        message={`Hapus foto "${deleting?.title}" dari Galeri Aktivitas secara permanen?`}
        confirmLabel="Hapus"
        danger
        loading={uploading}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
