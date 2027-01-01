import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Laptop,
  Share,
  Smartphone,
  PlusSquare,
  MoreVertical,
} from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { Modal, btnPrimaryClass, btnSecondaryClass } from './Primitives';

interface PWAInstallCardProps {
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PWAInstallCard({ notify }: PWAInstallCardProps) {
  const { isInstallable, isInstalled, isIOS, isDesktopSafari, isInIframe, platform, install } =
    usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [copied, setCopied] = useState(false);

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleInstallClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const result = await install();
        if (result === 'accepted') {
          notify(
            'success',
            'Aplikasi berhasil dipasang! Ikon FoodService akan muncul di layar utama atau desktop Anda.',
          );
        } else if (result === 'dismissed') {
          notify('info', 'Pemasangan aplikasi dibatalkan. Anda dapat memasangnya kapan saja dari Pengaturan.');
        } else {
          setGuideOpen(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setGuideOpen(true);
  };

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      notify('success', 'Tautan aplikasi berhasil disalin.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      notify('info', `Salin tautan ini secara manual: ${appUrl}`);
    }
  };

  const deviceSummary =
    platform === 'ios'
      ? 'iPhone / iPad (Safari)'
      : platform === 'android'
        ? 'Android (Chrome / Edge)'
        : platform === 'desktop_safari'
          ? 'Mac (Safari)'
          : 'Laptop / Desktop (Chrome / Edge)';

  return (
    <>
      <section className="rounded-xl bg-[#111827] border border-[#1F2D45] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden border border-[#D4AF37]/40 bg-[#0B1120] shrink-0">
              <img
                src="/pwa-192x192.png"
                alt="Ikon aplikasi FoodService"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-base font-semibold text-slate-100">Unduh &amp; Pasang Aplikasi</h3>
              <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
                Pasang <strong className="text-slate-200">Food Service Management System</strong> ke
                layar utama ponsel (Android / iPhone) atau desktop laptop (Windows / macOS / ChromeOS)
                agar dapat dibuka cepat seperti aplikasi native.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Android &amp; iOS</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Laptop className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Windows / macOS / ChromeOS</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isInstalled ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-4 py-2 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="w-4 h-4" />
                <span>Sudah Terpasang</span>
              </div>
            ) : (
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallClick}
                className={btnPrimaryClass}
              >
                <Download className="w-4 h-4" />
                <span>
                  {installing
                    ? 'Memasang...'
                    : isInstallable
                      ? 'Unduh & Pasang Aplikasi'
                      : 'Unduh Aplikasi'}
                </span>
              </button>
            )}
          </div>
        </div>
      </section>

      <Modal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title="Cara Pasang ke Layar Utama / Desktop"
        subtitle={`Perangkat terdeteksi: ${deviceSummary}`}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4 text-sm text-slate-300">
          {isInIframe && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 space-y-2">
              <p className="text-xs font-medium text-amber-200">
                Aplikasi sedang dibuka di dalam jendela pratinjau.
              </p>
              <p className="text-xs text-amber-100/80 leading-relaxed">
                Untuk memasang otomatis ke layar utama atau desktop, buka tautan aplikasi di tab browser
                utama (Chrome, Edge, atau Safari), lalu klik tombol <strong>Unduh Aplikasi</strong> di
                menu Pengaturan.
              </p>
              {appUrl && (
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-3 py-1.5 text-xs font-semibold text-amber-100 cursor-pointer"
                >
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Tautan Disalin' : 'Salin Tautan Aplikasi'}</span>
                </button>
              )}
            </div>
          )}

          <div
            className={`rounded-xl border p-4 space-y-2 ${
              isIOS
                ? 'bg-[#D4AF37]/10 border-[#D4AF37]/40'
                : 'bg-[#0B1120] border-[#1F2D45]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-slate-100 text-xs uppercase tracking-wider">
              <Smartphone className="w-4 h-4 text-[#E5C158]" />
              <span>iPhone / iPad (Safari)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300 leading-relaxed">
              <li>
                Ketuk tombol <Share className="w-3.5 h-3.5 inline mx-0.5 text-sky-400" />{' '}
                <strong>Bagikan (Share)</strong> di bilah Safari.
              </li>
              <li>
                Pilih <PlusSquare className="w-3.5 h-3.5 inline mx-0.5 text-[#E5C158]" />{' '}
                <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
              </li>
              <li>
                Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas.
              </li>
            </ol>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-2 ${
              platform === 'android'
                ? 'bg-[#D4AF37]/10 border-[#D4AF37]/40'
                : 'bg-[#0B1120] border-[#1F2D45]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-slate-100 text-xs uppercase tracking-wider">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <span>Android (Chrome / Edge)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300 leading-relaxed">
              <li>
                Ketuk menu <MoreVertical className="w-3.5 h-3.5 inline mx-0.5 text-slate-200" /> di pojok
                kanan atas browser.
              </li>
              <li>
                Pilih <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.
              </li>
              <li>Konfirmasi untuk menambahkan ikon ke layar utama ponsel.</li>
            </ol>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-2 ${
              platform === 'desktop' || isDesktopSafari
                ? 'bg-[#D4AF37]/10 border-[#D4AF37]/40'
                : 'bg-[#0B1120] border-[#1F2D45]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-slate-100 text-xs uppercase tracking-wider">
              <Laptop className="w-4 h-4 text-sky-400" />
              <span>Laptop / Desktop (Windows, macOS, ChromeOS)</span>
            </div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300 leading-relaxed">
              <li>
                Di <strong>Chrome / Edge</strong>: klik ikon <strong>Instal</strong> di sisi kanan bilah
                alamat (address bar), atau buka menu <strong>⋮ → Simpan dan bagikan → Instal FoodService</strong>.
              </li>
              <li>
                Di <strong>Safari (macOS)</strong>: klik menu <strong>File → Tambahkan ke Dock (Add to Dock)</strong>.
              </li>
              <li>Ikon aplikasi akan otomatis ditambahkan ke desktop / taskbar / Dock laptop Anda.</li>
            </ol>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#1F2D45]">
            {!isInIframe && appUrl && (
              <button type="button" onClick={handleCopyUrl} className={btnSecondaryClass}>
                {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Disalin' : 'Salin Tautan'}</span>
              </button>
            )}
            <button type="button" onClick={() => setGuideOpen(false)} className={btnPrimaryClass}>
              Mengerti
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
