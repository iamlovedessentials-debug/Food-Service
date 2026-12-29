import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { getInitials, safeImageUrl } from '../../utils/format';

export function Avatar({
  src,
  name,
  size = 'md',
  className = '',
}: {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  const validSrc = !failed ? safeImageUrl(src) : undefined;
  const dims =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
        ? 'h-14 w-14 text-base'
        : size === 'xl'
          ? 'h-20 w-20 text-xl'
          : 'h-10 w-10 text-sm';

  if (validSrc) {
    return (
      <img
        src={validSrc}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${dims} shrink-0 rounded-full object-cover border border-[#293548] bg-[#1E293B] ${className}`}
      />
    );
  }

  return (
    <div
      className={`${dims} shrink-0 rounded-full flex items-center justify-center font-semibold bg-[#1E293B] text-[#E5C158] border border-[#293548] select-none ${className}`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070C17]/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-xl bg-[#111827] border border-[#293548] shadow-2xl overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#1F2D45]">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-slate-100 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Konfirmasi',
  danger = false,
  onConfirm,
  onCancel,
  loading = false,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
}) {
  if (!open) return null;
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-5">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className={`w-5 h-5 shrink-0 mt-0.5 ${danger ? 'text-rose-400' : 'text-[#E5C158]'}`}
          />
          <p className="text-sm text-slate-300 leading-relaxed">{message}</p>
        </div>
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#1F2D45]">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="px-4 py-2 text-sm font-medium rounded-lg text-slate-300 hover:text-white hover:bg-[#1E293B] transition-colors whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
              danger
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120]'
            }`}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const styles =
    toast.type === 'success'
      ? 'bg-[#0D281E] border-emerald-500/40 text-emerald-200'
      : toast.type === 'error'
        ? 'bg-[#2C1219] border-rose-500/40 text-rose-200'
        : 'bg-[#172554] border-blue-500/40 text-blue-200';
  const Icon =
    toast.type === 'success' ? CheckCircle2 : toast.type === 'error' ? AlertTriangle : Info;
  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 max-w-sm">
      <div
        className={`flex items-center gap-3 px-4 py-3 rounded-lg border shadow-xl text-sm ${styles}`}
        role="status"
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="flex-1">{toast.message}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup notifikasi"
          className="opacity-70 hover:opacity-100 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1F2D45]">
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight text-slate-100">{title}</h2>
        <p className="text-sm text-slate-400 mt-1">{subtitle}</p>
      </div>
      {action && <div className="flex items-center gap-2.5 shrink-0 flex-wrap">{action}</div>}
    </div>
  );
}

export function MetricBlock({
  label,
  value,
  meta,
  tone = 'default',
}: {
  label: string;
  value: string;
  meta?: string;
  tone?: 'default' | 'gold' | 'blue' | 'positive' | 'negative' | 'warn';
}) {
  const valueColor =
    tone === 'gold'
      ? 'text-[#E5C158]'
      : tone === 'blue'
        ? 'text-sky-400'
        : tone === 'positive'
          ? 'text-emerald-400'
          : tone === 'negative'
            ? 'text-rose-400'
            : tone === 'warn'
              ? 'text-amber-400'
              : 'text-slate-100';

  return (
    <div className="rounded-xl bg-[#111827] border border-[#1F2D45] px-5 py-4">
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <p className={`mt-2 text-2xl font-semibold font-mono tabular-nums tracking-tight ${valueColor}`}>
        {value}
      </p>
      {meta && <p className="mt-1.5 text-xs text-slate-400 tabular-nums">{meta}</p>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-[#111827] border border-[#1F2D45] px-6 py-12 text-center">
      <h4 className="text-base font-semibold text-slate-200">{title}</h4>
      <p className="text-sm text-slate-400 mt-1.5 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function InputField({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-slate-300">{label}</span>
      {children}
      {error && <span className="block text-xs text-rose-400">{error}</span>}
    </label>
  );
}

export const inputClass =
  'w-full rounded-lg bg-[#0B1120] border border-[#293548] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#D4AF37] transition-colors';

export const btnPrimaryClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120] px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer';

export const btnSecondaryClass =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E293B] hover:bg-[#293548] text-slate-200 border border-[#293548] px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer';

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Terjadi kesalahan pada aplikasi.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0B1120] p-6">
          <div className="max-w-md w-full rounded-xl bg-[#111827] border border-rose-500/40 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-100">Gangguan Tampilan</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Aplikasi mengalami kesalahan saat memuat data. Silakan muat ulang halaman untuk mencoba kembali.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={btnPrimaryClass}
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
