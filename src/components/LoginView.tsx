import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { DEFAULT_PUBLIC_BRANDING, GENERATED_ASSETS, type PublicBranding } from '../types';
import { isValidUserId, normalizeUserId, safeImageUrl } from '../utils/format';

interface LoginViewProps {
  branding: PublicBranding;
  onSignInWithUserId: (userIdOrEmail: string, password: string) => Promise<void>;
  onRegisterWithUserId: (
    userId: string,
    email: string,
    password: string,
    fullName: string,
  ) => Promise<void>;
  onResetPassword: (userIdOrEmail: string) => Promise<'sent' | 'legacy_no_email'>;
  onSignInWithGoogle: () => Promise<void>;
}

function mapAuthError(err: unknown, mode: 'login' | 'register' | 'forgot' | 'google'): string {
  const raw = err instanceof Error ? err.message : String(err);
  const codeMatch = raw.match(/\(auth\/([^)]+)\)/);
  const code = codeMatch ? codeMatch[1] : '';

  if (code === 'popup-closed-by-user' || raw.includes('popup-closed')) {
    return 'Jendela masuk ditutup sebelum selesai. Silakan coba kembali.';
  }
  if (code === 'user-id-taken') {
    return 'User ID ini sudah digunakan oleh akun lain. Silakan pilih User ID berbeda.';
  }
  if (code === 'operation-not-allowed') {
    return 'Login User ID & kata sandi belum diaktifkan di proyek Firebase. Administrator perlu mengaktifkan metode Email/Password di Firebase Console (Authentication → Sign-in method → Email/Password → Enable).';
  }
  if (
    code === 'invalid-credential' ||
    code === 'wrong-password' ||
    code === 'user-not-found'
  ) {
    return 'User ID / email atau kata sandi tidak sesuai. Pastikan akun sudah terdaftar.';
  }
  if (code === 'invalid-email') {
    return 'Format alamat email tidak valid. Periksa kembali email yang Anda masukkan.';
  }
  if (code === 'email-already-in-use') {
    return 'Alamat email ini sudah terdaftar. Silakan masuk atau gunakan email lain.';
  }
  if (code === 'weak-password') {
    return 'Kata sandi terlalu lemah. Gunakan minimal 8 karakter.';
  }
  if (code === 'too-many-requests') {
    return 'Terlalu banyak percobaan gagal. Mohon tunggu beberapa saat lalu coba kembali.';
  }
  if (code === 'network-request-failed') {
    return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.';
  }
  if (mode === 'google') {
    return 'Gagal masuk dengan akun Google. Periksa koneksi internet Anda lalu coba lagi.';
  }
  if (mode === 'forgot') {
    return 'Gagal mengirim tautan pemulihan kata sandi. Periksa kembali alamat email Anda.';
  }
  if (mode === 'register') {
    return 'Gagal mendaftarkan akun baru. Periksa kembali data yang dimasukkan.';
  }
  return 'Gagal masuk ke sistem. Periksa kembali User ID/email dan kata sandi Anda.';
}

export function LoginView({
  branding,
  onSignInWithUserId,
  onRegisterWithUserId,
  onResetPassword,
  onSignInWithGoogle,
}: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  // Login form state
  const [loginUserId, setLoginUserId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Registration form state
  const [fullName, setFullName] = useState('');
  const [regUserId, setRegUserId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm, setRegConfirm] = useState('');

  // Forgot password state
  const [resetIdentifier, setResetIdentifier] = useState('');

  const bgSrc = safeImageUrl(branding.loginBgUrl) || GENERATED_ASSETS.loginBg;
  const logoSrc = safeImageUrl(branding.logoUrl) || GENERATED_ASSETS.brandLogo;
  const brandName = branding.brandName || DEFAULT_PUBLIC_BRANDING.brandName;
  const tagline = branding.tagline || DEFAULT_PUBLIC_BRANDING.tagline;

  useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  const switchMode = (next: 'login' | 'register' | 'forgot') => {
    setMode(next);
    setError(null);
    setResetSuccess(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanId = normalizeUserId(loginUserId);
    if (!cleanId) {
      setError('Masukkan User ID Anda terlebih dahulu.');
      return;
    }
    if (!loginPassword) {
      setError('Masukkan kata sandi Anda.');
      return;
    }
    setLoading(true);
    try {
      await onSignInWithUserId(cleanId, loginPassword);
    } catch (err: unknown) {
      setError(mapAuthError(err, 'login'));
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = fullName.trim();
    const cleanId = normalizeUserId(regUserId);
    const cleanEmail = regEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setError('Nama lengkap minimal terdiri dari 2 karakter.');
      return;
    }
    if (!isValidUserId(cleanId)) {
      setError('User ID harus 3–32 karakter (hanya huruf kecil, angka, titik, "_", atau "-").');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Masukkan alamat email yang valid untuk verifikasi dan pemulihan kata sandi.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Kata sandi minimal 8 karakter.');
      return;
    }
    if (regPassword !== regConfirm) {
      setError('Konfirmasi kata sandi tidak cocok.');
      return;
    }

    setLoading(true);
    try {
      await onRegisterWithUserId(cleanId, cleanEmail, regPassword, cleanName);
    } catch (err: unknown) {
      setError(mapAuthError(err, 'register'));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);
    const clean = normalizeUserId(resetIdentifier);
    if (!clean) {
      setError('Masukkan User ID atau alamat email yang terdaftar.');
      return;
    }
    setLoading(true);
    try {
      const result = await onResetPassword(clean);
      if (result === 'legacy_no_email') {
        setError(
          'Akun lama ini belum memiliki alamat email pemulihan. Silakan hubungi Administrator untuk mengatur ulang akses Anda.',
        );
      } else {
        setResetSuccess(
          'Jika akun tersebut terdaftar dengan alamat email aktif, tautan pemulihan kata sandi telah dikirim. Silakan periksa kotak masuk atau folder spam Anda.',
        );
      }
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.includes('user-not-found')) {
        // Privacy-safe confirmation to prevent account enumeration
        setResetSuccess(
          'Jika akun tersebut terdaftar dengan alamat email aktif, tautan pemulihan kata sandi telah dikirim. Silakan periksa kotak masuk atau folder spam Anda.',
        );
      } else {
        setError(mapAuthError(err, 'forgot'));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    setError(null);
    try {
      await onSignInWithGoogle();
    } catch (err: unknown) {
      setError(mapAuthError(err, 'google'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const inputBase =
    'w-full rounded-lg bg-[#0B1120]/90 border border-[#293548] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/40 focus:outline-none transition-colors';

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#070C17] text-slate-100 flex flex-col">
      {/* Full-bleed Admin-Customizable Background Image */}
      <img
        src={bgSrc}
        alt="Latar belakang Food Service Management System"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
      />
      {/* Layered Atmospheric Scrim for High Readability */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#070C17]/88 via-[#0B1120]/72 to-[#070C17]/85" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(212,175,55,0.12),transparent_55%)]" />

      {/* Main Content Container */}
      <div className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-8 lg:py-12 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Editorial Brand Showcase (Desktop) */}
        <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-center space-y-8 pr-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl overflow-hidden border border-[#D4AF37]/50 bg-[#0B1120]/90 shadow-lg shadow-black/40 shrink-0 flex items-center justify-center">
              {!logoFailed ? (
                <img
                  src={logoSrc}
                  alt="Logo Food Service"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <ShieldCheck className="w-8 h-8 text-[#E5C158]" />
              )}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#E5C158]">
                Enterprise Retail Operations
              </p>
              <p className="text-xl font-bold tracking-tight text-white mt-0.5">{brandName}</p>
            </div>
          </div>

          <div className="space-y-4 max-w-xl">
            <h1 className="text-4xl xl:text-5xl font-semibold tracking-tight leading-[1.12] text-white [text-wrap:balance]">
              Pusat kendali operasional Food Service.
            </h1>
            <p className="text-base text-slate-300/90 leading-relaxed">{tagline}</p>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-4 pt-6 border-t border-white/10 max-w-xl">
            <div className="flex items-start gap-3 text-sm text-slate-200/90">
              <div className="p-2 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/25 shrink-0">
                <BarChart3 className="w-4 h-4 text-[#E5C158]" />
              </div>
              <span className="leading-snug pt-0.5">KPI Penjualan Bakery & Hot Food</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-200/90">
              <div className="p-2 rounded-lg bg-sky-500/15 border border-sky-500/25 shrink-0">
                <Users className="w-4 h-4 text-sky-400" />
              </div>
              <span className="leading-snug pt-0.5">Bread & Donut, Cake, Pastry, Hot Food</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-200/90">
              <div className="p-2 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/25 shrink-0">
                <CalendarClock className="w-4 h-4 text-[#E5C158]" />
              </div>
              <span className="leading-snug pt-0.5">Jadwal Shift, Cuti & MCU Berkala</span>
            </div>
            <div className="flex items-start gap-3 text-sm text-slate-200/90">
              <div className="p-2 rounded-lg bg-sky-500/15 border border-sky-500/25 shrink-0">
                <Lock className="w-4 h-4 text-sky-400" />
              </div>
              <span className="leading-snug pt-0.5">Evaluasi Kinerja & RBAC Aman</span>
            </div>
          </div>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-6 xl:col-span-5 w-full max-w-md mx-auto">
          <div className="rounded-2xl bg-[#0D1526]/88 backdrop-blur-xl border border-[#D4AF37]/25 shadow-2xl shadow-black/50 p-6 sm:p-8 space-y-6">
            {/* Mobile / Card Header with Logo */}
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="w-16 h-16 lg:w-14 lg:h-14 rounded-2xl overflow-hidden border border-[#D4AF37]/50 bg-[#0B1120] shadow-lg shadow-black/40 flex items-center justify-center">
                {!logoFailed ? (
                  <img
                    src={logoSrc}
                    alt="Logo Aplikasi"
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <ShieldCheck className="w-7 h-7 text-[#E5C158]" />
                )}
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white lg:hidden">
                  {brandName}
                </h2>
                <h2 className="hidden lg:block text-xl font-semibold tracking-tight text-white">
                  {mode === 'login'
                    ? 'Masuk ke Sistem'
                    : mode === 'register'
                      ? 'Registrasi Akun Baru'
                      : 'Pulihkan Kata Sandi'}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {mode === 'login'
                    ? 'Gunakan User ID atau email dan kata sandi yang sudah terdaftar.'
                    : mode === 'register'
                      ? 'Lengkapi User ID dan alamat email aktif untuk verifikasi akun.'
                      : 'Kami akan mengirimkan tautan pengaturan ulang ke email terdaftar Anda.'}
                </p>
              </div>
            </div>

            {/* Tab Switcher (hidden in Forgot Password mode) */}
            {mode !== 'forgot' && (
              <div
                role="tablist"
                aria-label="Mode autentikasi"
                className="grid grid-cols-2 p-1 rounded-xl bg-[#070C17]/80 border border-[#1F2D45]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#D4AF37] text-[#0B1120] shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Masuk</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  onClick={() => switchMode('register')}
                  className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#D4AF37] text-[#0B1120] shadow-sm'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Daftar Akun</span>
                </button>
              </div>
            )}

            {/* Forms */}
            {mode === 'login' ? (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="login-userid" className="block text-xs font-medium text-slate-300">
                    User ID atau Email
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-userid"
                      type="text"
                      autoComplete="username"
                      required
                      value={loginUserId}
                      onChange={(e) => setLoginUserId(e.target.value)}
                      placeholder="Contoh: budi.santoso atau email"
                      className={`${inputBase} pl-9`}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                      Kata Sandi
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(loginUserId);
                        switchMode('forgot');
                      }}
                      className="text-xs font-medium text-[#E5C158] hover:underline cursor-pointer"
                    >
                      Lupa Kata Sandi?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan kata sandi"
                      className={`${inputBase} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5 leading-relaxed">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120] px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'Memverifikasi...' : 'Masuk'}</span>
                </button>

                <p className="text-center text-xs text-slate-400">
                  Belum memiliki akun?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-[#E5C158] hover:underline font-medium cursor-pointer"
                  >
                    Daftar sekarang
                  </button>
                </p>
              </form>
            ) : mode === 'register' ? (
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label htmlFor="reg-name" className="block text-xs font-medium text-slate-300">
                    Nama Lengkap
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    className={inputBase}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-userid" className="block text-xs font-medium text-slate-300">
                    User ID
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-userid"
                      type="text"
                      autoComplete="username"
                      required
                      maxLength={32}
                      value={regUserId}
                      onChange={(e) => setRegUserId(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                      placeholder="Contoh: budi.santoso"
                      className={`${inputBase} pl-9 font-mono`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    3–32 karakter: huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-300">
                    Alamat Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={200}
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="nama@email.com"
                      className={`${inputBase} pl-9`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Digunakan untuk verifikasi akun dan pemulihan kata sandi.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-password" className="block text-xs font-medium text-slate-300">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className={`${inputBase} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-300">
                    Konfirmasi Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reg-confirm"
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={regConfirm}
                      onChange={(e) => setRegConfirm(e.target.value)}
                      placeholder="Ulangi kata sandi"
                      className={`${inputBase} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Sembunyikan konfirmasi' : 'Lihat konfirmasi'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5 leading-relaxed">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading || googleLoading}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120] px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{loading ? 'Mendaftarkan akun...' : 'Daftar & Masuk'}</span>
                </button>

                <p className="text-[11px] text-slate-400 text-center leading-relaxed">
                  Akun baru terdaftar sebagai <strong className="text-slate-200">Karyawan</strong>. Tautan verifikasi akan dikirim ke email Anda.
                </p>
              </form>
            ) : (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-[#E5C158] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Kembali ke halaman masuk</span>
                </button>

                <div className="space-y-1.5">
                  <label htmlFor="reset-identifier" className="block text-xs font-medium text-slate-300">
                    Email Terdaftar atau User ID
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reset-identifier"
                      type="text"
                      autoComplete="email"
                      required
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="nama@email.com atau budi.santoso"
                      className={`${inputBase} pl-9`}
                    />
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2.5 leading-relaxed">
                    {error}
                  </p>
                )}

                {resetSuccess && (
                  <div className="flex items-start gap-2.5 text-xs text-emerald-200 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3.5 py-3 leading-relaxed">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{resetSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120] px-5 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{loading ? 'Mengirim tautan...' : 'Kirim Tautan Pemulihan'}</span>
                </button>
              </form>
            )}

            {/* Divider + Secondary Google Sign-In */}
            <div className="space-y-3 pt-1">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[#1F2D45]" />
                <span className="shrink mx-3 text-[11px] text-slate-500 uppercase tracking-wider">
                  atau
                </span>
                <div className="flex-grow border-t border-[#1F2D45]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading || googleLoading}
                className="w-full flex items-center justify-center gap-2.5 rounded-lg bg-[#162136] hover:bg-[#1E2C47] border border-[#293548] text-slate-200 px-4 py-2.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4 text-[#E5C158] shrink-0" />
                <span>{googleLoading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Footer */}
      <footer className="relative z-10 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 pb-5 flex items-center justify-between text-[11px] text-slate-400/80">
        <span>{brandName}</span>
        <span>Bahasa Indonesia</span>
      </footer>
    </div>
  );
}
