import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Info,
  Layers,
  Lock,
  MapPin,
  PencilLine,
  Plus,
  RotateCcw,
  Save,
  Search,
  Smartphone,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import {
  STOCK_OPNAME_CATEGORIES,
  STOCK_OPNAME_CATEGORY_LABELS,
  STOCK_OPNAME_LOCATIONS,
  type StockOpnameCategory,
  type StockOpnameCountEntry,
  type StockOpnameFinancial,
  type StockOpnameItem,
  type UserAccount,
} from '../../types';
import {
  batchUpsertStockOpnameItems,
  bulkDeleteStockOpnameData,
  deleteStockOpnameCountEntryAndSync,
  deleteStockOpnameItemAndCounts,
  saveStockOpnameCountEntryAndSync,
  updateStockOpnameEditableFields,
  upsertStockOpnameFinancial,
} from '../../lib/firestoreService';
import {
  calcFinancialMetrics,
  calcStockOpnameMetrics,
  downloadAllDepartmentsOpnameTemplate,
  downloadStockOpnameTemplate,
  exportStockOpnameExcel,
  LOCATION_COLUMNS,
  parseAllDepartmentsStockOpnameExcel,
  parseStockOpnameExcel,
  TAX_MULTIPLIER,
  type AllDeptOpnameParseResult,
  type OpnameParseResult,
} from '../../utils/stockOpnameExcel';
import {
  currentMonthISO,
  formatDateID,
  formatDateTimeID,
  formatIDR,
  todayISO,
} from '../../utils/format';
import {
  ConfirmDialog,
  EmptyState,
  MetricBlock,
  Modal,
  PageHeader,
  btnPrimaryClass,
  btnSecondaryClass,
  inputClass,
} from '../ui/Primitives';

type OpnameTab = StockOpnameCategory | 'mobile' | 'consolidated' | 'financial';

interface RowDraft {
  qty: string;
  location: string;
  expDate: string;
}

interface FinDraft {
  inventory: string;
  po: string;
  rtv: string;
  transferIn: string;
  interdept: string;
  transferOut: string;
  netSalesAfterDiscount: string;
  notes: string;
}

interface StockOpnameModuleProps {
  user: UserAccount;
  items: StockOpnameItem[];
  countEntries: StockOpnameCountEntry[];
  financials: StockOpnameFinancial[];
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const fmtNum = (val: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(
    Number.isFinite(val) ? val : 0,
  );

const fmtPct2 = (val: number) =>
  `${(Number.isFinite(val) ? val : 0).toFixed(2).replace('.', ',')}%`;

function parseNumInput(raw: string): number {
  const str = (raw ?? '')
    .trim()
    .replace(/rp/gi, '')
    .replace(/\s+/g, '');
  if (!str || str === '-') return 0;

  let normalized = str;
  const hasComma = str.includes(',');
  const hasDot = str.includes('.');
  if (hasComma && hasDot) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      normalized = str.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = str.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = str.split(',');
    normalized =
      parts.length === 2 && parts[1].length <= 2 ? str.replace(',', '.') : str.replace(/,/g, '');
  } else if (hasDot) {
    const parts = str.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && !str.startsWith('0.'))) {
      normalized = str.replace(/\./g, '');
    }
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function makeFinDraft(existing?: StockOpnameFinancial): FinDraft {
  return {
    inventory: String(existing?.inventory ?? 0),
    po: String(existing?.po ?? 0),
    rtv: String(existing?.rtv ?? 0),
    transferIn: String(existing?.transferIn ?? 0),
    interdept: String(existing?.interdept ?? 0),
    transferOut: String(existing?.transferOut ?? 0),
    netSalesAfterDiscount: String(existing?.netSalesAfterDiscount ?? 0),
    notes: existing?.notes ?? '',
  };
}

export function StockOpnameModule({
  user,
  items,
  countEntries,
  financials,
  onRefresh,
  notify,
}: StockOpnameModuleProps) {
  const isManager = user.role === 'admin' || user.role === 'department_manager';
  const canUpload = isManager || user.role === 'supervisor';

  const [activeTab, setActiveTab] = useState<OpnameTab>('Bakery');
  const [uploadDate, setUploadDate] = useState<string>(todayISO());
  const [catDateFilter, setCatDateFilter] = useState<string>('ALL');
  const [catSearch, setCatSearch] = useState<string>('');

  // Inline editable cell drafts keyed by item.id (Desktop fast editing)
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [savingRowIds, setSavingRowIds] = useState<Record<string, boolean>>({});
  const [savingAll, setSavingAll] = useState<boolean>(false);

  // Mobile Input tab filters
  const [mobCat, setMobCat] = useState<'ALL' | StockOpnameCategory>('ALL');
  const [mobDate, setMobDate] = useState<string>('ALL');
  const [mobSearch, setMobSearch] = useState<string>('');

  // Mobile / Item Detail Pop-Up state (STRICTLY 3 editable fields: Qty, Location, Exp Date)
  const [popupItemId, setPopupItemId] = useState<string | null>(null);
  const [popupQty, setPopupQty] = useState<string>('');
  const [popupLocation, setPopupLocation] = useState<string>('');
  const [popupExpDate, setPopupExpDate] = useState<string>('');
  const [replaceSameLoc, setReplaceSameLoc] = useState<boolean>(true);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [savingPopup, setSavingPopup] = useState<boolean>(false);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);

  // Consolidated view state
  const [conView, setConView] = useState<'items' | 'locations'>('items');
  const [cCat, setCCat] = useState<'ALL' | StockOpnameCategory>('ALL');
  const [cLoc, setCLoc] = useState<string>('ALL');
  const [cStartDate, setCStartDate] = useState<string>('');
  const [cEndDate, setCEndDate] = useState<string>('');
  const [cSearch, setCSearch] = useState<string>('');

  // Financial report state
  const [periodMonth, setPeriodMonth] = useState<string>(currentMonthISO());
  const [finCat, setFinCat] = useState<StockOpnameCategory>('Bakery');
  const [finDrafts, setFinDrafts] = useState<Record<string, FinDraft>>({});
  const [savingFin, setSavingFin] = useState<boolean>(false);

  // Excel upload & validation state (single category)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState<boolean>(false);
  const [parseResult, setParseResult] = useState<OpnameParseResult | null>(null);
  const [replaceBatch, setReplaceBatch] = useState<boolean>(false);
  const [ackErrors, setAckErrors] = useState<boolean>(false);
  const [committingImport, setCommittingImport] = useState<boolean>(false);

  // Unified all-departments Excel upload state (Bakery + Hot Food + Pack from 1 file)
  const allFileInputRef = useRef<HTMLInputElement | null>(null);
  const [allParsing, setAllParsing] = useState<boolean>(false);
  const [allParseResult, setAllParseResult] = useState<AllDeptOpnameParseResult | null>(null);
  const [allReplaceBatch, setAllReplaceBatch] = useState<boolean>(false);
  const [allAckErrors, setAllAckErrors] = useState<boolean>(false);
  const [committingAllImport, setCommittingAllImport] = useState<boolean>(false);

  // Delete & export state
  const [deleteTarget, setDeleteTarget] = useState<StockOpnameItem | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  // Bulk delete (monthly reset) state
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState<boolean>(false);
  const [bulkCategory, setBulkCategory] = useState<StockOpnameCategory | 'ALL'>('ALL');
  const [bulkMode, setBulkMode] = useState<'month' | 'date' | 'all'>('month');
  const [bulkMonth, setBulkMonth] = useState<string>(currentMonthISO());
  const [bulkDate, setBulkDate] = useState<string>('');
  const [bulkIncludeFinancials, setBulkIncludeFinancials] = useState<boolean>(false);
  const [bulkConfirmed, setBulkConfirmed] = useState<boolean>(false);
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false);

  const activeCategory: StockOpnameCategory | null =
    activeTab === 'mobile' || activeTab === 'consolidated' || activeTab === 'financial'
      ? null
      : activeTab;

  const popupItem = useMemo(
    () => (popupItemId ? items.find((i) => i.id === popupItemId) ?? null : null),
    [popupItemId, items],
  );

  const entriesByItemId = useMemo(() => {
    const map: Record<string, StockOpnameCountEntry[]> = {};
    countEntries.forEach((entry) => {
      if (!map[entry.itemId]) map[entry.itemId] = [];
      map[entry.itemId].push(entry);
    });
    Object.values(map).forEach((list) =>
      list.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')),
    );
    return map;
  }, [countEntries]);

  const popupEntries = useMemo(
    () => (popupItem ? entriesByItemId[popupItem.id] || [] : []),
    [popupItem, entriesByItemId],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<StockOpnameCategory, number> = {
      Bakery: 0,
      'Hot Food': 0,
      Pack: 0,
    };
    items.forEach((it) => {
      counts[it.category] = (counts[it.category] || 0) + 1;
    });
    return counts;
  }, [items]);

  const allUniqueDates = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.opnameDate) set.add(i.opnameDate);
    });
    return Array.from(set).sort((a, b) => (b || '').localeCompare(a || ''));
  }, [items]);

  const allLocations = useMemo(() => {
    const s = new Set<string>();
    items.forEach((it) => {
      (it.location || '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .forEach((loc) => s.add(loc));
    });
    countEntries.forEach((e) => {
      if (e.location?.trim()) s.add(e.location.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [items, countEntries]);

  // Category table filtered items
  const catDates = useMemo(() => {
    if (!activeCategory) return [];
    const set = new Set<string>();
    items
      .filter((i) => i.category === activeCategory)
      .forEach((i) => {
        if (i.opnameDate) set.add(i.opnameDate);
      });
    return Array.from(set).sort((a, b) => (b || '').localeCompare(a || ''));
  }, [items, activeCategory]);

  const catItems = useMemo(() => {
    if (!activeCategory) return [];
    const q = catSearch.trim().toLowerCase();
    return items
      .filter((i) => i.category === activeCategory)
      .filter((i) => catDateFilter === 'ALL' || (i.opnameDate || '') === catDateFilter)
      .filter(
        (i) =>
          !q ||
          (i.sku || '').toLowerCase().includes(q) ||
          (i.description || '').toLowerCase().includes(q) ||
          (i.location || '').toLowerCase().includes(q),
      )
      .sort(
        (a, b) =>
          (b.opnameDate || '').localeCompare(a.opnameDate || '') ||
          (a.rowNo ?? 0) - (b.rowNo ?? 0) ||
          (a.sku || '').localeCompare(b.sku || ''),
      );
  }, [items, activeCategory, catDateFilter, catSearch]);

  // Draft helpers
  const getDraft = (item: StockOpnameItem): RowDraft =>
    drafts[item.id] || {
      qty: String(item.qty),
      location: item.location || '',
      expDate: item.expDate || '',
    };

  const setFieldDraft = (item: StockOpnameItem, field: keyof RowDraft, value: string) => {
    setDrafts((prev) => ({
      ...prev,
      [item.id]: {
        ...(prev[item.id] || {
          qty: String(item.qty),
          location: item.location || '',
          expDate: item.expDate || '',
        }),
        [field]: value,
      },
    }));
  };

  const isDirty = (item: StockOpnameItem): boolean => {
    const d = drafts[item.id];
    if (!d) return false;
    return (
      parseNumInput(d.qty) !== item.qty ||
      d.location.trim() !== (item.location || '').trim() ||
      d.expDate.trim() !== (item.expDate || '').trim()
    );
  };

  const dirtyItemsForCategory = useMemo(
    () => catItems.filter((it) => isDirty(it)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catItems, drafts],
  );

  const saveSingleRow = async (item: StockOpnameItem) => {
    const d = getDraft(item);
    const qtyNum = parseNumInput(d.qty);
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      notify('error', `Qty untuk SKU ${item.sku} harus angka 0 atau lebih.`);
      return;
    }
    if (d.expDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(d.expDate.trim())) {
      notify('error', `Format Exp Date SKU ${item.sku} harus YYYY-MM-DD.`);
      return;
    }
    setSavingRowIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await updateStockOpnameEditableFields({
        item,
        qty: qtyNum,
        location: d.location,
        expDate: d.expDate,
        actor: user,
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await onRefresh();
      notify('success', `Perubahan SKU ${item.sku} berhasil disimpan.`);
    } catch {
      notify('error', `Gagal menyimpan SKU ${item.sku}.`);
    } finally {
      setSavingRowIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const saveAllDirtyRows = async () => {
    if (dirtyItemsForCategory.length === 0) return;
    setSavingAll(true);
    let ok = 0;
    let fail = 0;
    const savedIds = new Set<string>();
    for (const item of dirtyItemsForCategory) {
      const d = getDraft(item);
      const qtyNum = parseNumInput(d.qty);
      if (!Number.isFinite(qtyNum) || qtyNum < 0) {
        fail++;
        continue;
      }
      if (d.expDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(d.expDate.trim())) {
        fail++;
        continue;
      }
      try {
        await updateStockOpnameEditableFields({
          item,
          qty: qtyNum,
          location: d.location,
          expDate: d.expDate,
          actor: user,
        });
        savedIds.add(item.id);
        ok++;
      } catch {
        fail++;
      }
    }
    setDrafts((prev) => {
      const next = { ...prev };
      savedIds.forEach((id) => delete next[id]);
      return next;
    });
    await onRefresh();
    setSavingAll(false);
    if (fail === 0) notify('success', `${ok} baris Stock Opname berhasil disimpan.`);
    else notify('error', `${ok} baris disimpan, ${fail} baris gagal (draft yang gagal tetap dipertahankan).`);
  };

  // Live totals for active category table (including unsaved drafts)
  const catTotals = useMemo(() => {
    return catItems.reduce(
      (acc, it) => {
        const d = getDraft(it);
        const qVal = Math.max(0, parseNumInput(d.qty));
        const m = calcStockOpnameMetrics({
          beginning: it.beginning,
          transferIn: it.transferIn,
          transferOut: it.transferOut,
          po: it.po,
          inventory: it.inventory,
          qty: qVal,
          cost: it.cost,
        });
        acc.beginning += it.beginning;
        acc.transferIn += it.transferIn;
        acc.transferOut += it.transferOut;
        acc.po += it.po;
        acc.inventory += it.inventory;
        acc.qty += qVal;
        acc.endingStock += m.endingStock;
        acc.cogsQty += m.cogsQty;
        acc.cogs += m.cogs;
        acc.totalCost += m.totalCost;
        return acc;
      },
      { beginning: 0, transferIn: 0, transferOut: 0, po: 0, inventory: 0, qty: 0, endingStock: 0, cogsQty: 0, cogs: 0, totalCost: 0 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catItems, drafts]);

  // Mobile tab filtered items
  const mobileItems = useMemo(() => {
    const q = mobSearch.trim().toLowerCase();
    return items
      .filter((i) => mobCat === 'ALL' || i.category === mobCat)
      .filter((i) => mobDate === 'ALL' || (i.opnameDate || '') === mobDate)
      .filter(
        (i) =>
          !q ||
          (i.sku || '').toLowerCase().includes(q) ||
          (i.description || '').toLowerCase().includes(q) ||
          (i.location || '').toLowerCase().includes(q),
      )
      .sort(
        (a, b) =>
          (b.opnameDate || '').localeCompare(a.opnameDate || '') ||
          (a.category || '').localeCompare(b.category || '') ||
          (a.rowNo ?? 0) - (b.rowNo ?? 0) ||
          (a.sku || '').localeCompare(b.sku || ''),
      );
  }, [items, mobCat, mobDate, mobSearch]);

  // Open pop-up for an item
  const openCountPopup = (item: StockOpnameItem) => {
    setPopupItemId(item.id);
    setPopupQty('');
    setPopupLocation('');
    setPopupExpDate(item.expDate || '');
    setEditingEntryId(null);
    setReplaceSameLoc(true);
  };

  const startEditEntry = (entry: StockOpnameCountEntry) => {
    setEditingEntryId(entry.id);
    setPopupQty(String(entry.qty));
    setPopupLocation(entry.location);
    setPopupExpDate(entry.expDate || '');
  };

  const handleSavePopup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!popupItem) return;
    const loc = popupLocation.trim();
    const qtyNum = parseNumInput(popupQty);
    if (popupQty.trim() === '' || !Number.isFinite(qtyNum) || qtyNum < 0) {
      notify('error', 'Qty wajib diisi dengan angka 0 atau lebih.');
      return;
    }
    if (!loc) {
      notify('error', 'Location wajib dipilih atau diketik.');
      return;
    }
    if (popupExpDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(popupExpDate.trim())) {
      notify('error', 'Format Exp Date harus YYYY-MM-DD.');
      return;
    }

    setSavingPopup(true);
    try {
      await saveStockOpnameCountEntryAndSync({
        item: popupItem,
        qty: qtyNum,
        location: loc,
        expDate: popupExpDate.trim(),
        replaceExistingAtSameLocation: replaceSameLoc,
        existingEntryId: editingEntryId || undefined,
        actor: user,
      });
      setPopupQty('');
      setPopupLocation('');
      setEditingEntryId(null);
      await onRefresh();
      notify(
        'success',
        `Stok "${loc}" untuk SKU ${popupItem.sku} tersimpan & otomatis dikonsolidasikan.`,
      );
    } catch {
      notify('error', 'Gagal menyimpan input Stock Opname.');
    } finally {
      setSavingPopup(false);
    }
  };

  const handleDeleteEntry = async (entry: StockOpnameCountEntry) => {
    if (!popupItem) return;
    setDeletingEntryId(entry.id);
    try {
      await deleteStockOpnameCountEntryAndSync({
        entry,
        item: popupItem,
        actor: user,
      });
      if (editingEntryId === entry.id) {
        setEditingEntryId(null);
        setPopupQty('');
        setPopupLocation('');
      }
      await onRefresh();
      notify('success', `Entri lokasi "${entry.location}" dihapus & total diperbarui.`);
    } catch {
      notify('error', 'Gagal menghapus entri lokasi.');
    } finally {
      setDeletingEntryId(null);
    }
  };

  // Consolidated Totals (Overall unaffected by filters)
  const overallTotals = useMemo(() => {
    return items.reduce(
      (acc, it) => {
        acc.skuCount += 1;
        acc.beginning += it.beginning;
        acc.transferIn += it.transferIn;
        acc.transferOut += it.transferOut;
        acc.po += it.po;
        acc.inventory += it.inventory;
        acc.qty += it.qty;
        acc.endingStock += it.endingStock;
        const cq = it.inventory - it.endingStock;
        acc.cogsQty += cq;
        acc.cogs += Math.round(cq * it.cost);
        acc.totalCost += it.totalCost;
        return acc;
      },
      { skuCount: 0, beginning: 0, transferIn: 0, transferOut: 0, po: 0, inventory: 0, qty: 0, endingStock: 0, cogsQty: 0, cogs: 0, totalCost: 0 },
    );
  }, [items]);

  const categoryBreakdown = useMemo(() => {
    return STOCK_OPNAME_CATEGORIES.map((cat) => {
      const sub = items.filter((i) => i.category === cat);
      return {
        category: cat,
        skuCount: sub.length,
        entriesCount: countEntries.filter((e) => e.category === cat).length,
        beginning: sub.reduce((s, x) => s + x.beginning, 0),
        transferIn: sub.reduce((s, x) => s + x.transferIn, 0),
        transferOut: sub.reduce((s, x) => s + x.transferOut, 0),
        po: sub.reduce((s, x) => s + x.po, 0),
        inventory: sub.reduce((s, x) => s + x.inventory, 0),
        qty: sub.reduce((s, x) => s + x.qty, 0),
        endingStock: sub.reduce((s, x) => s + x.endingStock, 0),
        cogsQty: sub.reduce((s, x) => s + (x.inventory - x.endingStock), 0),
        cogs: sub.reduce((s, x) => s + Math.round((x.inventory - x.endingStock) * x.cost), 0),
        totalCost: sub.reduce((s, x) => s + x.totalCost, 0),
      };
    });
  }, [items, countEntries]);

  const consolidatedItems = useMemo(() => {
    const q = cSearch.trim().toLowerCase();
    return items
      .filter((it) => cCat === 'ALL' || it.category === cCat)
      .filter((it) => {
        if (cLoc === 'ALL') return true;
        const locs = (it.location || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
        return (
          locs.includes(cLoc) ||
          (entriesByItemId[it.id] || []).some((e) => (e.location || '').trim() === cLoc)
        );
      })
      .filter((it) => !cStartDate || (it.opnameDate || '') >= cStartDate)
      .filter((it) => !cEndDate || (it.opnameDate || '') <= cEndDate)
      .filter(
        (it) =>
          !q ||
          (it.sku || '').toLowerCase().includes(q) ||
          (it.description || '').toLowerCase().includes(q) ||
          (it.location || '').toLowerCase().includes(q),
      );
  }, [items, cCat, cLoc, cStartDate, cEndDate, cSearch, entriesByItemId]);

  const consolidatedEntries = useMemo(() => {
    const q = cSearch.trim().toLowerCase();
    return countEntries
      .filter((e) => cCat === 'ALL' || e.category === cCat)
      .filter((e) => cLoc === 'ALL' || (e.location || '').trim() === cLoc)
      .filter((e) => !cStartDate || (e.opnameDate || '') >= cStartDate)
      .filter((e) => !cEndDate || (e.opnameDate || '') <= cEndDate)
      .filter(
        (e) =>
          !q ||
          (e.sku || '').toLowerCase().includes(q) ||
          (e.description || '').toLowerCase().includes(q) ||
          (e.location || '').toLowerCase().includes(q) ||
          (e.createdByName || '').toLowerCase().includes(q),
      );
  }, [countEntries, cCat, cLoc, cStartDate, cEndDate, cSearch]);

  const filteredTotals = useMemo(() => {
    return consolidatedItems.reduce(
      (acc, it) => {
        acc.beginning += it.beginning;
        acc.transferIn += it.transferIn;
        acc.transferOut += it.transferOut;
        acc.po += it.po;
        acc.inventory += it.inventory;
        acc.qty += it.qty;
        acc.endingStock += it.endingStock;
        const cq = it.inventory - it.endingStock;
        acc.cogsQty += cq;
        acc.cogs += Math.round(cq * it.cost);
        acc.totalCost += it.totalCost;
        return acc;
      },
      { beginning: 0, transferIn: 0, transferOut: 0, po: 0, inventory: 0, qty: 0, endingStock: 0, cogsQty: 0, cogs: 0, totalCost: 0 },
    );
  }, [consolidatedItems]);

  // Excel Handlers
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeCategory) return;
    setParsing(true);
    setReplaceBatch(false);
    setAckErrors(false);
    try {
      const res = await parseStockOpnameExcel(file);
      setParseResult(res);
    } catch {
      notify('error', 'File Excel tidak dapat dibaca. Pastikan format .xlsx/.xls valid.');
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!parseResult || !activeCategory || parseResult.validRows.length === 0) return;
    setCommittingImport(true);
    try {
      const count = await batchUpsertStockOpnameItems({
        category: activeCategory,
        opnameDate: uploadDate,
        rows: parseResult.validRows,
        sourceFile: parseResult.fileName,
        replaceExistingForDate: isManager && replaceBatch,
        existingItems: items,
        existingCounts: countEntries,
        actor: user,
      });
      setParseResult(null);
      setCatDateFilter('ALL');
      await onRefresh();
      notify('success', `${count} SKU berhasil disinkronkan ke kategori ${activeCategory}.`);
    } catch {
      notify('error', 'Gagal menyinkronkan data Excel ke database.');
    } finally {
      setCommittingImport(false);
    }
  };

  const handleDownloadTemplate = async (cat: StockOpnameCategory) => {
    try {
      await downloadStockOpnameTemplate(cat);
      notify('success', `Template Excel ${cat} berhasil diunduh.`);
    } catch {
      notify('error', 'Gagal membuat template Excel.');
    }
  };

  const handleDownloadAllTemplate = async () => {
    try {
      await downloadAllDepartmentsOpnameTemplate();
      notify('success', 'Template Excel Semua Departemen (Bakery, Hot Food, Pack) berhasil diunduh.');
    } catch {
      notify('error', 'Gagal membuat template Excel gabungan.');
    }
  };

  const handleAllFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAllParsing(true);
    setAllReplaceBatch(false);
    setAllAckErrors(false);
    try {
      const res = await parseAllDepartmentsStockOpnameExcel(file);
      setAllParseResult(res);
    } catch {
      notify('error', 'File Excel tidak dapat dibaca. Pastikan format .xlsx/.xls valid.');
    } finally {
      setAllParsing(false);
    }
  };

  const handleConfirmAllImport = async () => {
    if (!allParseResult || allParseResult.totalValidRows === 0) return;
    setCommittingAllImport(true);
    try {
      let totalImported = 0;
      const summaryParts: string[] = [];
      for (const cat of STOCK_OPNAME_CATEGORIES) {
        const rows = allParseResult.rowsByCategory[cat];
        if (rows.length === 0) continue;
        const count = await batchUpsertStockOpnameItems({
          category: cat,
          opnameDate: uploadDate,
          rows,
          sourceFile: allParseResult.fileName,
          replaceExistingForDate: isManager && allReplaceBatch,
          existingItems: items,
          existingCounts: countEntries,
          actor: user,
        });
        totalImported += count;
        summaryParts.push(`${cat}: ${count}`);
      }
      setAllParseResult(null);
      setCatDateFilter('ALL');
      await onRefresh();
      notify(
        'success',
        `${totalImported} SKU berhasil diimpor sekaligus (${summaryParts.join(', ')}).`,
      );
    } catch {
      notify('error', 'Gagal menyinkronkan data semua departemen ke database.');
    } finally {
      setCommittingAllImport(false);
    }
  };

  const handleExportExcel = async (scope: 'category' | 'consolidated') => {
    setExporting(true);
    try {
      if (scope === 'category' && activeCategory) {
        const subsetItems = catItems;
        const subsetEntries = countEntries.filter((e) => e.category === activeCategory);
        await exportStockOpnameExcel({
          title: `STOCK OPNAME — ${activeCategory.toUpperCase()}`,
          fileName: `Stock_Opname_${activeCategory.replace(/\s+/g, '_')}_${todayISO()}.xlsx`,
          items: subsetItems,
          countEntries: subsetEntries,
          financials,
          periodMonth,
          includeCategoryCol: false,
          filterSummary: `Kategori: ${activeCategory}${catDateFilter !== 'ALL' ? ` | Tanggal: ${catDateFilter}` : ''}`,
        });
      } else {
        await exportStockOpnameExcel({
          title: 'LAPORAN KONSOLIDASI STOCK OPNAME — FOOD SERVICE',
          fileName: `Stock_Opname_Konsolidasi_${todayISO()}.xlsx`,
          items: activeTab === 'consolidated' ? consolidatedItems : items,
          countEntries: activeTab === 'consolidated' ? consolidatedEntries : countEntries,
          financials,
          periodMonth,
          includeCategoryCol: true,
          filterSummary: `Kategori: ${cCat} | Lokasi: ${cLoc}${cStartDate || cEndDate ? ` | ${cStartDate || '...'} s/d ${cEndDate || '...'}` : ''}`,
        });
      }
      notify('success', 'File Excel berhasil diekspor.');
    } catch {
      notify('error', 'Gagal mengekspor file Excel.');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteRow = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteStockOpnameItemAndCounts({ item: deleteTarget, actor: user });
      setDeleteTarget(null);
      await onRefresh();
      notify('success', `SKU ${deleteTarget.sku} dan entri lokasi terkait berhasil dihapus.`);
    } catch {
      notify('error', 'Gagal menghapus baris Stock Opname.');
    } finally {
      setDeleting(false);
    }
  };

  // Bulk delete helpers (monthly reset)
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.opnameDate && it.opnameDate.length >= 7) set.add(it.opnameDate.slice(0, 7));
    });
    countEntries.forEach((c) => {
      if (c.opnameDate && c.opnameDate.length >= 7) set.add(c.opnameDate.slice(0, 7));
    });
    financials.forEach((f) => {
      if (f.periodMonth && f.periodMonth.length >= 7) set.add(f.periodMonth.slice(0, 7));
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [items, countEntries, financials]);

  const bulkTargetValue =
    bulkMode === 'month' ? bulkMonth : bulkMode === 'date' ? bulkDate : '';

  const bulkPreview = useMemo(() => {
    const matchesCat = (cat?: string) => bulkCategory === 'ALL' || cat === bulkCategory;
    const matchesDt = (d?: string) => {
      const val = d || '';
      if (bulkMode === 'all') return true;
      if (bulkMode === 'month') return Boolean(bulkMonth) && val.startsWith(bulkMonth);
      return Boolean(bulkDate) && val === bulkDate;
    };
    const matchedItems = items.filter((it) => matchesCat(it.category) && matchesDt(it.opnameDate));
    const matchedItemIds = new Set(matchedItems.map((it) => it.id));
    const matchedCounts = countEntries.filter(
      (c) => matchedItemIds.has(c.itemId) || (matchesCat(c.category) && matchesDt(c.opnameDate)),
    );
    const targetMonth =
      bulkMode === 'month' ? bulkMonth : bulkMode === 'date' ? bulkDate.slice(0, 7) : '';
    const matchedFinancials = financials.filter((f) => {
      if (!matchesCat(f.category)) return false;
      if (bulkMode === 'all') return true;
      return Boolean(targetMonth) && f.periodMonth === targetMonth;
    });
    return {
      itemsCount: matchedItems.length,
      countsCount: matchedCounts.length,
      financialsCount: matchedFinancials.length,
      totalDocs:
        matchedItems.length +
        matchedCounts.length +
        (bulkIncludeFinancials ? matchedFinancials.length : 0),
    };
  }, [items, countEntries, financials, bulkCategory, bulkMode, bulkMonth, bulkDate, bulkIncludeFinancials]);

  const openBulkDelete = (defaultCat: StockOpnameCategory | 'ALL' = 'ALL', defaultDate?: string) => {
    setBulkCategory(defaultCat);
    if (defaultDate && defaultDate !== 'ALL') {
      setBulkMode('date');
      setBulkDate(defaultDate);
      setBulkMonth(defaultDate.slice(0, 7));
    } else {
      setBulkMode('month');
      setBulkMonth(availableMonths[0] || currentMonthISO());
      setBulkDate(allUniqueDates[0] || '');
    }
    setBulkIncludeFinancials(false);
    setBulkConfirmed(false);
    setBulkDeleteOpen(true);
  };

  const handleBulkDelete = async () => {
    if (!bulkConfirmed || bulkPreview.totalDocs === 0) return;
    setBulkDeleting(true);
    try {
      const res = await bulkDeleteStockOpnameData({
        items,
        countEntries,
        financials,
        category: bulkCategory,
        mode: bulkMode,
        targetValue: bulkTargetValue,
        includeFinancials: bulkIncludeFinancials,
        actor: user,
      });
      setDrafts({});
      if (bulkIncludeFinancials) setFinDrafts({});
      setCatDateFilter('ALL');
      setBulkDeleteOpen(false);
      await onRefresh();
      notify(
        'success',
        `Berhasil menghapus ${res.deletedItems} item, ${res.deletedCounts} entri lokasi${
          bulkIncludeFinancials ? `, dan ${res.deletedFinancials} laporan keuangan` : ''
        }.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      notify('error', msg || 'Gagal menghapus data Stock Opname.');
    } finally {
      setBulkDeleting(false);
    }
  };

  // Financial helpers (auto-linked Ending Stock & COGS directly from category's inventory database!)
  const getFinRecord = (cat: StockOpnameCategory) =>
    financials.find((f) => f.category === cat && f.periodMonth === periodMonth);

  const finKey = (cat: StockOpnameCategory) => `${cat}__${periodMonth}`;

  const getFinDraft = (cat: StockOpnameCategory): FinDraft =>
    finDrafts[finKey(cat)] || makeFinDraft(getFinRecord(cat));

  const updateFinDraft = (cat: StockOpnameCategory, patch: Partial<FinDraft>) => {
    const key = finKey(cat);
    const current = finDrafts[key] || makeFinDraft(getFinRecord(cat));
    setFinDrafts((prev) => ({ ...prev, [key]: { ...current, ...patch } }));
  };

  const getLinkedInventoryMetrics = (cat: StockOpnameCategory) => {
    const monthPrefix = periodMonth; // YYYY-MM
    const matchingMonth = items.filter(
      (i) => i.category === cat && i.opnameDate.startsWith(monthPrefix),
    );
    const target = matchingMonth.length > 0 ? matchingMonth : items.filter((i) => i.category === cat);
    return {
      isMonthExact: matchingMonth.length > 0,
      skuCount: target.length,
      endingStockQty: target.reduce((s, x) => s + x.endingStock, 0),
      endingStockValue: target.reduce((s, x) => s + x.totalCost, 0),
      cogsQty: target.reduce((s, x) => s + (x.inventory - x.endingStock), 0),
      cogs: target.reduce((s, x) => s + Math.round((x.inventory - x.endingStock) * x.cost), 0),
    };
  };

  const handleSaveFinancial = async (cat: StockOpnameCategory) => {
    const d = getFinDraft(cat);
    const linked = getLinkedInventoryMetrics(cat);
    setSavingFin(true);
    try {
      await upsertStockOpnameFinancial({
        category: cat,
        periodMonth,
        inventory: parseNumInput(d.inventory),
        po: parseNumInput(d.po),
        rtv: parseNumInput(d.rtv),
        transferIn: parseNumInput(d.transferIn),
        interdept: parseNumInput(d.interdept),
        transferOut: parseNumInput(d.transferOut),
        endingStockQty: linked.endingStockQty,
        endingStockValue: linked.endingStockValue,
        cogs: linked.cogs,
        netSalesAfterDiscount: parseNumInput(d.netSalesAfterDiscount),
        notes: d.notes,
        actor: user,
      });
      setFinDrafts((prev) => {
        const next = { ...prev };
        delete next[finKey(cat)];
        return next;
      });
      await onRefresh();
      notify('success', `Laporan Keuangan ${cat} periode ${periodMonth} berhasil disimpan.`);
    } catch {
      notify('error', 'Gagal menyimpan Laporan Keuangan.');
    } finally {
      setSavingFin(false);
    }
  };

  const activeFinDraft = getFinDraft(finCat);
  const activeFinLinked = getLinkedInventoryMetrics(finCat);
  const activeFinCalc = calcFinancialMetrics({
    inventory: parseNumInput(activeFinDraft.inventory),
    po: parseNumInput(activeFinDraft.po),
    rtv: parseNumInput(activeFinDraft.rtv),
    transferIn: parseNumInput(activeFinDraft.transferIn),
    interdept: parseNumInput(activeFinDraft.interdept),
    transferOut: parseNumInput(activeFinDraft.transferOut),
    cogs: activeFinLinked.cogs,
    netSalesAfterDiscount: parseNumInput(activeFinDraft.netSalesAfterDiscount),
  });

  const combinedFinancialTotals = useMemo(() => {
    return STOCK_OPNAME_CATEGORIES.map((cat) => {
      const d = getFinDraft(cat);
      const linked = getLinkedInventoryMetrics(cat);
      const calc = calcFinancialMetrics({
        inventory: parseNumInput(d.inventory),
        po: parseNumInput(d.po),
        rtv: parseNumInput(d.rtv),
        transferIn: parseNumInput(d.transferIn),
        interdept: parseNumInput(d.interdept),
        transferOut: parseNumInput(d.transferOut),
        cogs: linked.cogs,
        netSalesAfterDiscount: parseNumInput(d.netSalesAfterDiscount),
      });
      return {
        category: cat,
        beginningStock: calc.beginningStock,
        endingStockQty: linked.endingStockQty,
        endingStockValue: linked.endingStockValue,
        cogs: linked.cogs,
        netSalesAfterDiscount: parseNumInput(d.netSalesAfterDiscount),
        netSalesAfterTax: calc.netSalesAfterTax,
        marginValue: calc.marginValue,
        marginPct: calc.marginPct,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, financials, finDrafts, periodMonth]);

  const grandFin = useMemo(() => {
    const sum = combinedFinancialTotals.reduce(
      (acc, r) => {
        acc.beginningStock += r.beginningStock;
        acc.endingStockQty += r.endingStockQty;
        acc.endingStockValue += r.endingStockValue;
        acc.cogs += r.cogs;
        acc.netSalesAfterDiscount += r.netSalesAfterDiscount;
        acc.netSalesAfterTax += r.netSalesAfterTax;
        acc.marginValue += r.marginValue;
        return acc;
      },
      { beginningStock: 0, endingStockQty: 0, endingStockValue: 0, cogs: 0, netSalesAfterDiscount: 0, netSalesAfterTax: 0, marginValue: 0 },
    );
    const marginPct =
      sum.netSalesAfterTax > 0
        ? Math.round((sum.marginValue / sum.netSalesAfterTax) * 10000) / 100
        : 0;
    return { ...sum, marginPct };
  }, [combinedFinancialTotals]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Opname"
        subtitle="Template Excel 22 kolom lokasi, input cepat Android multi-lokasi, COGS Qty (Persediaan − Ending Stock), dan laporan margin real-time."
        action={
          <div className="flex items-center gap-2 flex-wrap">
            {canUpload && (
              <>
                <input
                  ref={allFileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleAllFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleDownloadAllTemplate}
                  className={btnSecondaryClass}
                >
                  <FileSpreadsheet className="w-4 h-4 text-[#E5C158]" />
                  <span>Template Semua Dept</span>
                </button>
                <button
                  type="button"
                  disabled={allParsing}
                  onClick={() => allFileInputRef.current?.click()}
                  className={btnPrimaryClass}
                >
                  <Upload className="w-4 h-4" />
                  <span>{allParsing ? 'Membaca Excel...' : 'Upload Semua Dept'}</span>
                </button>
              </>
            )}
            {isManager && (items.length > 0 || countEntries.length > 0 || financials.length > 0) && (
              <button
                type="button"
                onClick={() => openBulkDelete(activeCategory ?? 'ALL', activeCategory ? catDateFilter : undefined)}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 px-3.5 py-2 text-sm font-medium text-rose-300 transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Hapus Data</span>
              </button>
            )}
            <button
              type="button"
              disabled={exporting || items.length === 0}
              onClick={() => handleExportExcel('consolidated')}
              className={btnSecondaryClass}
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Menyiapkan...' : 'Export Excel'}</span>
            </button>
          </div>
        }
      />

      {/* Responsive Tab Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {STOCK_OPNAME_CATEGORIES.map((cat) => {
          const active = activeTab === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveTab(cat);
                setCatDateFilter('ALL');
              }}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#D4AF37]/20 text-[#E5C158] border-[#D4AF37]/50'
                  : 'bg-[#111827] text-slate-300 border-[#1F2D45] hover:bg-[#1E293B]'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{STOCK_OPNAME_CATEGORY_LABELS[cat]}</span>
              <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#0B1120] text-slate-300">
                {categoryCounts[cat]}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setActiveTab('mobile')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === 'mobile'
              ? 'bg-[#D4AF37]/20 text-[#E5C158] border-[#D4AF37]/50'
              : 'bg-[#111827] text-slate-300 border-[#1F2D45] hover:bg-[#1E293B]'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span>Input Mobile</span>
          <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#0B1120] text-[#E5C158]">
            {countEntries.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('consolidated')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === 'consolidated'
              ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
              : 'bg-[#111827] text-slate-300 border-[#1F2D45] hover:bg-[#1E293B]'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>Konsolidasi</span>
          <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-[#0B1120] text-slate-300">
            {items.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('financial')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            activeTab === 'financial'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
              : 'bg-[#111827] text-slate-300 border-[#1F2D45] hover:bg-[#1E293B]'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Laporan Keuangan</span>
        </button>
      </div>

      {/* ================= CATEGORY TABS (Bakery / Hot Food / Pack) ================= */}
      {activeCategory && (
        <div className="space-y-4">
          {/* Toolbar: Template, Upload Excel, Filters, Save */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-4 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-2.5">
              {canUpload && (
                <>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-slate-400">Tanggal Opname Upload</span>
                    <input
                      type="date"
                      value={uploadDate}
                      onChange={(e) => setUploadDate(e.target.value)}
                      className={`${inputClass} w-40 py-1.5 text-xs font-mono`}
                    />
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className={btnPrimaryClass}
                  >
                    <Upload className="w-4 h-4" />
                    <span>{parsing ? 'Membaca Excel...' : `Upload Excel ${activeCategory}`}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => handleDownloadTemplate(activeCategory)}
                className={btnSecondaryClass}
              >
                <FileSpreadsheet className="w-4 h-4 text-[#E5C158]" />
                <span>Download Template</span>
              </button>

              <button
                type="button"
                disabled={exporting || catItems.length === 0}
                onClick={() => handleExportExcel('category')}
                className={btnSecondaryClass}
              >
                <Download className="w-4 h-4" />
                <span>Export {activeCategory}</span>
              </button>

              {isManager && categoryCounts[activeCategory] > 0 && (
                <button
                  type="button"
                  onClick={() => openBulkDelete(activeCategory, catDateFilter)}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-300 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Data {activeCategory}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-400">Filter Tanggal</span>
                <select
                  value={catDateFilter}
                  onChange={(e) => setCatDateFilter(e.target.value)}
                  className={`${inputClass} w-36 py-1.5 text-xs`}
                >
                  <option value="ALL">Semua Tanggal</option>
                  {catDates.map((d) => (
                    <option key={d} value={d}>
                      {formatDateID(d)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-400">Cari SKU / Nama</span>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={catSearch}
                    onChange={(e) => setCatSearch(e.target.value)}
                    placeholder="Cari SKU, produk, lokasi..."
                    className={`${inputClass} w-48 sm:w-56 pl-8 py-1.5 text-xs`}
                  />
                </div>
              </label>

              {dirtyItemsForCategory.length > 0 && (
                <button
                  type="button"
                  disabled={savingAll}
                  onClick={saveAllDirtyRows}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0B1120] px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingAll ? 'Menyimpan...' : `Simpan Semua (${dirtyItemsForCategory.length})`}</span>
                </button>
              )}
            </div>
          </div>

          {/* KPI Strip for active category */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <MetricBlock label={`Total SKU ${activeCategory}`} value={fmtNum(catItems.length)} />
            <MetricBlock label="Ending Stock (Qty)" value={fmtNum(catTotals.endingStock)} tone="blue" />
            <MetricBlock label="Total Cost" value={formatIDR(catTotals.totalCost)} tone="gold" />
            <MetricBlock
              label="Total COGS Qty"
              value={fmtNum(catTotals.cogsQty)}
              meta="Persediaan − Ending Stock"
              tone={catTotals.cogsQty < 0 ? 'warn' : 'positive'}
            />
          </div>

          {catItems.length === 0 ? (
            <EmptyState
              title={`Belum Ada Data ${activeCategory}`}
              description={`Unduh Template Excel ${activeCategory} lalu unggah file .xlsx/.xls untuk menyinkronkan data inventaris ke aplikasi.`}
              action={
                <div className="flex flex-wrap gap-2 justify-center">
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate(activeCategory)}
                    className={btnSecondaryClass}
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#E5C158]" />
                    <span>Download Template</span>
                  </button>
                  {canUpload && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={btnPrimaryClass}
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload Excel</span>
                    </button>
                  )}
                </div>
              }
            />
          ) : (
            <>
              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400 px-1">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-slate-500" /> Data impor Excel (read-only)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#D4AF37]/30 border border-[#D4AF37]/60" />
                  Kolom edit manual: <strong className="text-[#E5C158]">Qty, Location, Exp Date</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calculator className="w-3 h-3 text-sky-400" /> Rumus otomatis: Ending Stock, COGS Qty (= Persediaan − Ending Stock), Total Cost
                </span>
              </div>

              {/* ANDROID SMARTPHONE: Touch-Friendly Card List */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {catItems.map((item) => {
                  const rowEntryCount = entriesByItemId[item.id]?.length ?? item.entryCount ?? 0;
                  return (
                    <div
                      key={item.id}
                      onClick={() => openCountPopup(item)}
                      className="rounded-xl bg-[#111827] border border-[#1F2D45] active:border-[#D4AF37]/60 p-4 space-y-2.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-semibold text-[#E5C158]">
                              {item.sku}
                            </span>
                            {item.inner && (
                              <span className="text-[11px] text-slate-400">{item.inner}</span>
                            )}
                          </div>
                          <h4 className="text-sm font-semibold text-slate-100 mt-0.5 leading-snug">
                            {item.description}
                          </h4>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCountPopup(item);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#D4AF37] text-[#0B1120] px-2.5 py-1.5 text-xs font-semibold shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Input</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-[#1F2D45]">
                        <div>
                          <div className="text-[10px] text-slate-500">Beginning</div>
                          <div className="font-mono text-slate-200">{fmtNum(item.beginning)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500">Qty / Ending</div>
                          <div className="font-mono font-bold text-[#E5C158]">{fmtNum(item.qty)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">Total Cost</div>
                          <div className="font-mono text-slate-200">{formatIDR(item.totalCost)}</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 text-[#E5C158] shrink-0" />
                          {item.location || 'Belum ada lokasi'}
                        </span>
                        <span className="font-mono shrink-0">
                          {rowEntryCount > 0 ? `${rowEntryCount} lokasi · ` : ''}
                          Exp: {item.expDate || '-'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP / LAPTOP: Exact 15-Column Table */}
              <div className="hidden md:block rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[1440px]">
                    <thead className="bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#E5C158] border-b border-[#1F2D45]">
                      <tr>
                        <th className="px-2.5 py-3 text-left whitespace-nowrap">SKU</th>
                        <th className="px-2.5 py-3 text-left whitespace-nowrap">Inner</th>
                        <th className="px-3 py-3 text-left min-w-[200px]">Description</th>
                        <th className="px-2 py-3 text-right whitespace-nowrap">Beginning</th>
                        <th className="px-2 py-3 text-right whitespace-nowrap">Transfer In</th>
                        <th className="px-2 py-3 text-right whitespace-nowrap">Transfer Out</th>
                        <th className="px-2 py-3 text-right whitespace-nowrap">PO</th>
                        <th className="px-2 py-3 text-right whitespace-nowrap">Inventory</th>
                        <th className="px-2.5 py-3 text-right bg-[#D4AF37]/15 border-x border-[#D4AF37]/25 w-24 whitespace-nowrap">
                          Qty ✎
                        </th>
                        <th className="px-2.5 py-3 text-left bg-[#D4AF37]/15 border-r border-[#D4AF37]/25 min-w-[160px] whitespace-nowrap">
                          Location ✎
                        </th>
                        <th className="px-2.5 py-3 text-left bg-[#D4AF37]/15 border-r border-[#D4AF37]/25 w-36 whitespace-nowrap">
                          Exp Date ✎
                        </th>
                        <th className="px-2 py-3 text-right whitespace-nowrap text-sky-300">Ending Stock</th>
                        <th className="px-2.5 py-3 text-right whitespace-nowrap text-emerald-300">COGS Qty</th>
                        <th className="px-2.5 py-3 text-right whitespace-nowrap">Cost</th>
                        <th className="px-2.5 py-3 text-right whitespace-nowrap">Total Cost</th>
                        <th className="px-2.5 py-3 text-center w-24">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2D45]">
                      {catItems.map((item, idx) => {
                        const d = getDraft(item);
                        const qtyLive = Math.max(0, parseNumInput(d.qty));
                        const live = calcStockOpnameMetrics({
                          beginning: item.beginning,
                          transferIn: item.transferIn,
                          transferOut: item.transferOut,
                          po: item.po,
                          inventory: item.inventory,
                          qty: qtyLive,
                          cost: item.cost,
                        });
                        const dirty = isDirty(item);
                        const rowSaving = Boolean(savingRowIds[item.id]);
                        const entryCnt = entriesByItemId[item.id]?.length ?? item.entryCount ?? 0;

                        return (
                          <tr
                            key={item.id}
                            className={`hover:bg-[#1E293B]/40 ${idx % 2 === 1 ? 'bg-[#0B1120]/30' : ''}`}
                          >
                            <td className="px-2.5 py-2 font-mono font-medium text-slate-100 whitespace-nowrap">
                              <div>{item.sku}</div>
                              <div className="text-[10px] text-slate-500">{item.opnameDate}</div>
                            </td>
                            <td className="px-2.5 py-2 text-slate-300 whitespace-nowrap">
                              {item.inner || '-'}
                            </td>
                            <td className="px-3 py-2 text-slate-200">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-medium">{item.description}</span>
                                {entryCnt > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openCountPopup(item)}
                                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium bg-[#D4AF37]/15 text-[#E5C158] border border-[#D4AF37]/30 hover:bg-[#D4AF37]/25 cursor-pointer"
                                  >
                                    <MapPin className="w-2.5 h-2.5" />
                                    {entryCnt}
                                  </button>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Update: {item.updatedByName}
                                {item.updatedAt ? ` · ${formatDateTimeID(item.updatedAt)}` : ''}
                              </div>
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-300">{fmtNum(item.beginning)}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-300">{fmtNum(item.transferIn)}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-300">{fmtNum(item.transferOut)}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-300">{fmtNum(item.po)}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-300">{fmtNum(item.inventory)}</td>

                            {/* Editable: Qty */}
                            <td className="px-1.5 py-1.5 bg-[#D4AF37]/[0.06] border-x border-[#D4AF37]/20">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={d.qty}
                                onChange={(e) => setFieldDraft(item, 'qty', e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveSingleRow(item);
                                }}
                                className="w-full rounded bg-[#0B1120] border border-[#D4AF37]/40 focus:border-[#E5C158] focus:outline-none px-2 py-1 text-xs text-right font-mono tabular-nums text-[#E5C158] font-semibold"
                              />
                            </td>

                            {/* Editable: Location */}
                            <td className="px-1.5 py-1.5 bg-[#D4AF37]/[0.06] border-r border-[#D4AF37]/20">
                              <input
                                type="text"
                                list={`so-loc-list-${activeCategory}`}
                                value={d.location}
                                onChange={(e) => setFieldDraft(item, 'location', e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveSingleRow(item);
                                }}
                                placeholder="Pilih lokasi..."
                                className="w-full rounded bg-[#0B1120] border border-[#D4AF37]/40 focus:border-[#E5C158] focus:outline-none px-2 py-1 text-xs text-slate-100"
                              />
                            </td>

                            {/* Editable: Exp Date */}
                            <td className="px-1.5 py-1.5 bg-[#D4AF37]/[0.06] border-r border-[#D4AF37]/20">
                              <input
                                type="date"
                                value={d.expDate}
                                onChange={(e) => setFieldDraft(item, 'expDate', e.target.value)}
                                className="w-full rounded bg-[#0B1120] border border-[#D4AF37]/40 focus:border-[#E5C158] focus:outline-none px-2 py-1 text-xs font-mono text-slate-100"
                              />
                            </td>

                            {/* Auto-calculated */}
                            <td className="px-2 py-2 text-right font-mono tabular-nums font-medium text-sky-300">
                              {fmtNum(live.endingStock)}
                            </td>
                            <td
                              className={`px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                live.cogsQty < 0 ? 'text-amber-300' : 'text-emerald-300'
                              }`}
                            >
                              {fmtNum(live.cogsQty)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                              {formatIDR(item.cost)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums font-medium text-slate-100 whitespace-nowrap">
                              {formatIDR(live.totalCost)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => openCountPopup(item)}
                                  title="Input multi-lokasi (pop-up)"
                                  className="p-1.5 rounded text-[#E5C158] hover:bg-[#D4AF37]/15 cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                                {dirty ? (
                                  <button
                                    type="button"
                                    disabled={rowSaving}
                                    onClick={() => saveSingleRow(item)}
                                    title="Simpan baris ini"
                                    className="p-1.5 rounded bg-[#D4AF37] hover:bg-[#E5C158] text-[#0B1120] cursor-pointer disabled:opacity-50"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <span className="p-1.5 text-emerald-400/70 inline-flex" title="Tersinkron">
                                    <Check className="w-3.5 h-3.5" />
                                  </span>
                                )}
                                {isManager && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(item)}
                                    title="Hapus SKU"
                                    className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#0F172A] border-t-2 border-[#293548] font-semibold text-slate-100">
                      <tr>
                        <td colSpan={3} className="px-3 py-3 text-right uppercase tracking-wider text-[11px] text-[#E5C158]">
                          Total {activeCategory} ({catItems.length} SKU)
                        </td>
                        <td className="px-2 py-3 text-right font-mono tabular-nums">{fmtNum(catTotals.beginning)}</td>
                        <td className="px-2 py-3 text-right font-mono tabular-nums">{fmtNum(catTotals.transferIn)}</td>
                        <td className="px-2 py-3 text-right font-mono tabular-nums">{fmtNum(catTotals.transferOut)}</td>
                        <td className="px-2 py-3 text-right font-mono tabular-nums">{fmtNum(catTotals.po)}</td>
                        <td className="px-2 py-3 text-right font-mono tabular-nums">{fmtNum(catTotals.inventory)}</td>
                        <td className="px-2.5 py-3 text-right font-mono tabular-nums text-[#E5C158]">{fmtNum(catTotals.qty)}</td>
                        <td colSpan={2} />
                        <td className="px-2 py-3 text-right font-mono tabular-nums text-sky-300">{fmtNum(catTotals.endingStock)}</td>
                        <td className="px-2.5 py-3 text-right font-mono tabular-nums text-emerald-300 whitespace-nowrap">{fmtNum(catTotals.cogsQty)}</td>
                        <td className="px-2.5 py-3 text-center text-slate-500">—</td>
                        <td className="px-2.5 py-3 text-right font-mono tabular-nums text-[#E5C158] whitespace-nowrap">{formatIDR(catTotals.totalCost)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <datalist id={`so-loc-list-${activeCategory}`}>
                  {Array.from(new Set([...STOCK_OPNAME_LOCATIONS, ...LOCATION_COLUMNS, ...allLocations])).map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================= MOBILE INPUT TAB (ANDROID-OPTIMIZED) ================= */}
      {activeTab === 'mobile' && (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg bg-[#D4AF37]/10 border border-[#D4AF37]/30 px-4 py-3 text-xs text-slate-200">
            <Smartphone className="w-4 h-4 shrink-0 mt-0.5 text-[#E5C158]" />
            <span>
              Ketuk item di bawah untuk membuka <strong>Pop-up Input Stock Opname</strong>. Cukup isi{' '}
              <strong>Qty, Location, dan Exp Date</strong> — semua data impor lainnya terkunci (read-only) dan seluruh hasil
              dari berbagai lokasi langsung digabungkan ke laporan konsolidasi.
            </span>
          </div>

          {/* Filters */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-3.5 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={mobSearch}
                onChange={(e) => setMobSearch(e.target.value)}
                placeholder="Cari SKU, nama produk, atau lokasi..."
                className={`${inputClass} pl-9 py-2.5 text-sm`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['ALL', ...STOCK_OPNAME_CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMobCat(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    mobCat === cat
                      ? 'bg-[#D4AF37] text-[#0B1120] border-[#D4AF37]'
                      : 'bg-[#0B1120] text-slate-300 border-[#1F2D45]'
                  }`}
                >
                  {cat === 'ALL' ? 'Semua Kategori' : cat}
                </button>
              ))}
              <select
                value={mobDate}
                onChange={(e) => setMobDate(e.target.value)}
                className={`${inputClass} w-auto py-1.5 text-xs ml-auto`}
              >
                <option value="ALL">Semua Tanggal</option>
                {allUniqueDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDateID(d)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {mobileItems.length === 0 ? (
            <EmptyState
              title="Belum Ada Item Inventaris"
              description="Unggah data Excel di tab Bakery, Hot Food, atau Pack terlebih dahulu agar daftar item muncul untuk input mobile."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {mobileItems.map((item) => {
                const entryCnt = entriesByItemId[item.id]?.length ?? item.entryCount ?? 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openCountPopup(item)}
                    className="text-left rounded-xl bg-[#111827] border border-[#1F2D45] hover:border-[#D4AF37]/50 active:bg-[#1E293B] p-4 space-y-3 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-[#E5C158]">{item.sku}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            {item.category}
                          </span>
                        </div>
                        <h4 className="text-sm font-semibold text-slate-100 mt-1 line-clamp-2">
                          {item.description}
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Inner: {item.inner || '-'} · {item.opnameDate}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 px-2.5 py-1.5 text-center shrink-0">
                        <div className="text-[9px] uppercase text-[#E5C158]/80">Total Qty</div>
                        <div className="font-mono text-sm font-bold text-[#E5C158]">
                          {fmtNum(item.qty)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-2 border-t border-[#1F2D45] text-slate-400">
                      <span className="inline-flex items-center gap-1 truncate max-w-[65%]">
                        <MapPin className="w-3 h-3 text-[#E5C158] shrink-0" />
                        <span className="truncate">{item.location || 'Belum ada lokasi'}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-300 shrink-0">
                        {entryCnt > 0 ? `${entryCnt} lokasi` : '+ Input'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= CONSOLIDATED MULTI-LOCATION VIEW ================= */}
      {activeTab === 'consolidated' && (
        <div className="space-y-5">
          {/* Overall Totals (Unaffected by filters) */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-400">
              Total Akumulasi Keseluruhan (Bakery + Hot Food + Pack — semua lokasi)
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <MetricBlock label="Total SKU" value={fmtNum(overallTotals.skuCount)} />
              <MetricBlock label="Entri Lokasi" value={fmtNum(countEntries.length)} tone="blue" />
              <MetricBlock label="Ending Stock (Qty)" value={fmtNum(overallTotals.endingStock)} tone="blue" />
              <MetricBlock label="Total Cost" value={formatIDR(overallTotals.totalCost)} tone="gold" />
              <MetricBlock
                label="Total COGS Qty"
                value={fmtNum(overallTotals.cogsQty)}
                meta="Persediaan − Ending Stock"
                tone={overallTotals.cogsQty < 0 ? 'warn' : 'positive'}
              />
            </div>
          </div>

          {/* Category Summary Table */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2D45] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">Ringkasan per Kategori</h3>
              <span className="text-[11px] text-slate-400">Tersinkron otomatis</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0F172A] text-[10px] uppercase tracking-wider text-slate-400 border-b border-[#1F2D45]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Kategori</th>
                    <th className="px-3 py-2.5 text-right">SKU</th>
                    <th className="px-3 py-2.5 text-right">Entri Lokasi</th>
                    <th className="px-3 py-2.5 text-right">Beginning</th>
                    <th className="px-3 py-2.5 text-right">Qty / Ending</th>
                    <th className="px-4 py-2.5 text-right">COGS Qty</th>
                    <th className="px-4 py-2.5 text-right">Total Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2D45]">
                  {categoryBreakdown.map((b) => (
                    <tr key={b.category} className="hover:bg-[#1E293B]/30">
                      <td className="px-4 py-2.5 font-medium text-slate-100">{b.category}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300">{fmtNum(b.skuCount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300">{fmtNum(b.entriesCount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-slate-300">{fmtNum(b.beginning)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-sky-300">{fmtNum(b.endingStock)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-300">{fmtNum(b.cogsQty)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#E5C158]">{formatIDR(b.totalCost)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#0F172A] border-t border-[#293548] font-semibold">
                  <tr>
                    <td className="px-4 py-2.5 text-[#E5C158]">TOTAL</td>
                    <td className="px-3 py-2.5 text-right font-mono">{fmtNum(overallTotals.skuCount)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{fmtNum(countEntries.length)}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{fmtNum(overallTotals.beginning)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-sky-300">{fmtNum(overallTotals.endingStock)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-emerald-300">{fmtNum(overallTotals.cogsQty)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-[#E5C158]">{formatIDR(overallTotals.totalCost)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Filter & View Switcher */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg bg-[#0B1120] border border-[#1F2D45] p-1">
                <button
                  type="button"
                  onClick={() => setConView('items')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    conView === 'items' ? 'bg-[#D4AF37] text-[#0B1120]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Ringkasan SKU (15 Kolom)
                </button>
                <button
                  type="button"
                  onClick={() => setConView('locations')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                    conView === 'locations' ? 'bg-[#D4AF37] text-[#0B1120]' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Rincian Per Lokasi ({consolidatedEntries.length})
                </button>
              </div>
              {(cCat !== 'ALL' || cLoc !== 'ALL' || cStartDate || cEndDate || cSearch) && (
                <button
                  type="button"
                  onClick={() => {
                    setCCat('ALL');
                    setCLoc('ALL');
                    setCStartDate('');
                    setCEndDate('');
                    setCSearch('');
                  }}
                  className={btnSecondaryClass}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filter</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <select
                value={cCat}
                onChange={(e) => setCCat(e.target.value as 'ALL' | StockOpnameCategory)}
                className={`${inputClass} py-1.5 text-xs`}
              >
                <option value="ALL">Semua Kategori</option>
                {STOCK_OPNAME_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={cLoc}
                onChange={(e) => setCLoc(e.target.value)}
                className={`${inputClass} py-1.5 text-xs`}
              >
                <option value="ALL">Semua Lokasi</option>
                {allLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={cStartDate}
                onChange={(e) => setCStartDate(e.target.value)}
                className={`${inputClass} py-1.5 text-xs font-mono`}
                aria-label="Dari tanggal"
              />
              <input
                type="date"
                value={cEndDate}
                onChange={(e) => setCEndDate(e.target.value)}
                className={`${inputClass} py-1.5 text-xs font-mono`}
                aria-label="Sampai tanggal"
              />
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={cSearch}
                  onChange={(e) => setCSearch(e.target.value)}
                  placeholder="Cari SKU / nama / lokasi..."
                  className={`${inputClass} pl-8 py-1.5 text-xs`}
                />
              </div>
            </div>
          </div>

          {conView === 'items' ? (
            consolidatedItems.length === 0 ? (
              <EmptyState
                title="Tidak Ada Data Sesuai Filter"
                description="Sesuaikan filter kategori, lokasi, atau rentang tanggal."
              />
            ) : (
              <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[1460px]">
                    <thead className="bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#E5C158] border-b border-[#1F2D45]">
                      <tr>
                        <th className="px-2.5 py-3 text-left">Category</th>
                        <th className="px-2.5 py-3 text-left">Date</th>
                        <th className="px-2.5 py-3 text-left">SKU</th>
                        <th className="px-2.5 py-3 text-left">Inner</th>
                        <th className="px-3 py-3 text-left min-w-[190px]">Description</th>
                        <th className="px-2 py-3 text-right">Beginning</th>
                        <th className="px-2 py-3 text-right">Transfer In</th>
                        <th className="px-2 py-3 text-right">Transfer Out</th>
                        <th className="px-2 py-3 text-right">PO</th>
                        <th className="px-2 py-3 text-right">Inventory</th>
                        <th className="px-2 py-3 text-right bg-[#D4AF37]/10">Qty</th>
                        <th className="px-2.5 py-3 text-left bg-[#D4AF37]/10">Location</th>
                        <th className="px-2.5 py-3 text-left bg-[#D4AF37]/10">Exp Date</th>
                        <th className="px-2 py-3 text-right text-sky-300">Ending Stock</th>
                        <th className="px-2.5 py-3 text-right text-emerald-300">COGS Qty</th>
                        <th className="px-2.5 py-3 text-right">Cost</th>
                        <th className="px-2.5 py-3 text-right">Total Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2D45]">
                      {consolidatedItems.map((it, idx) => {
                        const rowCogsQty = it.inventory - it.endingStock;
                        return (
                          <tr
                            key={it.id}
                            onClick={() => openCountPopup(it)}
                            className={`hover:bg-[#D4AF37]/[0.06] cursor-pointer ${idx % 2 === 1 ? 'bg-[#0B1120]/30' : ''}`}
                          >
                            <td className="px-2.5 py-2 whitespace-nowrap font-medium text-slate-200">{it.category}</td>
                            <td className="px-2.5 py-2 font-mono text-slate-400 whitespace-nowrap">{it.opnameDate}</td>
                            <td className="px-2.5 py-2 font-mono text-slate-100 whitespace-nowrap">{it.sku}</td>
                            <td className="px-2.5 py-2 text-slate-300 whitespace-nowrap">{it.inner || '-'}</td>
                            <td className="px-3 py-2 text-slate-200">{it.description}</td>
                            <td className="px-2 py-2 text-right font-mono text-slate-300">{fmtNum(it.beginning)}</td>
                            <td className="px-2 py-2 text-right font-mono text-slate-300">{fmtNum(it.transferIn)}</td>
                            <td className="px-2 py-2 text-right font-mono text-slate-300">{fmtNum(it.transferOut)}</td>
                            <td className="px-2 py-2 text-right font-mono text-slate-300">{fmtNum(it.po)}</td>
                            <td className="px-2 py-2 text-right font-mono text-slate-300">{fmtNum(it.inventory)}</td>
                            <td className="px-2 py-2 text-right font-mono font-semibold text-[#E5C158] bg-[#D4AF37]/[0.05]">{fmtNum(it.qty)}</td>
                            <td className="px-2.5 py-2 text-slate-200 bg-[#D4AF37]/[0.05]">{it.location || '-'}</td>
                            <td className="px-2.5 py-2 font-mono text-slate-300 whitespace-nowrap bg-[#D4AF37]/[0.05]">{it.expDate || '-'}</td>
                            <td className="px-2 py-2 text-right font-mono text-sky-300">{fmtNum(it.endingStock)}</td>
                            <td
                              className={`px-2.5 py-2 text-right font-mono whitespace-nowrap ${
                                rowCogsQty < 0 ? 'text-amber-300' : 'text-emerald-300'
                              }`}
                            >
                              {fmtNum(rowCogsQty)}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono text-slate-300 whitespace-nowrap">{formatIDR(it.cost)}</td>
                            <td className="px-2.5 py-2 text-right font-mono font-medium text-slate-100 whitespace-nowrap">{formatIDR(it.totalCost)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#0F172A] border-t-2 border-[#293548] font-semibold">
                      <tr>
                        <td colSpan={5} className="px-3 py-3 text-right uppercase tracking-wider text-[11px] text-[#E5C158]">
                          Total Ditampilkan ({consolidatedItems.length} SKU)
                        </td>
                        <td className="px-2 py-3 text-right font-mono">{fmtNum(filteredTotals.beginning)}</td>
                        <td className="px-2 py-3 text-right font-mono">{fmtNum(filteredTotals.transferIn)}</td>
                        <td className="px-2 py-3 text-right font-mono">{fmtNum(filteredTotals.transferOut)}</td>
                        <td className="px-2 py-3 text-right font-mono">{fmtNum(filteredTotals.po)}</td>
                        <td className="px-2 py-3 text-right font-mono">{fmtNum(filteredTotals.inventory)}</td>
                        <td className="px-2 py-3 text-right font-mono text-[#E5C158]">{fmtNum(filteredTotals.qty)}</td>
                        <td colSpan={2} />
                        <td className="px-2 py-3 text-right font-mono text-sky-300">{fmtNum(filteredTotals.endingStock)}</td>
                        <td className="px-2.5 py-3 text-right font-mono text-emerald-300 whitespace-nowrap">{fmtNum(filteredTotals.cogsQty)}</td>
                        <td className="px-2.5 py-3 text-center text-slate-500">—</td>
                        <td className="px-2.5 py-3 text-right font-mono text-[#E5C158] whitespace-nowrap">{formatIDR(filteredTotals.totalCost)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )
          ) : consolidatedEntries.length === 0 ? (
            <EmptyState
              title="Belum Ada Entri Per Lokasi"
              description="Gunakan tab Input Mobile atau tombol + pada tabel kategori untuk menambahkan hasil hitung per lokasi."
            />
          ) : (
            <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse min-w-[780px]">
                  <thead className="bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#E5C158] border-b border-[#1F2D45]">
                    <tr>
                      <th className="px-3 py-3 text-left">Category</th>
                      <th className="px-3 py-3 text-left">SKU</th>
                      <th className="px-3 py-3 text-left">Description</th>
                      <th className="px-3 py-3 text-left">Location</th>
                      <th className="px-3 py-3 text-right">Qty</th>
                      <th className="px-3 py-3 text-left">Exp Date</th>
                      <th className="px-3 py-3 text-left">Input Oleh & Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2D45]">
                    {consolidatedEntries.map((e, idx) => (
                      <tr key={e.id} className={idx % 2 === 1 ? 'bg-[#0B1120]/30' : ''}>
                        <td className="px-3 py-2.5 font-medium text-slate-200">{e.category}</td>
                        <td className="px-3 py-2.5 font-mono text-slate-100">{e.sku}</td>
                        <td className="px-3 py-2.5 text-slate-200">{e.description}</td>
                        <td className="px-3 py-2.5 text-[#E5C158] font-medium">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            {e.location}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-300">
                          {fmtNum(e.qty)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-300">{e.expDate || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-400">
                          <div>{e.createdByName}</div>
                          {(e.updatedAt || e.createdAt) && (
                            <div className="text-[10px] text-slate-500">
                              {formatDateTimeID(e.updatedAt || e.createdAt)}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= FINANCIAL REPORTING TAB ================= */}
      {activeTab === 'financial' && (
        <div className="space-y-5">
          {/* Period & Category Selector */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-slate-400">Periode Laporan (Bulan)</span>
                <input
                  type="month"
                  value={periodMonth}
                  onChange={(e) => setPeriodMonth(e.target.value)}
                  className={`${inputClass} w-44 py-1.5 text-xs font-mono`}
                />
              </label>
              <div className="flex gap-1.5">
                {STOCK_OPNAME_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFinCat(cat)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      finCat === cat
                        ? 'bg-[#D4AF37] text-[#0B1120] border-[#D4AF37]'
                        : 'bg-[#0B1120] text-slate-300 border-[#1F2D45] hover:bg-[#1E293B]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
            {canUpload && (
              <button
                type="button"
                disabled={savingFin}
                onClick={() => handleSaveFinancial(finCat)}
                className={btnPrimaryClass}
              >
                <Save className="w-4 h-4" />
                <span>{savingFin ? 'Menyimpan...' : `Simpan Laporan ${finCat}`}</span>
              </button>
            )}
          </div>

          {/* 5 Structured Financial Sections (A–E) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* A. Beginning Stock Calculation */}
            <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#E5C158]">
                  A. Beginning Stock Calculation — {finCat}
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                  Beginning Stock = Inventory + PO + Transfer In + Interdept − RTV − Transfer Out
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { key: 'inventory', label: 'Inventory (+)' },
                  { key: 'po', label: 'PO (+)' },
                  { key: 'transferIn', label: 'Transfer In (+)' },
                  { key: 'interdept', label: 'Interdepartmental Transfer (+)' },
                  { key: 'rtv', label: 'RTV (−)' },
                  { key: 'transferOut', label: 'Transfer Out (−)' },
                ].map(({ key, label }) => (
                  <label key={key} className="space-y-1">
                    <span className="block text-xs font-medium text-slate-300">{label}</span>
                    <input
                      type="number"
                      step="any"
                      disabled={!canUpload}
                      value={activeFinDraft[key as keyof FinDraft]}
                      onChange={(e) =>
                        updateFinDraft(finCat, { [key]: e.target.value } as Partial<FinDraft>)
                      }
                      className={`${inputClass} text-right font-mono tabular-nums disabled:opacity-60`}
                    />
                  </label>
                ))}
              </div>
              <div className="rounded-lg bg-[#0B1120] border border-[#D4AF37]/30 px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Beginning Stock (Otomatis)</span>
                <span className="text-lg font-mono font-bold text-[#E5C158] tabular-nums">
                  {formatIDR(activeFinCalc.beginningStock)}
                </span>
              </div>
            </div>

            {/* B, C, D, E */}
            <div className="space-y-4">
              {/* B & C Auto-linked from Inventory DB */}
              <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-sky-300">
                      B. Ending Stock & C. COGS (Tersinkron Otomatis)
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {activeFinLinked.isMonthExact
                        ? `Terhubung ke ${activeFinLinked.skuCount} SKU ${finCat} bulan ${periodMonth}`
                        : `Menampilkan akumulasi ${activeFinLinked.skuCount} SKU ${finCat} (belum ada data bulan ${periodMonth})`}
                    </p>
                  </div>
                  <Layers className="w-4 h-4 text-sky-400 shrink-0" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-3 py-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Ending Stock (Qty)</div>
                    <div className="text-base font-mono font-bold text-sky-300 mt-0.5">
                      {fmtNum(activeFinLinked.endingStockQty)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-3 py-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Ending Stock (Rp)</div>
                    <div className="text-sm font-mono font-bold text-slate-100 mt-1">
                      {formatIDR(activeFinLinked.endingStockValue)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-3 py-2.5">
                    <div className="text-[10px] uppercase text-slate-400">Total COGS (Rp)</div>
                    <div className="text-sm font-mono font-bold text-emerald-300 mt-1">
                      {formatIDR(activeFinLinked.cogs)}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                      COGS Qty: {fmtNum(activeFinLinked.cogsQty)}
                    </div>
                  </div>
                </div>
              </div>

              {/* D. Net Sales Calculation */}
              <div className="rounded-xl bg-[#111827] border border-[#1F2D45] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-100">D. Net Sales Calculation</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block text-xs font-medium text-slate-300">
                      Net Sales After Discount (Manual)
                    </span>
                    <input
                      type="number"
                      step="any"
                      disabled={!canUpload}
                      value={activeFinDraft.netSalesAfterDiscount}
                      onChange={(e) =>
                        updateFinDraft(finCat, { netSalesAfterDiscount: e.target.value })
                      }
                      className={`${inputClass} text-right font-mono tabular-nums disabled:opacity-60`}
                    />
                  </label>
                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-slate-300">
                      Net Sales After Tax (÷ {TAX_MULTIPLIER})
                    </span>
                    <div className="w-full rounded-lg bg-[#0B1120] border border-sky-500/35 px-3 py-2 text-sm text-right font-mono font-bold text-sky-300 tabular-nums">
                      {formatIDR(activeFinCalc.netSalesAfterTax)}
                    </div>
                  </div>
                </div>
              </div>

              {/* E. Gross Margin & Margin Percentage */}
              <div className="rounded-xl bg-[#111827] border border-emerald-500/30 p-5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-emerald-300">
                    E. Gross Margin & Margin Percentage
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    Margin Value = Net Sales After Tax − COGS · Margin % = (Margin Value ÷ Net Sales After Tax) × 100%
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-4 py-3">
                    <div className="text-[11px] text-slate-400">Margin Value</div>
                    <div
                      className={`text-lg font-mono font-bold mt-1 tabular-nums ${
                        activeFinCalc.marginValue < 0 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {formatIDR(activeFinCalc.marginValue)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-4 py-3">
                    <div className="text-[11px] text-slate-400">Margin Percentage</div>
                    <div
                      className={`text-lg font-mono font-bold mt-1 tabular-nums ${
                        activeFinCalc.marginPct < 0 ? 'text-rose-400' : 'text-[#E5C158]'
                      }`}
                    >
                      {fmtPct2(activeFinCalc.marginPct)}
                    </div>
                  </div>
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-400">Catatan Rekonsiliasi (Opsional)</span>
                  <input
                    type="text"
                    disabled={!canUpload}
                    value={activeFinDraft.notes}
                    onChange={(e) => updateFinDraft(finCat, { notes: e.target.value })}
                    placeholder="Contoh: Penyesuaian RTV akhir bulan..."
                    className={`${inputClass} py-1.5 text-xs disabled:opacity-60`}
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Combined 3-Category Financial Summary Table */}
          <div className="rounded-xl bg-[#111827] border border-[#1F2D45] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2D45] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100">
                Ringkasan Keuangan Gabungan ({periodMonth})
              </h3>
              <span className="text-[11px] text-slate-400">Tax divisor: ÷ 1.1</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#0F172A] text-[10px] uppercase tracking-wider text-[#E5C158] border-b border-[#1F2D45]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Kategori</th>
                    <th className="px-3 py-2.5 text-right">Beginning Stock</th>
                    <th className="px-3 py-2.5 text-right">Ending (Qty)</th>
                    <th className="px-3 py-2.5 text-right">Ending (Rp)</th>
                    <th className="px-3 py-2.5 text-right">COGS</th>
                    <th className="px-3 py-2.5 text-right">Net Sales Disc.</th>
                    <th className="px-3 py-2.5 text-right">Net Sales Tax</th>
                    <th className="px-3 py-2.5 text-right">Margin Value</th>
                    <th className="px-4 py-2.5 text-right">Margin %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1F2D45]">
                  {combinedFinancialTotals.map((r) => (
                    <tr key={r.category} className="hover:bg-[#1E293B]/30">
                      <td className="px-4 py-2.5 font-medium text-slate-100">{r.category}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatIDR(r.beginningStock)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-sky-300">{fmtNum(r.endingStockQty)}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatIDR(r.endingStockValue)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-emerald-300">{formatIDR(r.cogs)}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatIDR(r.netSalesAfterDiscount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-sky-300">{formatIDR(r.netSalesAfterTax)}</td>
                      <td className={`px-3 py-2.5 text-right font-mono font-semibold ${r.marginValue < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {formatIDR(r.marginValue)}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono font-semibold ${r.marginPct < 0 ? 'text-rose-400' : 'text-[#E5C158]'}`}>
                        {fmtPct2(r.marginPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-[#0F172A] border-t-2 border-[#293548] font-semibold">
                  <tr>
                    <td className="px-4 py-3 text-[#E5C158]">TOTAL</td>
                    <td className="px-3 py-3 text-right font-mono">{formatIDR(grandFin.beginningStock)}</td>
                    <td className="px-3 py-3 text-right font-mono text-sky-300">{fmtNum(grandFin.endingStockQty)}</td>
                    <td className="px-3 py-3 text-right font-mono">{formatIDR(grandFin.endingStockValue)}</td>
                    <td className="px-3 py-3 text-right font-mono text-emerald-300">{formatIDR(grandFin.cogs)}</td>
                    <td className="px-3 py-3 text-right font-mono">{formatIDR(grandFin.netSalesAfterDiscount)}</td>
                    <td className="px-3 py-3 text-right font-mono text-sky-300">{formatIDR(grandFin.netSalesAfterTax)}</td>
                    <td className="px-3 py-3 text-right font-mono text-emerald-400">{formatIDR(grandFin.marginValue)}</td>
                    <td className="px-4 py-3 text-right font-mono text-[#E5C158]">{fmtPct2(grandFin.marginPct)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= MOBILE STOCK OPNAME INPUT POP-UP ================= */}
      <Modal
        open={Boolean(popupItem)}
        title={popupItem ? `Stock Opname — ${popupItem.sku}` : 'Input Stock Opname'}
        subtitle={popupItem ? `${popupItem.category} · ${popupItem.opnameDate}` : undefined}
        maxWidth="max-w-2xl"
        onClose={() => {
          if (!savingPopup) {
            setPopupItemId(null);
            setEditingEntryId(null);
          }
        }}
      >
        {popupItem && (
          <div className="space-y-4">
            {/* Read-only Item Details (synchronized from Excel) */}
            <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1 font-mono text-xs px-2 py-0.5 rounded bg-[#1E293B] text-[#E5C158]">
                      <Lock className="w-3 h-3" /> {popupItem.sku}
                    </span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                      {popupItem.category}
                    </span>
                  </div>
                  <h4 className="text-base font-semibold text-slate-100 mt-1.5">
                    {popupItem.description}
                  </h4>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Inner: <strong className="text-slate-200">{popupItem.inner || '-'}</strong> · Cost:{' '}
                    <strong className="text-slate-200 font-mono">{formatIDR(popupItem.cost)}</strong>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-[11px] pt-2 border-t border-[#1F2D45]">
                <div>
                  <div className="text-slate-500">Beginning</div>
                  <div className="font-mono text-slate-200">{fmtNum(popupItem.beginning)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Trf In</div>
                  <div className="font-mono text-slate-200">{fmtNum(popupItem.transferIn)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Trf Out</div>
                  <div className="font-mono text-slate-200">{fmtNum(popupItem.transferOut)}</div>
                </div>
                <div>
                  <div className="text-slate-500">PO</div>
                  <div className="font-mono text-slate-200">{fmtNum(popupItem.po)}</div>
                </div>
                <div>
                  <div className="text-slate-500">Inventory</div>
                  <div className="font-mono text-slate-200">{fmtNum(popupItem.inventory)}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-[#1F2D45]">
                <div className="rounded-lg bg-[#111827] border border-[#1F2D45] px-2.5 py-2">
                  <div className="text-[10px] text-slate-400 uppercase">Qty Gabungan</div>
                  <div className="font-mono text-base font-bold text-[#E5C158]">{fmtNum(popupItem.qty)}</div>
                </div>
                <div className="rounded-lg bg-[#111827] border border-[#1F2D45] px-2.5 py-2">
                  <div className="text-[10px] text-slate-400 uppercase">COGS Qty</div>
                  <div
                    className={`font-mono text-base font-bold ${
                      popupItem.inventory - popupItem.endingStock < 0
                        ? 'text-amber-300'
                        : 'text-emerald-300'
                    }`}
                  >
                    {fmtNum(popupItem.inventory - popupItem.endingStock)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#111827] border border-[#1F2D45] px-2.5 py-2">
                  <div className="text-[10px] text-slate-400 uppercase">Total Cost</div>
                  <div className="font-mono text-xs font-semibold text-slate-100 mt-1">{formatIDR(popupItem.totalCost)}</div>
                </div>
                <div className="rounded-lg bg-[#111827] border border-[#1F2D45] px-2.5 py-2">
                  <div className="text-[10px] text-slate-400 uppercase">Lokasi Terdata</div>
                  <div className="text-xs text-slate-200 truncate mt-1" title={popupItem.location || '-'}>
                    {popupItem.location || '-'}
                  </div>
                </div>
              </div>
            </div>

            {/* Strictly 3 Editable Fields: Qty, Location, Exp Date */}
            <form
              onSubmit={handleSavePopup}
              className="rounded-xl bg-[#111827] border border-[#D4AF37]/35 p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-sm font-semibold text-[#E5C158]">
                  {editingEntryId ? 'Edit Entri Lokasi' : 'Input Stock Opname Baru'}
                </h5>
                {editingEntryId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEntryId(null);
                      setPopupQty('');
                      setPopupLocation('');
                    }}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Batal Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="space-y-1">
                  <span className="block text-xs font-medium text-slate-200">
                    Qty <span className="text-rose-400">*</span>
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    required
                    value={popupQty}
                    onChange={(e) => setPopupQty(e.target.value)}
                    placeholder="Masukkan jumlah fisik"
                    className={`${inputClass} py-2.5 text-base font-mono font-bold text-[#E5C158]`}
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-xs font-medium text-slate-200">
                    Exp Date
                  </span>
                  <input
                    type="date"
                    value={popupExpDate}
                    onChange={(e) => setPopupExpDate(e.target.value)}
                    className={`${inputClass} py-2.5 text-sm font-mono`}
                  />
                </label>
              </div>

              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="block text-xs font-medium text-slate-200">
                    Location <span className="text-rose-400">*</span>
                  </span>
                  <input
                    type="text"
                    required
                    list="popup-so-locations"
                    value={popupLocation}
                    onChange={(e) => setPopupLocation(e.target.value)}
                    placeholder="Pilih cepat di bawah atau ketik lokasi..."
                    className={`${inputClass} py-2.5 text-sm`}
                  />
                  <datalist id="popup-so-locations">
                    {Array.from(new Set([...STOCK_OPNAME_LOCATIONS, ...LOCATION_COLUMNS, ...allLocations])).map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                </label>

                <div className="flex flex-wrap gap-1.5">
                  {STOCK_OPNAME_LOCATIONS.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      onClick={() => setPopupLocation(loc)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                        popupLocation.trim().toLowerCase() === loc.toLowerCase()
                          ? 'bg-[#D4AF37] text-[#0B1120] border-[#D4AF37]'
                          : 'bg-[#0B1120] text-slate-300 border-[#293548] hover:border-[#D4AF37]/50'
                      }`}
                    >
                      {loc}
                    </button>
                  ))}
                </div>
              </div>

              {!editingEntryId && (
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceSameLoc}
                    onChange={(e) => setReplaceSameLoc(e.target.checked)}
                    className="rounded border-[#293548]"
                  />
                  <span>Perbarui otomatis jika saya sudah pernah input di lokasi yang sama (cegah duplikasi)</span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingPopup}
                  onClick={() => {
                    setPopupItemId(null);
                    setEditingEntryId(null);
                  }}
                  className={btnSecondaryClass}
                >
                  Tutup
                </button>
                <button type="submit" disabled={savingPopup} className={btnPrimaryClass}>
                  <Save className="w-4 h-4" />
                  <span>
                    {savingPopup
                      ? 'Menyimpan...'
                      : editingEntryId
                        ? 'Simpan Perubahan'
                        : 'Simpan & Konsolidasikan'}
                  </span>
                </button>
              </div>
            </form>

            {/* Existing Entries Breakdown */}
            <div className="rounded-xl bg-[#0B1120] border border-[#1F2D45] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#0F172A] border-b border-[#1F2D45] flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200">
                  Rincian Multi-Lokasi ({popupEntries.length} entri)
                </span>
                <span className="text-[11px] text-slate-400">Otomatis digabung</span>
              </div>

              {popupEntries.length === 0 ? (
                <div className="px-4 py-5 text-center text-xs text-slate-400">
                  Belum ada entri lokasi untuk item ini.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#111827] text-[10px] uppercase text-slate-400 border-b border-[#1F2D45]">
                      <tr>
                        <th className="px-3 py-2 text-left">Location</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-left">Exp Date</th>
                        <th className="px-3 py-2 text-left">Oleh</th>
                        <th className="px-2 py-2 text-center w-20">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2D45]">
                      {popupEntries.map((entry) => {
                        const canModify =
                          isManager ||
                          entry.createdByUid === user.uid ||
                          (user.role === 'supervisor' && entry.id.startsWith('soce_'));
                        return (
                          <tr key={entry.id}>
                            <td className="px-3 py-2 font-medium text-slate-200">{entry.location}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-[#E5C158]">
                              {fmtNum(entry.qty)}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-300">{entry.expDate || '-'}</td>
                            <td className="px-3 py-2 text-slate-400 text-[11px]">{entry.createdByName}</td>
                            <td className="px-2 py-2 text-center">
                              {canModify ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => startEditEntry(entry)}
                                    title="Edit entri"
                                    className="p-1 rounded text-slate-400 hover:text-[#E5C158] cursor-pointer"
                                  >
                                    <PencilLine className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingEntryId === entry.id}
                                    onClick={() => handleDeleteEntry(entry)}
                                    title="Hapus entri"
                                    className="p-1 rounded text-slate-400 hover:text-rose-400 cursor-pointer disabled:opacity-40"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-600">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-[#0F172A] border-t border-[#293548] font-semibold">
                      <tr>
                        <td className="px-3 py-2 text-[#E5C158] text-[11px] uppercase">Total Gabungan</td>
                        <td className="px-3 py-2 text-right font-mono text-[#E5C158]">
                          {fmtNum(popupEntries.reduce((s, e) => s + e.qty, 0))}
                        </td>
                        <td colSpan={3} className="px-3 py-2 text-[11px] text-slate-400">
                          Exp terdekat: <span className="font-mono text-slate-200">{popupItem.expDate || '-'}</span>
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ================= EXCEL VALIDATION & PREVIEW MODAL ================= */}
      <Modal
        open={Boolean(parseResult)}
        title={parseResult ? `Validasi Upload Excel — ${activeCategory}` : 'Validasi Excel'}
        subtitle={parseResult ? `${parseResult.fileName} · Sheet: ${parseResult.sheetName || '-'}` : undefined}
        maxWidth="max-w-3xl"
        onClose={() => {
          if (!committingImport) setParseResult(null);
        }}
      >
        {parseResult && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3">
                <div className="flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
                  <CheckCircle2 className="w-4 h-4" /> Baris Valid
                </div>
                <div className="text-2xl font-mono font-bold text-emerald-200 mt-1">
                  {parseResult.validRows.length}
                </div>
              </div>
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3">
                <div className="flex items-center gap-1.5 text-xs text-rose-300 font-medium">
                  <AlertTriangle className="w-4 h-4" /> Baris Error
                </div>
                <div className="text-2xl font-mono font-bold text-rose-200 mt-1">
                  {parseResult.errors.length}
                </div>
              </div>
              <div className="rounded-lg bg-[#0B1120] border border-[#1F2D45] p-3 col-span-2 sm:col-span-1">
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Info className="w-4 h-4" /> Tanggal Target
                </div>
                <div className="text-sm font-mono font-semibold text-[#E5C158] mt-2">
                  {uploadDate}
                </div>
                {parseResult.detectedLocationColumns > 0 && (
                  <div className="text-[10px] text-sky-300 mt-0.5">
                    {parseResult.detectedLocationColumns} kolom lokasi terdeteksi
                  </div>
                )}
              </div>
            </div>

            {parseResult.errors.length > 0 && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 space-y-2">
                <div className="text-xs font-semibold text-rose-300">
                  Daftar Error Validasi ({parseResult.errors.length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 text-xs text-rose-200">
                  {parseResult.errors.slice(0, 50).map((err, i) => (
                    <div key={i}>
                      Baris {err.rowNumber || '-'} [{err.column}]: {err.message}
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 pt-2 border-t border-rose-500/20 text-xs text-rose-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ackErrors}
                    onChange={(e) => setAckErrors(e.target.checked)}
                  />
                  <span>Abaikan baris error dan tetap sinkronkan {parseResult.validRows.length} baris valid.</span>
                </label>
              </div>
            )}

            {parseResult.validRows.length > 0 && (
              <div className="space-y-2">
                <div className="max-h-56 overflow-auto rounded-lg border border-[#1F2D45]">
                  <table className="w-full text-[11px]">
                    <thead className="bg-[#0F172A] text-slate-300 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-2 text-left">SKU</th>
                        <th className="px-2.5 py-2 text-left">Description</th>
                        <th className="px-2 py-2 text-right">Beg</th>
                        <th className="px-2 py-2 text-right">Inv</th>
                        <th className="px-2 py-2 text-right">Qty</th>
                        <th className="px-2 py-2 text-left">Location</th>
                        <th className="px-2.5 py-2 text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1F2D45] bg-[#0B1120]">
                      {parseResult.validRows.slice(0, 30).map((r) => (
                        <tr key={r.sku}>
                          <td className="px-2.5 py-1.5 font-mono text-[#E5C158]">{r.sku}</td>
                          <td className="px-2.5 py-1.5 text-slate-200">{r.description}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtNum(r.beginning)}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtNum(r.inventory)}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtNum(r.qty)}</td>
                          <td className="px-2 py-1.5 text-slate-300">{r.location || '-'}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono">{formatIDR(r.cost)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {isManager && (
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceBatch}
                      onChange={(e) => setReplaceBatch(e.target.checked)}
                    />
                    <span>Ganti seluruh data {activeCategory} pada tanggal {uploadDate} (unchecked = perbarui & pertahankan input lokasi existing)</span>
                  </label>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
              <button
                type="button"
                disabled={committingImport}
                onClick={() => setParseResult(null)}
                className={btnSecondaryClass}
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={
                  committingImport ||
                  parseResult.validRows.length === 0 ||
                  (parseResult.errors.length > 0 && !ackErrors)
                }
                onClick={handleConfirmImport}
                className={btnPrimaryClass}
              >
                <Upload className="w-4 h-4" />
                <span>
                  {committingImport
                    ? 'Menyinkronkan...'
                    : `Sinkronkan ${parseResult.validRows.length} Baris`}
                </span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Item Stock Opname"
        message={
          deleteTarget
            ? `Hapus SKU "${deleteTarget.sku} — ${deleteTarget.description}" (${deleteTarget.opnameDate}) dari kategori ${deleteTarget.category}?`
            : ''
        }
        confirmLabel="Hapus"
        danger
        loading={deleting}
        onConfirm={handleDeleteRow}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Bulk Delete Modal (Beginning of Month Reset) */}
      <Modal
        open={bulkDeleteOpen}
        onClose={() => {
          if (!bulkDeleting) setBulkDeleteOpen(false);
        }}
        title="Hapus Data Stock Opname"
        subtitle="Bersihkan data lama per bulan, tanggal, atau semua data sebelum mengunggah data baru di awal bulan."
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">Kategori</span>
              <select
                value={bulkCategory}
                onChange={(e) => {
                  setBulkCategory(e.target.value as StockOpnameCategory | 'ALL');
                  setBulkConfirmed(false);
                }}
                className={inputClass}
              >
                <option value="ALL">Semua Kategori (Bakery, Hot Food, Pack)</option>
                {STOCK_OPNAME_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {STOCK_OPNAME_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">Periode yang Dihapus</span>
              <select
                value={bulkMode}
                onChange={(e) => {
                  setBulkMode(e.target.value as 'month' | 'date' | 'all');
                  setBulkConfirmed(false);
                }}
                className={inputClass}
              >
                <option value="month">Per Bulan</option>
                <option value="date">Per Tanggal Opname</option>
                <option value="all">Semua Tanggal (Reset Total)</option>
              </select>
            </label>
          </div>

          {bulkMode === 'month' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">Pilih Bulan</span>
              {availableMonths.length > 0 ? (
                <select
                  value={bulkMonth}
                  onChange={(e) => {
                    setBulkMonth(e.target.value);
                    setBulkConfirmed(false);
                  }}
                  className={`${inputClass} font-mono`}
                >
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="month"
                  value={bulkMonth}
                  onChange={(e) => {
                    setBulkMonth(e.target.value);
                    setBulkConfirmed(false);
                  }}
                  className={`${inputClass} font-mono`}
                />
              )}
            </label>
          )}

          {bulkMode === 'date' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">Pilih Tanggal Opname</span>
              <select
                value={bulkDate}
                onChange={(e) => {
                  setBulkDate(e.target.value);
                  setBulkConfirmed(false);
                }}
                className={`${inputClass} font-mono`}
              >
                <option value="">-- Pilih tanggal --</option>
                {allUniqueDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDateID(d)} ({d})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex items-start gap-2.5 rounded-lg bg-[#0B1120] border border-[#1F2D45] p-3 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkIncludeFinancials}
              onChange={(e) => {
                setBulkIncludeFinancials(e.target.checked);
                setBulkConfirmed(false);
              }}
              className="mt-0.5"
            />
            <span>
              Ikut hapus data <strong className="text-slate-100">Laporan Keuangan</strong> yang sesuai periode &amp; kategori ({bulkPreview.financialsCount} dokumen ditemukan).
            </span>
          </label>

          {/* Live Summary Preview */}
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Ringkasan Data yang Akan Dihapus Permanen</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-[#0B1120]/80 border border-rose-500/20 py-2 px-1">
                <div className="text-base font-mono font-bold text-rose-200 tabular-nums">
                  {bulkPreview.itemsCount}
                </div>
                <div className="text-[10px] text-slate-400">Item SKU</div>
              </div>
              <div className="rounded-lg bg-[#0B1120]/80 border border-rose-500/20 py-2 px-1">
                <div className="text-base font-mono font-bold text-rose-200 tabular-nums">
                  {bulkPreview.countsCount}
                </div>
                <div className="text-[10px] text-slate-400">Entri Lokasi</div>
              </div>
              <div className="rounded-lg bg-[#0B1120]/80 border border-rose-500/20 py-2 px-1">
                <div className="text-base font-mono font-bold text-rose-200 tabular-nums">
                  {bulkIncludeFinancials ? bulkPreview.financialsCount : 0}
                </div>
                <div className="text-[10px] text-slate-400">Lap. Keuangan</div>
              </div>
            </div>
            {bulkPreview.totalDocs === 0 && (
              <p className="text-[11px] text-slate-300 text-center pt-1">
                Tidak ada data yang cocok dengan pilihan di atas.
              </p>
            )}
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkConfirmed}
              disabled={bulkPreview.totalDocs === 0}
              onChange={(e) => setBulkConfirmed(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Saya memahami bahwa data yang dipilih akan dihapus permanen dari Firestore dan tidak dapat dibatalkan.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
            <button
              type="button"
              disabled={bulkDeleting}
              onClick={() => setBulkDeleteOpen(false)}
              className={btnSecondaryClass}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={bulkDeleting || !bulkConfirmed || bulkPreview.totalDocs === 0}
              onClick={handleBulkDelete}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>
                {bulkDeleting
                  ? 'Menghapus...'
                  : `Hapus Permanen (${bulkPreview.totalDocs})`}
              </span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Unified All-Departments Excel Import Preview Modal */}
      <Modal
        open={Boolean(allParseResult)}
        onClose={() => {
          if (!committingAllImport) setAllParseResult(null);
        }}
        title="Impor Sekaligus Semua Departemen"
        subtitle={
          allParseResult
            ? `${allParseResult.fileName} · Mode: ${
                allParseResult.detectedMode === 'multi-sheet'
                  ? 'Multi-Sheet Departemen'
                  : allParseResult.detectedMode === 'category-column'
                    ? 'Kolom Kategori'
                    : 'Format Belum Dikenali'
              }`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {allParseResult && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <label className="space-y-1">
                <span className="block text-xs font-medium text-slate-300">
                  Tanggal Opname untuk Semua Departemen
                </span>
                <input
                  type="date"
                  value={uploadDate}
                  onChange={(e) => setUploadDate(e.target.value)}
                  className={`${inputClass} w-48 font-mono text-sm`}
                />
              </label>
              <p className="text-xs text-slate-400">
                Sheet terbaca:{' '}
                <span className="text-slate-200 font-medium">
                  {allParseResult.sheetsRead.length > 0
                    ? allParseResult.sheetsRead.join(', ')
                    : '-'}
                </span>
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              {STOCK_OPNAME_CATEGORIES.map((cat) => {
                const count = allParseResult.rowsByCategory[cat].length;
                const errCount = allParseResult.errorsByCategory[cat].length;
                return (
                  <div
                    key={cat}
                    className="rounded-lg bg-[#0B1120] border border-[#1F2D45] px-3 py-2.5"
                  >
                    <p className="font-mono text-xl font-bold text-[#E5C158] tabular-nums">
                      {count}
                    </p>
                    <p className="text-xs text-slate-300 font-medium">{cat}</p>
                    {errCount > 0 && (
                      <p className="text-[11px] text-rose-400 mt-0.5 tabular-nums">
                        {errCount} error
                      </p>
                    )}
                  </div>
                );
              })}
              <div className="rounded-lg bg-[#0B1120] border border-emerald-500/35 px-3 py-2.5">
                <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                  {allParseResult.totalValidRows}
                </p>
                <p className="text-xs text-slate-300 font-medium">Total SKU Siap</p>
                {allParseResult.totalErrors > 0 && (
                  <p className="text-[11px] text-rose-400 mt-0.5 tabular-nums">
                    {allParseResult.totalErrors} total error
                  </p>
                )}
              </div>
            </div>

            {allParseResult.totalErrors > 0 && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    Ditemukan {allParseResult.totalErrors} baris bermasalah yang akan dilewati
                  </span>
                </div>
                <div className="max-h-36 overflow-y-auto text-[11px] text-rose-200 space-y-1 font-mono">
                  {[
                    ...allParseResult.unmappedErrors,
                    ...STOCK_OPNAME_CATEGORIES.flatMap((c) => allParseResult.errorsByCategory[c]),
                  ]
                    .slice(0, 40)
                    .map((err, i) => (
                      <div key={i}>
                        Baris {err.rowNumber} [{err.column}]: {err.message}
                      </div>
                    ))}
                </div>
                {allParseResult.totalValidRows > 0 && (
                  <label className="flex items-center gap-2 text-xs text-rose-100 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allAckErrors}
                      onChange={(e) => setAllAckErrors(e.target.checked)}
                    />
                    <span>Lewati baris yang error dan lanjutkan impor baris valid</span>
                  </label>
                )}
              </div>
            )}

            {isManager && allParseResult.totalValidRows > 0 && (
              <label className="flex items-start gap-2.5 text-xs text-slate-300 rounded-lg bg-[#0B1120] border border-[#1F2D45] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allReplaceBatch}
                  onChange={(e) => setAllReplaceBatch(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Ganti seluruh data lama pada tanggal{' '}
                  <strong className="text-slate-100 font-mono">{uploadDate}</strong> untuk
                  departemen yang terdapat di dalam file ini.
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1F2D45]">
              <button
                type="button"
                disabled={committingAllImport}
                onClick={() => setAllParseResult(null)}
                className={btnSecondaryClass}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  committingAllImport ||
                  allParseResult.totalValidRows === 0 ||
                  (allParseResult.totalErrors > 0 && !allAckErrors)
                }
                onClick={handleConfirmAllImport}
                className={btnPrimaryClass}
              >
                <Upload className="w-4 h-4" />
                <span>
                  {committingAllImport
                    ? 'Mengimpor...'
                    : `Impor Semua Departemen (${allParseResult.totalValidRows})`}
                </span>
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
