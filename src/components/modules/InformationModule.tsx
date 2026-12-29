import React, { useMemo, useRef, useState } from 'react';
import {
  Megaphone,
  Plus,
  Search,
  Pin,
  Trash2,
  Pencil,
  ImagePlus,
  Video,
  FileText,
  Calendar,
  AlertTriangle,
  Upload,
  X,
  Link2,
  Users,
  Eye,
} from 'lucide-react';
import {
  ALL_SECTIONS,
  INFO_CATEGORIES,
  INFO_PRIORITY_LABELS,
  ROLE_LABELS_ID,
  type Announcement,
  type DepartmentSection,
  type InfoCategory,
  type InfoMediaType,
  type InfoPriority,
  type UserAccount,
  type UserRole,
} from '../../types';
import {
  compressImageFile,
  formatDateID,
  formatDateTimeID,
  parseYouTubeEmbedUrl,
  readVideoFileAsDataUrl,
  safeMediaUrl,
  todayISO,
} from '../../utils/format';
import {
  logAudit,
  pushNotification,
  removeDocument,
  saveDocument,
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

interface InformationModuleProps {
  user: UserAccount;
  announcements: Announcement[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PRIORITY_STYLES: Record<InfoPriority, string> = {
  urgent: 'bg-rose-500/15 text-rose-300 border border-rose-500/35',
  important: 'bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/35',
  normal: 'bg-slate-700/40 text-slate-300 border border-slate-600/40',
};

const EMPTY_FORM = {
  title: '',
  content: '',
  category: 'Pengumuman Penting' as InfoCategory,
  priority: 'normal' as InfoPriority,
  targetSection: 'ALL' as 'ALL' | DepartmentSection,
  isPinned: false,
  eventDate: '',
  mediaType: 'none' as InfoMediaType,
  mediaUrl: '',
  mediaName: '',
};

export function InformationModule({
  user,
  announcements,
  onRefresh,
  notify,
}: InformationModuleProps) {
  const isMgrOrAdmin = user.role === 'admin' || user.role === 'department_manager';

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | InfoCategory>('ALL');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | DepartmentSection>('ALL');
  const [quickFilter, setQuickFilter] = useState<'ALL' | 'PINNED' | 'IMPORTANT' | 'MEDIA'>('ALL');
  const [mediaFilter, setMediaFilter] = useState<'ALL' | 'image' | 'video' | 'none'>('ALL');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [viewing, setViewing] = useState<Announcement | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  const [saving, setSaving] = useState(false);
  const [processingMedia, setProcessingMedia] = useState(false);
  const [videoUrlDraft, setVideoUrlDraft] = useState('');
  const [imageUrlDraft, setImageUrlDraft] = useState('');

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({ ...EMPTY_FORM });

  const stats = useMemo(() => {
    const pinned = announcements.filter((a) => a.isPinned).length;
    const important = announcements.filter(
      (a) => a.priority === 'urgent' || a.priority === 'important',
    ).length;
    const withMedia = announcements.filter((a) => a.mediaType !== 'none' && Boolean(a.mediaUrl)).length;
    return { total: announcements.length, pinned, important, withMedia };
  }, [announcements]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return announcements.filter((a) => {
      if (quickFilter === 'PINNED' && !a.isPinned) return false;
      if (quickFilter === 'IMPORTANT' && a.priority !== 'important' && a.priority !== 'urgent') {
        return false;
      }
      if (quickFilter === 'MEDIA' && (a.mediaType === 'none' || !a.mediaUrl)) return false;
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (sectionFilter !== 'ALL' && a.targetSection !== 'ALL' && a.targetSection !== sectionFilter) {
        return false;
      }
      if (mediaFilter !== 'ALL' && a.mediaType !== mediaFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.content.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.authorName.toLowerCase().includes(q)
      );
    });
  }, [announcements, search, categoryFilter, sectionFilter, quickFilter, mediaFilter]);

  const canModify = (item: Announcement) => isMgrOrAdmin || item.authorUid === user.uid;

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setVideoUrlDraft('');
    setImageUrlDraft('');
    setEditorOpen(true);
  };

  const openEdit = (item: Announcement) => {
    setEditing(item);
    setForm({
      title: item.title,
      content: item.content,
      category: item.category,
      priority: item.priority,
      targetSection: item.targetSection,
      isPinned: Boolean(item.isPinned),
      eventDate: item.eventDate || '',
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl || '',
      mediaName: item.mediaName || '',
    });
    setImageUrlDraft(
      item.mediaType === 'image' && item.mediaUrl && /^https?:\/\//i.test(item.mediaUrl)
        ? item.mediaUrl
        : '',
    );
    setVideoUrlDraft(
      item.mediaType === 'video' && item.mediaUrl && /^https?:\/\//i.test(item.mediaUrl)
        ? item.mediaUrl
        : '',
    );
    setEditorOpen(true);
  };

  const handlePhotoFile = async (file?: File) => {
    if (!file) return;
    setProcessingMedia(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'landscape',
        maxWidth: 1200,
        maxHeight: 900,
        maxChars: 320000,
        maxFileBytes: 8 * 1024 * 1024,
      });
      setForm((prev) => ({
        ...prev,
        mediaType: 'image',
        mediaUrl: dataUrl,
        mediaName: file.name.slice(0, 150),
      }));
      setImageUrlDraft('');
      notify('success', 'Foto berhasil dimuat dan siap dilampirkan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses file foto.');
    } finally {
      setProcessingMedia(false);
    }
  };

  const handleVideoFile = async (file?: File) => {
    if (!file) return;
    setProcessingMedia(true);
    try {
      const dataUrl = await readVideoFileAsDataUrl(file, 600 * 1024);
      setForm((prev) => ({
        ...prev,
        mediaType: 'video',
        mediaUrl: dataUrl,
        mediaName: file.name.slice(0, 150),
      }));
      setVideoUrlDraft('');
      notify('success', 'Video berhasil dimuat dan siap dilampirkan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses file video.');
    } finally {
      setProcessingMedia(false);
    }
  };

  const applyImageUrl = () => {
    const clean = safeMediaUrl(imageUrlDraft, 'image');
    if (!clean) {
      notify('error', 'Masukkan tautan gambar yang valid (diawali https://).');
      return;
    }
    setForm((prev) => ({
      ...prev,
      mediaType: 'image',
      mediaUrl: clean,
      mediaName: 'tautan-gambar',
    }));
  };

  const applyVideoUrl = () => {
    const clean = safeMediaUrl(videoUrlDraft, 'video');
    if (!clean) {
      notify('error', 'Masukkan tautan video atau YouTube yang valid (diawali https://).');
      return;
    }
    setForm((prev) => ({
      ...prev,
      mediaType: 'video',
      mediaUrl: clean,
      mediaName: parseYouTubeEmbedUrl(clean) ? 'video-youtube' : 'tautan-video',
    }));
  };

  const clearMedia = () => {
    setForm((prev) => ({ ...prev, mediaUrl: '', mediaName: '' }));
    setImageUrlDraft('');
    setVideoUrlDraft('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    const content = form.content.trim();
    if (!title || !content) {
      notify('error', 'Judul dan isi informasi wajib diisi.');
      return;
    }
    if (form.mediaType !== 'none' && !form.mediaUrl) {
      notify(
        'error',
        form.mediaType === 'image'
          ? 'Unggah foto dari file atau masukkan tautan gambar, atau pilih "Tanpa Media".'
          : 'Unggah video dari file atau masukkan tautan video, atau pilih "Tanpa Media".',
      );
      return;
    }

    const safeUrl =
      form.mediaType === 'none' ? '' : safeMediaUrl(form.mediaUrl, form.mediaType);
    if (form.mediaType !== 'none' && !safeUrl) {
      notify('error', 'Format lampiran media tidak valid.');
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const id = editing
        ? editing.id
        : `info_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const payload = {
        title: title.slice(0, 140),
        content: content.slice(0, 4000),
        category: form.category,
        priority: form.priority,
        targetSection: form.targetSection,
        isPinned: isMgrOrAdmin ? Boolean(form.isPinned) : Boolean(editing?.isPinned),
        mediaType: form.mediaType,
        mediaUrl: safeUrl,
        mediaName: form.mediaType === 'none' ? '' : (form.mediaName || '').slice(0, 160),
        eventDate: form.eventDate || '',
        authorUid: editing ? editing.authorUid : user.uid,
        authorName: (editing ? editing.authorName : user.displayName).slice(0, 120),
        authorRole: editing ? editing.authorRole : user.role,
        authorPhotoUrl: (editing ? editing.authorPhotoUrl || '' : user.photoUrl || '').slice(0, 500),
        isDemo: editing ? editing.isDemo : false,
        createdAt: editing?.createdAt || now,
        updatedAt: now,
      };

      await saveDocument('announcements', id, payload, !editing);
      await logAudit({
        action: editing ? 'UPDATE_ANNOUNCEMENT' : 'CREATE_ANNOUNCEMENT',
        module: 'Informasi',
        entityId: id,
        summary: `${editing ? 'Memperbarui' : 'Menambahkan'} informasi "${title}".`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });

      if (!editing && (form.priority === 'important' || form.priority === 'urgent')) {
        await pushNotification({
          title:
            form.priority === 'urgent'
              ? `Informasi Mendesak: ${title.slice(0, 100)}`
              : `Informasi Penting: ${title.slice(0, 100)}`,
          message: content.slice(0, 220),
          category: 'system',
          targetRole: 'all',
        });
      }

      await onRefresh();
      setEditorOpen(false);
      setEditing(null);
      notify(
        'success',
        editing ? 'Informasi berhasil diperbarui.' : 'Informasi baru berhasil dipublikasikan.',
      );
    } catch {
      notify('error', 'Gagal menyimpan informasi. Periksa ukuran file dan koneksi database.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: Announcement) => {
    if (!isMgrOrAdmin) return;
    try {
      await saveDocument(
        'announcements',
        item.id,
        {
          isPinned: !item.isPinned,
          updatedAt: new Date().toISOString(),
        },
        false,
      );
      await onRefresh();
      notify('success', item.isPinned ? 'Sematan dilepas.' : 'Informasi berhasil disematkan di atas.');
    } catch {
      notify('error', 'Gagal mengubah status sematan.');
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setSaving(true);
    try {
      await removeDocument('announcements', deleting.id);
      await logAudit({
        action: 'DELETE_ANNOUNCEMENT',
        module: 'Informasi',
        entityId: deleting.id,
        summary: `Menghapus informasi "${deleting.title}".`,
        actorUid: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
      });
      await onRefresh();
      setDeleting(null);
      if (viewing?.id === deleting.id) setViewing(null);
      notify('success', 'Informasi berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus informasi.');
    } finally {
      setSaving(false);
    }
  };

  const renderMedia = (item: Announcement, compact = false) => {
    if (item.mediaType === 'image') {
      const src = safeMediaUrl(item.mediaUrl, 'image');
      if (!src) return null;
      return (
        <button
          type="button"
          onClick={() => setLightboxImage({ url: src, title: item.title })}
          className="block w-full rounded-lg overflow-hidden border border-[#1F2D45] bg-[#0B1120] cursor-pointer"
          aria-label={`Perbesar gambar ${item.title}`}
        >
          <img
            src={src}
            alt={item.title}
            className={`w-full object-cover ${compact ? 'max-h-72' : 'max-h-[480px] object-contain'}`}
          />
        </button>
      );
    }

    if (item.mediaType === 'video') {
      const src = safeMediaUrl(item.mediaUrl, 'video');
      if (!src) return null;
      const ytEmbed = parseYouTubeEmbedUrl(src);
      if (ytEmbed) {
        return (
          <div className="w-full aspect-video rounded-lg overflow-hidden border border-[#1F2D45] bg-black">
            <iframe
              src={ytEmbed}
              title={item.title}
              className="w-full h-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          </div>
        );
      }
      return (
        <div className="w-full rounded-lg overflow-hidden border border-[#1F2D45] bg-black">
          <video
            src={src}
            controls
            preload="metadata"
            className={`w-full ${compact ? 'max-h-72' : 'max-h-[460px]'}`}
          />
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Informasi & Pengumuman"
        subtitle="Pusat pengumuman penting, pembaruan operasional, serta dokumentasi foto dan video untuk seluruh tim."
        action={
          <button type="button" onClick={openCreate} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            <span>Buat Informasi</span>
          </button>
        }
      />

      {/* Quick Filter Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            key: 'ALL' as const,
            label: 'Total Informasi',
            value: stats.total,
            icon: Megaphone,
            tone: 'text-slate-100',
          },
          {
            key: 'PINNED' as const,
            label: 'Disematkan',
            value: stats.pinned,
            icon: Pin,
            tone: 'text-[#E5C158]',
          },
          {
            key: 'IMPORTANT' as const,
            label: 'Penting & Mendesak',
            value: stats.important,
            icon: AlertTriangle,
            tone: 'text-rose-400',
          },
          {
            key: 'MEDIA' as const,
            label: 'Foto & Video',
            value: stats.withMedia,
            icon: Video,
            tone: 'text-sky-400',
          },
        ].map((card) => {
          const Icon = card.icon;
          const active = quickFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setQuickFilter(active && card.key !== 'ALL' ? 'ALL' : card.key)}
              className={`rounded-xl p-4 text-left border cursor-pointer bg-[#111827] ${
                active ? 'border-[#D4AF37]/60 bg-[#D4AF37]/5' : 'border-[#1F2D45] hover:border-[#293548]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.tone}`} />
              </div>
              <p className={`mt-2 text-2xl font-bold font-mono tabular-nums ${card.tone}`}>
                {card.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari judul, isi pengumuman, atau penulis..."
            className={`${inputClass} pl-9`}
          />
        </div>
        <div className="flex flex-wrap gap-2.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | InfoCategory)}
            className={`${inputClass} w-auto`}
          >
            <option value="ALL">Semua Kategori</option>
            {INFO_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={sectionFilter}
            onChange={(e) => setSectionFilter(e.target.value as 'ALL' | DepartmentSection)}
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
            value={mediaFilter}
            onChange={(e) => setMediaFilter(e.target.value as 'ALL' | 'image' | 'video' | 'none')}
            className={`${inputClass} w-auto`}
          >
            <option value="ALL">Semua Lampiran</option>
            <option value="image">Foto</option>
            <option value="video">Video</option>
            <option value="none">Teks Saja</option>
          </select>
        </div>
      </div>

      {/* Feed */}
      {filtered.length === 0 ? (
        <EmptyState
          title="Belum Ada Informasi"
          description="Buat pengumuman penting atau bagikan informasi operasional lengkap dengan foto atau video."
          action={
            <button type="button" onClick={openCreate} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              <span>Buat Informasi Pertama</span>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filtered.map((item) => {
            const isLong = item.content.length > 260;
            const roleLabel = ROLE_LABELS_ID[item.authorRole as UserRole] || item.authorRole;
            return (
              <article
                key={item.id}
                className={`rounded-xl bg-[#111827] border p-5 flex flex-col gap-4 ${
                  item.isPinned
                    ? 'border-[#D4AF37]/50'
                    : item.priority === 'urgent'
                      ? 'border-rose-500/40'
                      : 'border-[#1F2D45]'
                }`}
              >
                {/* Meta header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                    {item.isPinned && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/35">
                        <Pin className="w-3 h-3" />
                        Disematkan
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-md ${PRIORITY_STYLES[item.priority]}`}>
                      {INFO_PRIORITY_LABELS[item.priority]}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#0F172A] text-slate-300 border border-[#1F2D45]">
                      {item.category}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F172A] text-slate-400 border border-[#1F2D45]">
                      <Users className="w-3 h-3" />
                      {item.targetSection === 'ALL' ? 'Semua Seksi' : item.targetSection}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isMgrOrAdmin && (
                      <button
                        type="button"
                        onClick={() => handleTogglePin(item)}
                        title={item.isPinned ? 'Lepas sematan' : 'Sematkan di atas'}
                        className={`p-1.5 rounded-lg cursor-pointer ${
                          item.isPinned
                            ? 'text-[#E5C158] bg-[#D4AF37]/10'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E293B]'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canModify(item) && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          title="Ubah informasi"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(item)}
                          title="Hapus informasi"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Title & body */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setViewing(item)}
                    className="text-left text-base font-semibold text-slate-100 hover:text-[#E5C158] cursor-pointer leading-snug"
                  >
                    {item.title}
                  </button>
                  <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                    {isLong ? `${item.content.slice(0, 260)}...` : item.content}
                  </p>
                  {isLong && (
                    <button
                      type="button"
                      onClick={() => setViewing(item)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#E5C158] hover:underline cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Baca selengkapnya</span>
                    </button>
                  )}
                </div>

                {/* Optional media */}
                {item.mediaType !== 'none' && item.mediaUrl && renderMedia(item, true)}

                {/* Footer metadata */}
                <div className="mt-auto pt-3 border-t border-[#1F2D45] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <div className="flex items-center gap-2 min-w-0">
                    <Avatar src={item.authorPhotoUrl} name={item.authorName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-slate-200 font-medium truncate">{item.authorName}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {roleLabel} · {formatDateTimeID(item.createdAt)}
                      </p>
                    </div>
                  </div>
                  {item.eventDate && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-sky-300 bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 rounded-md">
                      <Calendar className="w-3 h-3" />
                      {formatDateID(item.eventDate)}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={editorOpen}
        onClose={() => {
          if (!saving) setEditorOpen(false);
        }}
        title={editing ? 'Ubah Informasi' : 'Buat Informasi / Pengumuman Baru'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <InputField label="Judul Informasi *">
            <input
              type="text"
              required
              maxLength={140}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Contoh: Briefing SOP Kebersihan Area Produksi"
              className={inputClass}
            />
          </InputField>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <InputField label="Kategori *">
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as InfoCategory })}
                className={inputClass}
              >
                {INFO_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </InputField>

            <InputField label="Prioritas *">
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as InfoPriority })}
                className={inputClass}
              >
                <option value="normal">Normal</option>
                <option value="important">Penting</option>
                <option value="urgent">Mendesak</option>
              </select>
            </InputField>

            <InputField label="Target Seksi *">
              <select
                value={form.targetSection}
                onChange={(e) =>
                  setForm({ ...form, targetSection: e.target.value as 'ALL' | DepartmentSection })
                }
                className={inputClass}
              >
                <option value="ALL">Semua Seksi</option>
                {ALL_SECTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </InputField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <InputField label="Tanggal Terkait (opsional)">
              <input
                type="date"
                value={form.eventDate}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                className={inputClass}
              />
            </InputField>
            {isMgrOrAdmin && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 pb-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.isPinned}
                  onChange={(e) => setForm({ ...form, isPinned: e.target.checked })}
                  className="rounded border-[#293548] bg-[#0B1120] accent-[#D4AF37]"
                />
                <span>Sematkan pengumuman di paling atas</span>
              </label>
            )}
          </div>

          <InputField label="Isi Informasi / Pengumuman *">
            <textarea
              required
              rows={5}
              maxLength={4000}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder="Tuliskan rincian pengumuman, arahan operasional, atau informasi penting lainnya..."
              className={`${inputClass} resize-y`}
            />
            <p className="text-[11px] text-slate-500 mt-1 text-right tabular-nums">
              {form.content.length}/4000 karakter
            </p>
          </InputField>

          {/* Media selector */}
          <div className="space-y-3 pt-2 border-t border-[#1F2D45]">
            <p className="text-xs font-medium text-slate-300">Lampiran Media (Opsional)</p>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'none' as const, label: 'Tanpa Media', icon: FileText },
                { key: 'image' as const, label: 'Foto', icon: ImagePlus },
                { key: 'video' as const, label: 'Video', icon: Video },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = form.mediaType === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({
                        ...prev,
                        mediaType: opt.key,
                        ...(prev.mediaType !== opt.key ? { mediaUrl: '', mediaName: '' } : {}),
                      }));
                    }}
                    className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#E5C158]'
                        : 'bg-[#0B1120] border-[#1F2D45] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {form.mediaType === 'image' && (
              <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => photoInputRef.current?.click()}
                    className={btnSecondaryClass}
                  >
                    <Upload className="w-4 h-4" />
                    <span>{processingMedia ? 'Memproses...' : 'Unggah Foto dari File'}</span>
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      handlePhotoFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <span className="text-[11px] text-slate-500">JPG, PNG, WebP · kompresi otomatis</span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={imageUrlDraft}
                    onChange={(e) => setImageUrlDraft(e.target.value)}
                    placeholder="Atau tempel tautan gambar https://..."
                    className={inputClass}
                  />
                  <button type="button" onClick={applyImageUrl} className={btnSecondaryClass}>
                    <Link2 className="w-4 h-4" />
                    <span>Pakai</span>
                  </button>
                </div>

                {form.mediaUrl && safeMediaUrl(form.mediaUrl, 'image') && (
                  <div className="relative rounded-lg overflow-hidden border border-[#1F2D45]">
                    <img
                      src={safeMediaUrl(form.mediaUrl, 'image')}
                      alt="Pratinjau lampiran foto"
                      className="w-full max-h-56 object-contain bg-[#070C17]"
                    />
                    <button
                      type="button"
                      onClick={clearMedia}
                      aria-label="Hapus lampiran foto"
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-[#0B1120]/90 text-slate-200 hover:text-rose-400 border border-[#293548] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {form.mediaType === 'video' && (
              <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={processingMedia}
                    onClick={() => videoInputRef.current?.click()}
                    className={btnSecondaryClass}
                  >
                    <Upload className="w-4 h-4" />
                    <span>{processingMedia ? 'Memproses...' : 'Unggah Video dari File'}</span>
                  </button>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/ogg,video/quicktime"
                    className="hidden"
                    onChange={(e) => {
                      handleVideoFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <span className="text-[11px] text-slate-500">
                    MP4/WebM/MOV · klip singkat maks. 600 KB
                  </span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={videoUrlDraft}
                    onChange={(e) => setVideoUrlDraft(e.target.value)}
                    placeholder="Atau tempel tautan YouTube / MP4 https://..."
                    className={inputClass}
                  />
                  <button type="button" onClick={applyVideoUrl} className={btnSecondaryClass}>
                    <Link2 className="w-4 h-4" />
                    <span>Pakai</span>
                  </button>
                </div>

                {form.mediaUrl && safeMediaUrl(form.mediaUrl, 'video') && (
                  <div className="relative rounded-lg overflow-hidden border border-[#1F2D45] bg-black">
                    {parseYouTubeEmbedUrl(form.mediaUrl) ? (
                      <div className="aspect-video w-full">
                        <iframe
                          src={parseYouTubeEmbedUrl(form.mediaUrl)!}
                          title="Pratinjau video"
                          className="w-full h-full"
                          allowFullScreen
                        />
                      </div>
                    ) : (
                      <video
                        src={safeMediaUrl(form.mediaUrl, 'video')}
                        controls
                        className="w-full max-h-56"
                      />
                    )}
                    <button
                      type="button"
                      onClick={clearMedia}
                      aria-label="Hapus lampiran video"
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-[#0B1120]/90 text-slate-200 hover:text-rose-400 border border-[#293548] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#1F2D45]">
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditorOpen(false)}
              className={btnSecondaryClass}
            >
              Batal
            </button>
            <button type="submit" disabled={saving || processingMedia} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Publikasikan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Detail Reading Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing?.title || 'Detail Informasi'}
        maxWidth="max-w-2xl"
      >
        {viewing && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
              {viewing.isPinned && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/35">
                  <Pin className="w-3 h-3" />
                  Disematkan
                </span>
              )}
              <span className={`px-2 py-0.5 rounded-md ${PRIORITY_STYLES[viewing.priority]}`}>
                {INFO_PRIORITY_LABELS[viewing.priority]}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#0F172A] text-slate-300 border border-[#1F2D45]">
                {viewing.category}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-[#0F172A] text-slate-400 border border-[#1F2D45]">
                {viewing.targetSection === 'ALL' ? 'Semua Seksi' : viewing.targetSection}
              </span>
              {viewing.eventDate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-300 border border-sky-500/25">
                  <Calendar className="w-3 h-3" />
                  {formatDateID(viewing.eventDate)}
                </span>
              )}
            </div>

            {viewing.mediaType !== 'none' && viewing.mediaUrl && renderMedia(viewing, false)}

            <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
              {viewing.content}
            </p>

            <div className="pt-3 border-t border-[#1F2D45] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-400">
                <Avatar src={viewing.authorPhotoUrl} name={viewing.authorName} size="sm" />
                <div>
                  <p className="text-slate-100 font-medium">{viewing.authorName}</p>
                  <p className="text-[11px] text-slate-500">
                    {ROLE_LABELS_ID[viewing.authorRole as UserRole] || viewing.authorRole} ·{' '}
                    {formatDateTimeID(viewing.createdAt)}
                  </p>
                </div>
              </div>
              <div className="flex gap-2">
                {canModify(viewing) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewing;
                      setViewing(null);
                      openEdit(target);
                    }}
                    className={btnSecondaryClass}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Ubah</span>
                  </button>
                )}
                <button type="button" onClick={() => setViewing(null)} className={btnPrimaryClass}>
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Lightbox for full photo */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Tutup gambar"
            className="absolute top-4 right-4 p-2 rounded-full bg-[#111827] text-slate-200 border border-[#293548] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage.url}
            alt={lightboxImage.title}
            className="max-w-full max-h-[90vh] object-contain rounded-lg"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Hapus Informasi"
        message={`Hapus pengumuman "${deleting?.title}"? Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
