import React, { useRef, useState } from 'react';
import { Database, Trash2, Save, Upload, Plus, Pencil, Image as ImageIcon, RotateCcw, ArrowUp, ArrowDown } from 'lucide-react';
import {
  DEFAULT_DASHBOARD_SLIDES,
  DEFAULT_PUBLIC_BRANDING,
  GENERATED_ASSETS,
  ROLE_LABELS_ID,
  type DashboardSlide,
  type PublicBranding,
  type SystemSetting,
  type UserAccount,
} from '../../types';
import { compressImageFile, safeImageUrl } from '../../utils/format';
import { removeDocument, saveDocument, savePublicBranding } from '../../lib/firestoreService';
import {
  Avatar,
  ConfirmDialog,
  InputField,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';
import { PWAInstallCard } from '../ui/PWAInstallCard';

interface SettingsProps {
  user: UserAccount;
  setting: SystemSetting;
  branding: PublicBranding;
  dashboardSlides: DashboardSlide[];
  showDemoData: boolean;
  seeding: boolean;
  onBrandingChange: (next: PublicBranding) => void;
  onToggleDemoData: (val: boolean) => void;
  onSeedDemo: () => Promise<void>;
  onPurgeDemo: () => Promise<void>;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsModule({
  user,
  setting,
  branding,
  dashboardSlides,
  showDemoData,
  seeding,
  onBrandingChange,
  onToggleDemoData,
  onSeedDemo,
  onPurgeDemo,
  onRefresh,
  notify,
}: SettingsProps) {
  const isAdmin = user.role === 'admin';
  const [storeName, setStoreName] = useState(setting.storeName || 'Grand Fresh Supermarket');
  const [deptName, setDeptName] = useState(setting.departmentName || 'Food Service Department');
  const [displayName, setDisplayName] = useState(user.displayName);
  const [heroTitle, setHeroTitle] = useState(setting.heroTitle || 'Welcome to Food Service');
  const [heroSubtitle, setHeroSubtitle] = useState(setting.heroSubtitle || '');
  const [heroImageUrl, setHeroImageUrl] = useState(setting.heroImageUrl || '');
  const [processingHero, setProcessingHero] = useState(false);
  const heroFileRef = useRef<HTMLInputElement>(null);

  // Login branding state (Admin)
  const [brandName, setBrandName] = useState(branding.brandName || DEFAULT_PUBLIC_BRANDING.brandName);
  const [brandTagline, setBrandTagline] = useState(branding.tagline || '');
  const [brandLogoUrl, setBrandLogoUrl] = useState(branding.logoUrl || '');
  const [loginBgUrl, setLoginBgUrl] = useState(branding.loginBgUrl || '');
  const [processingLogo, setProcessingLogo] = useState(false);
  const [processingLoginBg, setProcessingLoginBg] = useState(false);
  const logoFileRef = useRef<HTMLInputElement>(null);
  const loginBgFileRef = useRef<HTMLInputElement>(null);

  // Slider management state
  const [slideModalOpen, setSlideModalOpen] = useState(false);
  const [editingSlide, setEditingSlide] = useState<DashboardSlide | null>(null);
  const [deletingSlide, setDeletingSlide] = useState<DashboardSlide | null>(null);
  const [processingSlide, setProcessingSlide] = useState(false);
  const slideFileRef = useRef<HTMLInputElement>(null);
  const [slideForm, setSlideForm] = useState({
    title: '',
    caption: '',
    imageUrl: '',
    sortOrder: 1,
    isActive: true,
  });

  const [saving, setSaving] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    try {
      await saveDocument(
        'users',
        user.id,
        {
          displayName: displayName.trim(),
          updatedAt: new Date().toISOString(),
        },
        false,
      );
      await onRefresh();
      notify('success', 'Profil Anda berhasil diperbarui.');
    } catch {
      notify('error', 'Gagal memperbarui profil.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanDept = deptName.trim() || 'Food Service Department';
    const cleanStore = storeName.trim() || 'Grand Fresh Supermarket';
    setSaving(true);
    try {
      await saveDocument(
        'settings',
        'global',
        {
          departmentName: cleanDept,
          storeName: cleanStore,
          currency: 'IDR',
          showDemoData,
          demoSeeded: Boolean(setting.demoSeeded),
          heroImageUrl: heroImageUrl || '',
          heroTitle: heroTitle.trim() || 'Welcome to Food Service',
          heroSubtitle: heroSubtitle.trim(),
          updatedAt: new Date().toISOString(),
        },
        true,
      );
      await onRefresh();
      notify('success', 'Pengaturan departemen & banner berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingHero(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'landscape',
        maxWidth: 1280,
        maxHeight: 680,
        maxChars: 320000,
      });
      setHeroImageUrl(dataUrl);
      notify('success', 'Gambar latar berhasil dipilih. Klik Simpan Pengaturan untuk menerapkan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses gambar banner.');
    } finally {
      setProcessingHero(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingLogo(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'contain',
        maxWidth: 320,
        maxHeight: 320,
        maxChars: 160000,
        preserveAlpha: true,
      });
      setBrandLogoUrl(dataUrl);
      notify('success', 'Logo berhasil dipilih. Klik Simpan Tampilan Login untuk menerapkan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses file logo.');
    } finally {
      setProcessingLogo(false);
    }
  };

  const handleLoginBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingLoginBg(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'landscape',
        maxWidth: 1280,
        maxHeight: 720,
        maxChars: 320000,
      });
      setLoginBgUrl(dataUrl);
      notify('success', 'Latar halaman login berhasil dipilih. Klik Simpan Tampilan Login untuk menerapkan.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses gambar latar login.');
    } finally {
      setProcessingLoginBg(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanName = brandName.trim() || DEFAULT_PUBLIC_BRANDING.brandName;
    const cleanTagline = brandTagline.trim();
    setSaving(true);
    try {
      const payload = {
        brandName: cleanName,
        tagline: cleanTagline,
        logoUrl: brandLogoUrl || '',
        loginBgUrl: loginBgUrl || '',
      };
      await savePublicBranding(payload);
      onBrandingChange({
        id: 'login',
        brandName: cleanName,
        tagline: cleanTagline || DEFAULT_PUBLIC_BRANDING.tagline,
        logoUrl: brandLogoUrl || DEFAULT_PUBLIC_BRANDING.logoUrl,
        loginBgUrl: loginBgUrl || DEFAULT_PUBLIC_BRANDING.loginBgUrl,
        updatedAt: new Date().toISOString(),
      });
      notify('success', 'Tampilan halaman login & logo berhasil diperbarui.');
    } catch {
      notify('error', 'Gagal menyimpan tampilan halaman login.');
    } finally {
      setSaving(false);
    }
  };

  const handleSlideUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingSlide(true);
    try {
      const dataUrl = await compressImageFile(file, {
        mode: 'landscape',
        maxWidth: 1280,
        maxHeight: 680,
        maxChars: 320000,
      });
      setSlideForm((prev) => ({ ...prev, imageUrl: dataUrl }));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memproses gambar slide.');
    } finally {
      setProcessingSlide(false);
    }
  };

  const openAddSlide = () => {
    setEditingSlide(null);
    setSlideForm({
      title: '',
      caption: '',
      imageUrl: '',
      sortOrder: dashboardSlides.length + 1,
      isActive: true,
    });
    setSlideModalOpen(true);
  };

  const openEditSlide = (slide: DashboardSlide) => {
    setEditingSlide(slide);
    setSlideForm({
      title: slide.title,
      caption: slide.caption || '',
      imageUrl: slide.imageUrl,
      sortOrder: slide.sortOrder,
      isActive: slide.isActive,
    });
    setSlideModalOpen(true);
  };

  const handleSaveSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slideForm.title.trim() || !slideForm.imageUrl) {
      notify('error', 'Judul dan gambar slide wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      const id = editingSlide ? editingSlide.id : `slide_${Date.now()}`;
      await saveDocument(
        'dashboardSlides',
        id,
        {
          title: slideForm.title.trim(),
          caption: slideForm.caption.trim(),
          imageUrl: slideForm.imageUrl,
          sortOrder: Number(slideForm.sortOrder) || 1,
          isActive: slideForm.isActive,
          updatedAt: new Date().toISOString(),
        },
        !editingSlide,
      );
      await onRefresh();
      setSlideModalOpen(false);
      notify('success', 'Slide foto dashboard berhasil disimpan.');
    } catch {
      notify('error', 'Gagal menyimpan slide foto dashboard.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSlide = async () => {
    if (!deletingSlide) return;
    setSaving(true);
    try {
      await removeDocument('dashboardSlides', deletingSlide.id);
      await onRefresh();
      setDeletingSlide(null);
      notify('success', 'Slide berhasil dihapus.');
    } catch {
      notify('error', 'Gagal menghapus slide.');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveSlide = async (slide: DashboardSlide, dir: -1 | 1) => {
    const idx = dashboardSlides.findIndex((s) => s.id === slide.id);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= dashboardSlides.length) return;
    const other = dashboardSlides[swapIdx];
    const nextSlideOrder = other.sortOrder === slide.sortOrder ? swapIdx + 1 : other.sortOrder;
    const nextOtherOrder = other.sortOrder === slide.sortOrder ? idx + 1 : slide.sortOrder;
    try {
      await Promise.all([
        saveDocument('dashboardSlides', slide.id, { sortOrder: nextSlideOrder }, false),
        saveDocument('dashboardSlides', other.id, { sortOrder: nextOtherOrder }, false),
      ]);
      await onRefresh();
    } catch {
      notify('error', 'Gagal mengubah urutan slide.');
    }
  };

  const handleCopyDefaultSlides = async () => {
    setSaving(true);
    try {
      await Promise.all(
        DEFAULT_DASHBOARD_SLIDES.map((s, i) =>
          saveDocument(
            'dashboardSlides',
            `slide_init_${i + 1}`,
            {
              title: s.title,
              caption: s.caption || '',
              imageUrl: s.imageUrl,
              sortOrder: i + 1,
              isActive: true,
              updatedAt: new Date().toISOString(),
            },
            true,
          ),
        ),
      );
      await onRefresh();
      notify('success', 'Slide bawaan telah disalin agar dapat diedit atau diganti.');
    } catch {
      notify('error', 'Gagal menyalin slide bawaan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Pengaturan"
        subtitle="Konfigurasi profil akun, pemasangan aplikasi, identitas departemen, dan pengelolaan data contoh."
      />

      {/* Download / Install App (PWA) for all devices */}
      <PWAInstallCard notify={notify} />

      {/* Profile */}
      <form onSubmit={handleSaveProfile} className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6 space-y-4">
        <div className="flex items-center gap-4 pb-4 border-b border-[#1F2D45]">
          <Avatar src={user.photoUrl} name={user.displayName} size="lg" />
          <div>
            <h3 className="text-base font-semibold text-slate-100">{user.displayName}</h3>
            <p className="text-xs text-[#E5C158]">{ROLE_LABELS_ID[user.role]}</p>
            <p className="text-xs text-slate-400">
              {user.userId ? `User ID: ${user.userId}` : user.email} · {user.departmentSection}
            </p>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <InputField label="Nama Tampilan">
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputClass}
            />
          </InputField>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className={btnSecondaryClass}>
            <Save className="w-4 h-4" />
            <span>Simpan Profil</span>
          </button>
        </div>
      </form>

      {/* Department Settings (Admin) */}
      {isAdmin && (
        <form onSubmit={handleSaveDept} className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Identitas Unit & Departemen</h3>
            <p className="text-xs text-slate-400 mt-0.5">Digunakan pada judul header dan laporan resmi.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Nama Supermarket / Toko">
              <input
                type="text"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className={inputClass}
              />
            </InputField>
            <InputField label="Nama Departemen">
              <input
                type="text"
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                className={inputClass}
              />
            </InputField>
          </div>
          <div className="pt-4 border-t border-[#1F2D45] space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-100">Banner Sambutan Dashboard</h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Perbarui gambar latar belakang dan teks sambutan &quot;Welcome to Food Service&quot; di halaman Beranda.
              </p>
            </div>

            <div className="relative h-40 sm:h-48 rounded-xl overflow-hidden border border-[#293548] bg-[#0B1120]">
              <img
                src={safeImageUrl(heroImageUrl) || GENERATED_ASSETS.heroBg}
                alt="Pratinjau banner dashboard"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#070C17]/85 via-[#0B1120]/55 to-transparent flex items-end p-5">
                <div>
                  <p className="text-[11px] uppercase tracking-widest text-[#E5C158] font-semibold">
                    {storeName || 'Grand Fresh Supermarket'}
                  </p>
                  <p className="text-xl font-bold text-white mt-0.5">
                    {heroTitle || 'Welcome to Food Service'}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={heroFileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleHeroUpload}
              />
              <button
                type="button"
                disabled={processingHero}
                onClick={() => heroFileRef.current?.click()}
                className={btnSecondaryClass}
              >
                <Upload className="w-4 h-4 text-[#E5C158]" />
                <span>{processingHero ? 'Memproses...' : 'Unggah Gambar Latar'}</span>
              </button>
              {heroImageUrl && (
                <button
                  type="button"
                  onClick={() => setHeroImageUrl('')}
                  className={btnSecondaryClass}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Gunakan Bawaan</span>
                </button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              <InputField label="Judul Sambutan Banner">
                <input
                  type="text"
                  maxLength={120}
                  value={heroTitle}
                  onChange={(e) => setHeroTitle(e.target.value)}
                  placeholder="Welcome to Food Service"
                  className={inputClass}
                />
              </InputField>
              <InputField label="Subjudul Banner (Opsional)">
                <input
                  type="text"
                  maxLength={240}
                  value={heroSubtitle}
                  onChange={(e) => setHeroSubtitle(e.target.value)}
                  placeholder="Pesan singkat untuk seluruh tim..."
                  className={inputClass}
                />
              </InputField>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button type="submit" disabled={saving || processingHero} className={btnPrimaryClass}>
              <Save className="w-4 h-4" />
              <span>Simpan Pengaturan</span>
            </button>
          </div>
        </form>
      )}

      {/* Login Page Background & Logo (Admin) */}
      {isAdmin && (
        <form onSubmit={handleSaveBranding} className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Tampilan Halaman Login & Logo</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Unggah gambar latar belakang dan logo resmi yang ditampilkan di halaman login serta bilah samping aplikasi.
            </p>
          </div>

          <div className="relative h-44 sm:h-52 rounded-xl overflow-hidden border border-[#293548] bg-[#070C17]">
            <img
              src={safeImageUrl(loginBgUrl) || GENERATED_ASSETS.loginBg}
              alt="Pratinjau latar login"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-br from-[#070C17]/85 via-[#0B1120]/60 to-[#070C17]/80 flex items-center gap-4 p-6">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border border-[#D4AF37]/50 bg-[#0B1120] shrink-0 flex items-center justify-center shadow-lg">
                <img
                  src={safeImageUrl(brandLogoUrl) || GENERATED_ASSETS.brandLogo}
                  alt="Pratinjau logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-widest text-[#E5C158] font-semibold">
                  Pratinjau Login
                </p>
                <p className="text-lg sm:text-xl font-bold text-white truncate">
                  {brandName || DEFAULT_PUBLIC_BRANDING.brandName}
                </p>
                <p className="text-xs text-slate-300 line-clamp-2 mt-0.5 max-w-md">
                  {brandTagline || DEFAULT_PUBLIC_BRANDING.tagline}
                </p>
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">Logo Aplikasi</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={logoFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleLogoUpload}
                />
                <button
                  type="button"
                  disabled={processingLogo}
                  onClick={() => logoFileRef.current?.click()}
                  className={btnSecondaryClass}
                >
                  <Upload className="w-4 h-4 text-[#E5C158]" />
                  <span>{processingLogo ? 'Memproses...' : 'Unggah Logo'}</span>
                </button>
                {brandLogoUrl && brandLogoUrl !== GENERATED_ASSETS.brandLogo && (
                  <button
                    type="button"
                    onClick={() => setBrandLogoUrl(GENERATED_ASSETS.brandLogo)}
                    className={btnSecondaryClass}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Bawaan</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">PNG/JPG/WebP (rasio 1:1 disarankan).</p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">Latar Belakang Login</p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={loginBgFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleLoginBgUpload}
                />
                <button
                  type="button"
                  disabled={processingLoginBg}
                  onClick={() => loginBgFileRef.current?.click()}
                  className={btnSecondaryClass}
                >
                  <Upload className="w-4 h-4 text-[#E5C158]" />
                  <span>{processingLoginBg ? 'Memproses...' : 'Unggah Latar Login'}</span>
                </button>
                {loginBgUrl && loginBgUrl !== GENERATED_ASSETS.loginBg && (
                  <button
                    type="button"
                    onClick={() => setLoginBgUrl(GENERATED_ASSETS.loginBg)}
                    className={btnSecondaryClass}
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Bawaan</span>
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">Gambar lanskap 16:9 disarankan (maks. 8 MB).</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <InputField label="Nama Aplikasi / Brand">
              <input
                type="text"
                maxLength={120}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Food Service Management System"
                className={inputClass}
              />
            </InputField>
            <InputField label="Slogan Halaman Login">
              <input
                type="text"
                maxLength={200}
                value={brandTagline}
                onChange={(e) => setBrandTagline(e.target.value)}
                placeholder="Deskripsi singkat di halaman masuk..."
                className={inputClass}
              />
            </InputField>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={saving || processingLogo || processingLoginBg}
              className={btnPrimaryClass}
            >
              <Save className="w-4 h-4" />
              <span>Simpan Tampilan Login</span>
            </button>
          </div>
        </form>
      )}

      {/* Photo Slider Management (Admin) */}
      {isAdmin && (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-100">Slider Foto Dashboard</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Atur foto carousel yang tampil tepat di bawah banner sambutan Dashboard.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {dashboardSlides.length === 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleCopyDefaultSlides}
                  className={btnSecondaryClass}
                >
                  <ImageIcon className="w-4 h-4 text-[#E5C158]" />
                  <span>Kelola Slide Bawaan</span>
                </button>
              )}
              <button type="button" onClick={openAddSlide} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                <span>Tambah Slide</span>
              </button>
            </div>
          </div>

          {dashboardSlides.length === 0 ? (
            <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] p-4 space-y-3">
              <p className="text-xs text-slate-400">
                Saat ini dashboard menggunakan 3 foto slide bawaan. Klik <strong className="text-slate-200">Kelola Slide Bawaan</strong> untuk mengeditnya, atau <strong className="text-slate-200">Tambah Slide</strong> untuk mengunggah foto baru.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {DEFAULT_DASHBOARD_SLIDES.map((s) => (
                  <div key={s.id} className="rounded-lg overflow-hidden border border-[#1F2D45] bg-[#111827]">
                    <img src={s.imageUrl} alt={s.title} className="w-full h-24 object-cover" />
                    <p className="p-2 text-[11px] font-medium text-slate-300 truncate">{s.title}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {dashboardSlides.map((slide, idx) => (
                <div
                  key={slide.id}
                  className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-[#0B1120] border border-[#1F2D45]"
                >
                  <img
                    src={safeImageUrl(slide.imageUrl) || GENERATED_ASSETS.slideBakery}
                    alt={slide.title}
                    className="w-full sm:w-32 h-20 object-cover rounded-lg border border-[#1F2D45] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-100 truncate">{slide.title}</p>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                          slide.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-700/50 text-slate-400'
                        }`}
                      >
                        {slide.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">
                      {slide.caption || 'Tanpa keterangan'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveSlide(slide, -1)}
                      title="Geser naik"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === dashboardSlides.length - 1}
                      onClick={() => handleMoveSlide(slide, 1)}
                      title="Geser turun"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditSlide(slide)}
                      title="Ubah slide"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#E5C158] hover:bg-[#1E293B] cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSlide(slide)}
                      title="Hapus slide"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#1E293B] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Demo vs Production Data Separation */}
      {isAdmin && (
        <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-100">Data Contoh (Demo) & Produksi</h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Seluruh data contoh ditandai terpisah dari data produksi sehingga dapat ditampilkan, disembunyikan, atau dihapus kapan saja tanpa memengaruhi catatan asli.
            </p>
          </div>

          <label className="flex items-center justify-between gap-4 py-3 border-y border-[#1F2D45] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-slate-200">Tampilkan Data Contoh (Demo)</p>
              <p className="text-xs text-slate-400">Nonaktifkan jika Anda hanya ingin melihat data produksi murni.</p>
            </div>
            <input
              type="checkbox"
              checked={showDemoData}
              onChange={(e) => onToggleDemoData(e.target.checked)}
              className="h-4 w-4 accent-[#D4AF37]"
            />
          </label>

          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedDemo}
              className={btnSecondaryClass}
            >
              <Database className="w-4 h-4 text-[#E5C158]" />
              <span>{seeding ? 'Memuat...' : 'Muat / Segarkan Data Contoh'}</span>
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 px-4 py-2 text-sm font-medium transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Hapus Semua Data Contoh</span>
            </button>
          </div>
        </div>
      )}

      <Modal
        open={slideModalOpen}
        onClose={() => setSlideModalOpen(false)}
        title={editingSlide ? 'Ubah Slide Dashboard' : 'Tambah Slide Dashboard'}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveSlide} className="space-y-4">
          <div
            onClick={() => slideFileRef.current?.click()}
            className="rounded-xl border-2 border-dashed border-[#293548] hover:border-[#D4AF37]/60 bg-[#0B1120] overflow-hidden cursor-pointer"
          >
            <input
              ref={slideFileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleSlideUpload}
            />
            {slideForm.imageUrl ? (
              <img
                src={safeImageUrl(slideForm.imageUrl)}
                alt="Pratinjau slide"
                className="w-full h-44 object-cover"
              />
            ) : (
              <div className="py-10 text-center space-y-1.5">
                <Upload className="w-5 h-5 text-[#E5C158] mx-auto" />
                <p className="text-xs font-medium text-slate-200">
                  {processingSlide ? 'Memproses foto...' : 'Klik untuk mengunggah foto slide (16:9 disarankan)'}
                </p>
                <p className="text-[11px] text-slate-500">JPG, PNG, atau WebP (maks. 8 MB)</p>
              </div>
            )}
          </div>

          <InputField label="Judul Slide *">
            <input
              type="text"
              required
              maxLength={120}
              value={slideForm.title}
              onChange={(e) => setSlideForm({ ...slideForm, title: e.target.value })}
              placeholder="Contoh: Inovasi Menu Bakery Bulan Ini"
              className={inputClass}
            />
          </InputField>

          <InputField label="Keterangan Singkat">
            <textarea
              rows={2}
              maxLength={240}
              value={slideForm.caption}
              onChange={(e) => setSlideForm({ ...slideForm, caption: e.target.value })}
              placeholder="Pesan singkat yang ditampilkan di atas foto slide..."
              className={inputClass}
            />
          </InputField>

          <div className="flex items-center justify-between gap-4">
            <InputField label="Urutan">
              <input
                type="number"
                min={1}
                value={slideForm.sortOrder}
                onChange={(e) => setSlideForm({ ...slideForm, sortOrder: Number(e.target.value) })}
                className={`${inputClass} w-24`}
              />
            </InputField>
            <label className="flex items-center gap-2 text-xs text-slate-300 mt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={slideForm.isActive}
                onChange={(e) => setSlideForm({ ...slideForm, isActive: e.target.checked })}
                className="h-4 w-4 accent-[#D4AF37]"
              />
              <span>Tampilkan di Dashboard</span>
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-[#1F2D45]">
            <button type="button" onClick={() => setSlideModalOpen(false)} className={btnSecondaryClass}>
              Batal
            </button>
            <button type="submit" disabled={saving || processingSlide} className={btnPrimaryClass}>
              {saving ? 'Menyimpan...' : 'Simpan Slide'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingSlide)}
        title="Hapus Slide Dashboard"
        message={`Hapus slide "${deletingSlide?.title}" dari carousel dashboard?`}
        confirmLabel="Hapus"
        danger
        loading={saving}
        onCancel={() => setDeletingSlide(null)}
        onConfirm={handleDeleteSlide}
      />

      <ConfirmDialog
        open={confirmPurge}
        title="Hapus Seluruh Data Contoh"
        message="Tindakan ini hanya menghapus catatan yang ditandai sebagai data contoh (demo) dan tidak menyentuh data produksi asli Anda."
        confirmLabel="Hapus Data Contoh"
        danger
        loading={seeding}
        onCancel={() => setConfirmPurge(false)}
        onConfirm={async () => {
          setConfirmPurge(false);
          await onPurgeDemo();
        }}
      />
    </div>
  );
}
