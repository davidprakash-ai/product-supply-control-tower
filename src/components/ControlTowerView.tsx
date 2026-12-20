import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileSearch,
  GitCompareArrows,
  Loader2,
  MailCheck,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Timer,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {
  ActivityEvent,
  ActivityEventType,
  DataQualityReport,
  EarlyDelayHorizon,
  EmailWipAnalysisState,
  ExceptionReviewDecision,
  NavSection,
  ParsedWorkbookData,
  PoLineRecord,
  SeverityLevel,
} from '../types/supply';
import {assessOpenPoEarlyDelayRisks} from '../utils/earlyDelayRisk';
import {
  formatReadableDate,
  formatReadableTimestamp,
  formatUsd,
} from '../utils/formatters';
import {getExceptionStableKey} from '../utils/poDataQuality';
import {AsOfDateControl, type AsOfDateMode} from './AsOfDateControl';
import {InfoTooltip} from './InfoTooltip';
import {SeverityIndicator} from './SeverityIndicator';
import {WorkbookUploadPanel} from './WorkbookUploadPanel';

interface ControlTowerViewProps {
  workbookData: ParsedWorkbookData | null;
  dqReport: DataQualityReport | null;
  dqAsOfDateIso: string;
  asOfDateMode: AsOfDateMode;
  customAsOfDateIso: string;
  onChangeAsOfDateMode: (mode: AsOfDateMode) => void;
  onChangeCustomAsOfDate: (isoDate: string) => void;
  wipAnalyses: Record<number, EmailWipAnalysisState>;
  dqReviewDecisions: Record<string, ExceptionReviewDecision>;
  activityLog: ActivityEvent[];
  parseError: string | null;
  isParsing: boolean;
  onUploadFile: (file: File) => void;
  onClearWorkbook: () => void;
  onNavigateSection: (section: NavSection) => void;
  onOpenWipAlert: (emailRowIndex: number) => void;
  onOpenQualityAlert: (exceptionKey: string) => void;
  isBatchAnalyzing?: boolean;
  batchProgress?: {
    completed: number;
    total: number;
    currentVendor: string | null;
  } | null;
  onBatchAnalyzeEmails?: () => void;
  onCancelBatchAnalyze?: () => void;
}

type StatusFilter = 'All' | 'Open' | 'Shipped' | 'Missing Fields';
type RiskFilter = 'All' | SeverityLevel;
type SheetTab = 'po-lines' | 'vendor-master' | 'vendor-emails';
type PoSortKey =
  | 'rowIndex'
  | 'poNumber'
  | 'style'
  | 'vendor'
  | 'orderQty'
  | 'plannedExFactory'
  | 'dutyRate'
  | 'status'
  | 'risk';
type VendorSortKey =
  | 'rowIndex'
  | 'vendor'
  | 'country'
  | 'monthlyCapacity'
  | 'bookedLoad'
  | 'onTimeRate'
  | 'qualityScore'
  | 'strategicTier'
  | 'capacityLastUpdated';
type EmailSortKey = 'rowIndex' | 'date' | 'vendor' | 'subject' | 'risk';

interface HighPriorityAlert {
  id: string;
  source: 'WIP' | 'DQ';
  severity: 'Critical' | 'Warning';
  title: string;
  detail: string;
  vendor: string;
  meta: string;
  actionLabel: string;
  onOpen: () => void;
}

const SEVERITY_RANK: Record<SeverityLevel, number> = {
  Critical: 3,
  Warning: 2,
  Nominal: 1,
};

function renderActivityIcon(type: ActivityEventType) {
  switch (type) {
    case 'Email analysed':
      return <MailCheck className="h-3.5 w-3.5 text-teal-800 shrink-0" aria-hidden="true" />;
    case 'PO matched':
      return <GitCompareArrows className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-hidden="true" />;
    case 'Discrepancy detected':
      return <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" aria-hidden="true" />;
    case 'Exception created':
      return <ShieldAlert className="h-3.5 w-3.5 text-red-700 shrink-0" aria-hidden="true" />;
    case 'Human review completed':
      return <ClipboardCheck className="h-3.5 w-3.5 text-teal-900 shrink-0" aria-hidden="true" />;
  }
}

export function ControlTowerView({
  workbookData,
  dqReport,
  dqAsOfDateIso,
  asOfDateMode,
  customAsOfDateIso,
  onChangeAsOfDateMode,
  onChangeCustomAsOfDate,
  wipAnalyses,
  dqReviewDecisions,
  activityLog,
  parseError,
  isParsing,
  onUploadFile,
  onClearWorkbook,
  onNavigateSection,
  onOpenWipAlert,
  onOpenQualityAlert,
  isBatchAnalyzing = false,
  batchProgress = null,
  onBatchAnalyzeEmails,
  onCancelBatchAnalyze,
}: ControlTowerViewProps) {
  const [activeSheetTab, setActiveSheetTab] = useState<SheetTab>('po-lines');
  const [searchQuery, setSearchQuery] = useState('');
  const [vendorFilter, setVendorFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('All');
  const [selectedRowIndex, setSelectedRowIndex] = useState<number | null>(null);
  const [activityTypeFilter, setActivityTypeFilter] = useState<
    'All' | ActivityEventType
  >('All');
  const [isAlertsExpanded, setIsAlertsExpanded] = useState(false);
  const [isActivityExpanded, setIsActivityExpanded] = useState(false);
  const [earlyHorizon, setEarlyHorizon] = useState<EarlyDelayHorizon>('30d');
  const [showAllWatchlist, setShowAllWatchlist] = useState(false);
  const [isWatchlistExpanded, setIsWatchlistExpanded] = useState(true);

  // Table sort state
  const [poSortKey, setPoSortKey] = useState<PoSortKey>('risk');
  const [poSortDir, setPoSortDir] = useState<'asc' | 'desc'>('desc');
  const [vendorSortKey, setVendorSortKey] = useState<VendorSortKey>('vendor');
  const [vendorSortDir, setVendorSortDir] = useState<'asc' | 'desc'>('asc');
  const [emailSortKey, setEmailSortKey] = useState<EmailSortKey>('date');
  const [emailSortDir, setEmailSortDir] = useState<'asc' | 'desc'>('desc');
  const [sheetSearch, setSheetSearch] = useState('');

  const poLines = workbookData?.poLines ?? [];
  const vendorMaster = workbookData?.vendorMaster ?? [];
  const vendorEmails = workbookData?.vendorEmails ?? [];

  // Map each PO line rowIndex -> highest deterministic DQ severity + exception count
  const dqRiskByPoRow = useMemo(() => {
    const map = new Map<
      number,
      {severity: SeverityLevel; count: number; firstKey: string | null}
    >();
    if (!dqReport) return map;
    for (const ex of dqReport.exceptions) {
      if (ex.sourceSheet !== 'PO Lines') continue;
      const existing = map.get(ex.rowIndex);
      const key = getExceptionStableKey(ex);
      if (!existing) {
        map.set(ex.rowIndex, {
          severity: ex.severity,
          count: 1,
          firstKey: key,
        });
      } else {
        existing.count += 1;
        if (SEVERITY_RANK[ex.severity] > SEVERITY_RANK[existing.severity]) {
          existing.severity = ex.severity;
          existing.firstKey = key;
        }
      }
    }
    return map;
  }, [dqReport]);

  // Map PO number -> highest WIP risk level from analyzed emails
  const wipRiskByPoNumber = useMemo(() => {
    const map = new Map<string, {severity: SeverityLevel; emailRowIndex: number}>();
    for (const analysis of Object.values(wipAnalyses)) {
      if (!analysis.reconciliation) continue;
      for (const rec of analysis.reconciliation.poReconciliations) {
        const key = rec.extractedPoNumber.trim().toUpperCase();
        const existing = map.get(key);
        if (
          !existing ||
          SEVERITY_RANK[rec.riskLevel] > SEVERITY_RANK[existing.severity]
        ) {
          map.set(key, {
            severity: rec.riskLevel,
            emailRowIndex: analysis.emailRowIndex,
          });
        }
      }
    }
    return map;
  }, [wipAnalyses]);

  const getPoRowRisk = (row: PoLineRecord): SeverityLevel => {
    let best: SeverityLevel = 'Nominal';
    if (
      row.poDate.isSuspicious ||
      row.plannedExFactory.isSuspicious ||
      row.latestVendorExFactory.isSuspicious ||
      row.actualExFactory.isSuspicious
    ) {
      best = 'Critical';
    }
    const dqInfo = dqRiskByPoRow.get(row.rowIndex);
    if (dqInfo && SEVERITY_RANK[dqInfo.severity] > SEVERITY_RANK[best]) {
      best = dqInfo.severity;
    }
    const poKey = row.poNumber.normalized.trim().toUpperCase();
    if (poKey) {
      const wipInfo = wipRiskByPoNumber.get(poKey);
      if (wipInfo && SEVERITY_RANK[wipInfo.severity] > SEVERITY_RANK[best]) {
        best = wipInfo.severity;
      }
    }
    if (row.missingFields.length > 0 && SEVERITY_RANK['Warning'] > SEVERITY_RANK[best]) {
      best = 'Warning';
    }
    return best;
  };

  const analyzedEmailCount = useMemo(
    () => Object.values(wipAnalyses).filter((a) => a.extraction !== null).length,
    [wipAnalyses],
  );
  const pendingEmailCount = Math.max(0, vendorEmails.length - analyzedEmailCount);

  const earlyDelayItems = useMemo(() => {
    if (!workbookData) return [];
    const rawItems = assessOpenPoEarlyDelayRisks(
      workbookData,
      dqAsOfDateIso,
      wipAnalyses,
      earlyHorizon,
    );
    const q = searchQuery.trim().toLowerCase();
    return rawItems.filter((item) => {
      const r = item.poLine;
      if (
        vendorFilter !== 'All' &&
        (r.vendor.raw ?? '').trim().toLowerCase() !== vendorFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        categoryFilter !== 'All' &&
        r.category.normalized !== categoryFilter
      ) {
        return false;
      }
      if (riskFilter !== 'All' && item.riskLevel !== riskFilter) {
        return false;
      }
      if (q.length > 0) {
        const hay = [
          r.poNumber.normalized,
          r.style.normalized,
          r.vendor.normalized,
          r.category.normalized,
          ...item.signals.map((s) => s.label),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    categoryFilter,
    dqAsOfDateIso,
    earlyHorizon,
    riskFilter,
    searchQuery,
    vendorFilter,
    wipAnalyses,
    workbookData,
  ]);

  const watchlistSummary = useMemo(() => {
    let critical = 0;
    let warning = 0;
    const silentVendors = new Set<string>();
    for (const item of earlyDelayItems) {
      if (item.riskLevel === 'Critical') critical += 1;
      else if (item.riskLevel === 'Warning') warning += 1;
      if (item.signals.some((s) => s.code === 'SILENT_VENDOR')) {
        silentVendors.add(item.poLine.vendor.raw ?? 'Unknown');
      }
    }
    return {
      critical,
      warning,
      silentVendorCount: silentVendors.size,
    };
  }, [earlyDelayItems]);

  const highRiskVendorUpdates = useMemo(() => {
    return Object.values(wipAnalyses).filter(
      (a) =>
        a.reconciliation &&
        (a.reconciliation.overallRisk === 'Critical' ||
          a.reconciliation.overallRisk === 'Warning'),
    );
  }, [wipAnalyses]);

  const pendingDqReviewCount = useMemo(() => {
    if (!dqReport) return 0;
    return dqReport.exceptions.filter((ex) => {
      const st = dqReviewDecisions[getExceptionStableKey(ex)]?.status ?? 'Pending';
      return st === 'Pending' || st === 'Investigation Required';
    }).length;
  }, [dqReport, dqReviewDecisions]);

  const availableVendors = useMemo(() => {
    const set = new Set<string>();
    for (const r of poLines) if (r.vendor.raw) set.add(r.vendor.raw.trim());
    for (const v of vendorMaster) if (v.vendor.raw) set.add(v.vendor.raw.trim());
    for (const e of vendorEmails) if (e.vendor.raw) set.add(e.vendor.raw.trim());
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [poLines, vendorEmails, vendorMaster]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const row of poLines) {
      if (row.category.normalized) set.add(row.category.normalized);
    }
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [poLines]);

  // High-priority alerts combining WIP risks and deterministic DQ exceptions
  const highPriorityAlerts = useMemo<HighPriorityAlert[]>(() => {
    const alerts: HighPriorityAlert[] = [];

    for (const analysis of Object.values(wipAnalyses)) {
      if (!analysis.reconciliation) continue;
      if (
        analysis.reconciliation.overallRisk !== 'Critical' &&
        analysis.reconciliation.overallRisk !== 'Warning'
      ) {
        continue;
      }
      const email = vendorEmails.find((e) => e.rowIndex === analysis.emailRowIndex);
      const vendorLabel =
        email?.vendor.raw ?? analysis.extraction?.vendor ?? `Email Row ${analysis.emailRowIndex}`;
      const matchedCount = analysis.reconciliation.poReconciliations.length;
      alerts.push({
        id: `wip-${analysis.emailRowIndex}`,
        source: 'WIP',
        severity: analysis.reconciliation.overallRisk,
        title: email?.subject.raw ?? `Vendor update · Row ${analysis.emailRowIndex}`,
        detail: analysis.reconciliation.recommendedNextAction,
        vendor: vendorLabel,
        meta: `${matchedCount} PO link${matchedCount === 1 ? '' : 's'} · ${analysis.decision.status}`,
        actionLabel: 'Inspect Update',
        onOpen: () => onOpenWipAlert(analysis.emailRowIndex),
      });
    }

    if (dqReport) {
      const sortedEx = [...dqReport.exceptions].sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === 'Critical' ? -1 : 1;
        return a.rowIndex - b.rowIndex;
      });
      for (const ex of sortedEx) {
        if (ex.severity !== 'Critical' && alerts.length >= 8) continue;
        const key = getExceptionStableKey(ex);
        const reviewStatus = dqReviewDecisions[key]?.status ?? 'Pending';
        if (reviewStatus === 'Accepted' || reviewStatus === 'Rejected') continue;
        alerts.push({
          id: `dq-${key}`,
          source: 'DQ',
          severity: ex.severity,
          title: `${ex.exceptionType}${ex.poNumber ? ` · ${ex.poNumber}` : ''}`,
          detail: ex.explanation,
          vendor: ex.vendor ?? ex.sourceSheet,
          meta: `${ex.id} · ${ex.fieldName} · ${reviewStatus}`,
          actionLabel: 'Inspect Exception',
          onOpen: () => onOpenQualityAlert(key),
        });
      }
    }

    return alerts
      .filter((a) => {
        if (vendorFilter !== 'All') {
          if (a.vendor.trim().toLowerCase() !== vendorFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (riskFilter !== 'All' && a.severity !== riskFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.severity !== b.severity) return a.severity === 'Critical' ? -1 : 1;
        if (a.source !== b.source) return a.source === 'WIP' ? -1 : 1;
        return a.title.localeCompare(b.title);
      })
      .slice(0, 10);
  }, [
    dqReport,
    dqReviewDecisions,
    onOpenQualityAlert,
    onOpenWipAlert,
    riskFilter,
    vendorEmails,
    vendorFilter,
    wipAnalyses,
  ]);

  const filteredActivity = useMemo(() => {
    return activityLog.filter((item) => {
      if (activityTypeFilter !== 'All' && item.type !== activityTypeFilter) {
        return false;
      }
      return true;
    });
  }, [activityLog, activityTypeFilter]);

  const filteredPoRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return poLines.filter((row) => {
      if (
        vendorFilter !== 'All' &&
        (row.vendor.raw ?? '').trim().toLowerCase() !== vendorFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (
        categoryFilter !== 'All' &&
        row.category.normalized !== categoryFilter
      ) {
        return false;
      }
      if (statusFilter === 'Open' && row.statusCategory !== 'open') return false;
      if (statusFilter === 'Shipped' && row.statusCategory !== 'shipped') return false;
      if (statusFilter === 'Missing Fields' && row.missingFields.length === 0) {
        return false;
      }
      const risk = getPoRowRisk(row);
      if (riskFilter !== 'All' && risk !== riskFilter) return false;
      if (q.length > 0) {
        const haystack = [
          row.poNumber.normalized,
          row.brand.normalized,
          row.category.normalized,
          row.style.normalized,
          row.vendor.normalized,
          row.factoryCountry.raw ?? '',
          row.factoryCountry.normalized,
          row.destination.normalized,
          row.status.normalized,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    categoryFilter,
    dqRiskByPoRow,
    poLines,
    riskFilter,
    searchQuery,
    statusFilter,
    vendorFilter,
    wipRiskByPoNumber,
  ]);

  const sortedPoRows = useMemo(() => {
    return [...filteredPoRows].sort((a, b) => {
      let cmp = 0;
      switch (poSortKey) {
        case 'rowIndex':
          cmp = a.rowIndex - b.rowIndex;
          break;
        case 'poNumber':
          cmp = (a.poNumber.raw ?? '').localeCompare(b.poNumber.raw ?? '');
          break;
        case 'style':
          cmp = (a.style.raw ?? '').localeCompare(b.style.raw ?? '');
          break;
        case 'vendor':
          cmp = (a.vendor.raw ?? '').localeCompare(b.vendor.raw ?? '');
          break;
        case 'orderQty':
          cmp = (a.orderQty.numericValue ?? -1) - (b.orderQty.numericValue ?? -1);
          break;
        case 'plannedExFactory':
          cmp = (a.plannedExFactory.isoDate ?? a.plannedExFactory.formattedRaw ?? '').localeCompare(
            b.plannedExFactory.isoDate ?? b.plannedExFactory.formattedRaw ?? '',
          );
          break;
        case 'dutyRate':
          cmp = (a.dutyRate.numericValue ?? -1) - (b.dutyRate.numericValue ?? -1);
          break;
        case 'status':
          cmp = (a.status.raw ?? '').localeCompare(b.status.raw ?? '');
          break;
        case 'risk':
          cmp = SEVERITY_RANK[getPoRowRisk(a)] - SEVERITY_RANK[getPoRowRisk(b)];
          break;
      }
      if (cmp === 0) cmp = a.rowIndex - b.rowIndex;
      return poSortDir === 'asc' ? cmp : -cmp;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredPoRows, poSortDir, poSortKey, dqRiskByPoRow, wipRiskByPoNumber]);

  const selectedRow: PoLineRecord | null = useMemo(() => {
    if (sortedPoRows.length === 0) return null;
    if (selectedRowIndex !== null) {
      const found = sortedPoRows.find((r) => r.rowIndex === selectedRowIndex);
      if (found) return found;
    }
    return sortedPoRows[0];
  }, [sortedPoRows, selectedRowIndex]);

  const filteredAndSortedVendors = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const list = vendorMaster.filter((v) => {
      if (
        vendorFilter !== 'All' &&
        (v.vendor.raw ?? '').trim().toLowerCase() !== vendorFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return [
        v.vendor.raw ?? '',
        v.country.raw ?? '',
        v.categories.raw ?? '',
        v.strategicTier.raw ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (vendorSortKey) {
        case 'rowIndex':
          cmp = a.rowIndex - b.rowIndex;
          break;
        case 'vendor':
          cmp = (a.vendor.raw ?? '').localeCompare(b.vendor.raw ?? '');
          break;
        case 'country':
          cmp = (a.country.raw ?? '').localeCompare(b.country.raw ?? '');
          break;
        case 'monthlyCapacity':
          cmp =
            (a.monthlyCapacityUnits.numericValue ?? -1) -
            (b.monthlyCapacityUnits.numericValue ?? -1);
          break;
        case 'bookedLoad':
          cmp =
            (a.bookedLoadNextSeason.numericValue ?? -1) -
            (b.bookedLoadNextSeason.numericValue ?? -1);
          break;
        case 'onTimeRate':
          cmp =
            (a.onTimeRateLast12Months.numericValue ?? -1) -
            (b.onTimeRateLast12Months.numericValue ?? -1);
          break;
        case 'qualityScore':
          cmp =
            (a.qualityScore.numericValue ?? -1) -
            (b.qualityScore.numericValue ?? -1);
          break;
        case 'strategicTier':
          cmp = (a.strategicTier.raw ?? '').localeCompare(b.strategicTier.raw ?? '');
          break;
        case 'capacityLastUpdated':
          cmp = (a.capacityLastUpdated.isoDate ?? '').localeCompare(
            b.capacityLastUpdated.isoDate ?? '',
          );
          break;
      }
      return vendorSortDir === 'asc' ? cmp : -cmp;
    });
  }, [sheetSearch, vendorFilter, vendorMaster, vendorSortDir, vendorSortKey]);

  const filteredAndSortedEmails = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    const list = vendorEmails.filter((em) => {
      if (
        vendorFilter !== 'All' &&
        (em.vendor.raw ?? '').trim().toLowerCase() !== vendorFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (riskFilter !== 'All') {
        const risk = wipAnalyses[em.rowIndex]?.reconciliation?.overallRisk ?? 'Nominal';
        if (risk !== riskFilter) return false;
      }
      if (!q) return true;
      return [em.vendor.raw ?? '', em.subject.raw ?? '', em.email.raw ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    return [...list].sort((a, b) => {
      let cmp = 0;
      switch (emailSortKey) {
        case 'rowIndex':
          cmp = a.rowIndex - b.rowIndex;
          break;
        case 'date':
          cmp = (a.date.isoDate ?? a.date.formattedRaw ?? '').localeCompare(
            b.date.isoDate ?? b.date.formattedRaw ?? '',
          );
          break;
        case 'vendor':
          cmp = (a.vendor.raw ?? '').localeCompare(b.vendor.raw ?? '');
          break;
        case 'subject':
          cmp = (a.subject.raw ?? '').localeCompare(b.subject.raw ?? '');
          break;
        case 'risk': {
          const ra = wipAnalyses[a.rowIndex]?.reconciliation?.overallRisk ?? 'Nominal';
          const rb = wipAnalyses[b.rowIndex]?.reconciliation?.overallRisk ?? 'Nominal';
          cmp = SEVERITY_RANK[ra] - SEVERITY_RANK[rb];
          break;
        }
      }
      return emailSortDir === 'asc' ? cmp : -cmp;
    });
  }, [emailSortDir, emailSortKey, riskFilter, sheetSearch, vendorEmails, vendorFilter, wipAnalyses]);

  const togglePoSort = (key: PoSortKey) => {
    if (poSortKey === key) setPoSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setPoSortKey(key);
      setPoSortDir(key === 'risk' || key === 'orderQty' || key === 'dutyRate' ? 'desc' : 'asc');
    }
  };

  const toggleVendorSort = (key: VendorSortKey) => {
    if (vendorSortKey === key) setVendorSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setVendorSortKey(key);
      setVendorSortDir(key === 'vendor' || key === 'country' ? 'asc' : 'desc');
    }
  };

  const toggleEmailSort = (key: EmailSortKey) => {
    if (emailSortKey === key) setEmailSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setEmailSortKey(key);
      setEmailSortDir(key === 'date' || key === 'risk' ? 'desc' : 'asc');
    }
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    vendorFilter !== 'All' ||
    categoryFilter !== 'All' ||
    statusFilter !== 'All' ||
    riskFilter !== 'All';

  const handleResetFilters = () => {
    setSearchQuery('');
    setSheetSearch('');
    setVendorFilter('All');
    setCategoryFilter('All');
    setStatusFilter('All');
    setRiskFilter('All');
  };

  const selectedRowDqInfo = selectedRow
    ? dqRiskByPoRow.get(selectedRow.rowIndex)
    : undefined;
  const selectedRowWipInfo =
    selectedRow && selectedRow.poNumber.normalized
      ? wipRiskByPoNumber.get(selectedRow.poNumber.normalized.trim().toUpperCase())
      : undefined;

  return (
    <div className="space-y-6">
      <WorkbookUploadPanel
        workbookData={workbookData}
        parseError={parseError}
        isParsing={isParsing}
        onUploadFile={onUploadFile}
        onClearWorkbook={onClearWorkbook}
      />

      {/* Empty state guidance when no workbook is loaded */}
      {!workbookData && (
        <section
          aria-label="Snapshot empty state"
          className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center"
        >
          <FileSearch className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            Snapshot awaiting workbook upload
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 max-w-lg mx-auto">
            Upload <span className="font-medium text-slate-700">Summit Outdoor Group Data Pack.xlsx</span> above to populate KPI metrics, high-priority vendor and data quality alerts, activity history, and searchable worksheets. All data stays strictly in browser memory with no database or paid cloud services.
          </p>
          <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl mx-auto text-left">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-800">1. Sample Data Ingestion</div>
              <p className="mt-1 text-[11px] text-slate-500">
                Reads PO Lines, Vendor Master, and Vendor Emails without altering original cells.
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-800">2. Mail Sync</div>
              <p className="mt-1 text-[11px] text-slate-500">
                Extracts claims from individual emails via free-tier Gemini and reconciles them against PO Lines.
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs font-semibold text-slate-800">3. Deterministic PO Fix</div>
              <p className="mt-1 text-[11px] text-slate-500">
                Flags missing fields, invalid dates, country aliases, duty rate anomalies, and duplicates locally.
              </p>
            </div>
          </div>
        </section>
      )}

      {workbookData && (
        <>
          {/* Sample-data disclosure banner + As-of date setting */}
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-700">
              <span className="font-semibold text-teal-900">
                Sample / Demonstration Dataset
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono text-slate-900">{workbookData.fileName}</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="text-slate-500">
                Loaded {formatReadableTimestamp(workbookData.loadedAtIso)} ·{' '}
                {asOfDateMode === 'current' ? 'Current date' : 'Custom date'} (
                {formatReadableDate(dqAsOfDateIso)}) · Original values preserved
              </span>
            </div>
            <AsOfDateControl
              inputId="ct-as-of-date"
              mode={asOfDateMode}
              customDateIso={customAsOfDateIso}
              onChangeMode={onChangeAsOfDateMode}
              onChangeCustomDate={onChangeCustomAsOfDate}
            />
          </div>

          {/* 7 Required Executive KPI Cards */}
          <section aria-label="Snapshot key metrics">
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-medium text-slate-500">Total PO Lines</span>
                  <InfoTooltip
                    label="About Total PO Lines"
                    text="Count of parsed rows in the PO Lines worksheet, including rows retained with missing fields."
                    align="left"
                  />
                </div>
                <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {workbookData.metrics.poRowCount.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {workbookData.metrics.uniquePoCount.toLocaleString('en-US')} unique POs
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">Open POs</div>
                <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {workbookData.metrics.openPoUniqueCount.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {workbookData.metrics.openPoRowCount.toLocaleString('en-US')} open rows
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">Shipped POs</div>
                <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {workbookData.metrics.shippedPoUniqueCount.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {workbookData.metrics.shippedPoRowCount.toLocaleString('en-US')} shipped rows
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">Vendors</div>
                <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {workbookData.metrics.vendorCount.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  In Vendor Master
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">Vendor Emails</div>
                <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {workbookData.metrics.vendorEmailCount.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {analyzedEmailCount} analysed
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5 hover:border-teal-700/40 hover:bg-slate-50/60 transition-colors">
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onNavigateSection('po-quality')}
                    className="text-left text-xs font-medium text-slate-500 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                  >
                    PO Data Exceptions
                  </button>
                  <InfoTooltip
                    label="About PO Data Exceptions"
                    text="Generated by 12 deterministic TypeScript rules (missing fields, dates, ex-factory before PO date, compressed lead time, early delay risk, country aliases, duty rate > 1.0, duplicate POs/rows, stale capacity). Repeated Style values are never flagged as duplicates."
                    align="right"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection('po-quality')}
                  className="block w-full text-left focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                >
                  <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                    {(dqReport?.totalCount ?? 0).toLocaleString('en-US')}
                  </div>
                  <div className="mt-1 text-[11px] tabular-nums flex items-center gap-1.5">
                    <span className="text-red-700 font-medium">
                      {dqReport?.criticalCount ?? 0} Crit
                    </span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-amber-800">
                      {dqReport?.warningCount ?? 0} Warn
                    </span>
                  </div>
                </button>
              </div>

              <div className="col-span-2 md:col-span-2 xl:col-span-1 rounded-lg border border-slate-200 bg-white p-3.5 hover:border-teal-700/40 hover:bg-slate-50/60 transition-colors">
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    onClick={() => onNavigateSection('vendor-wip')}
                    className="text-left text-xs font-medium text-slate-500 hover:text-teal-900 focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                  >
                    High-Risk Updates
                  </button>
                  <InfoTooltip
                    label="About High-Risk Vendor Updates"
                    text="Vendor emails analysed through Mail Sync whose deterministic reconciliation flagged Critical or Warning risk (delays, contradictions, vendor mismatches, or unreferenced POs)."
                    align="right"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection('vendor-wip')}
                  className="block w-full text-left focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                >
                  <div className="mt-2 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                    {highRiskVendorUpdates.length.toLocaleString('en-US')}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {analyzedEmailCount === 0
                      ? 'Analyse emails to score'
                      : `${pendingDqReviewCount} DQ pending review`}
                  </div>
                </button>
              </div>
            </div>
          </section>

          {/* High-Priority Alerts & Recent Activity Split */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* High-Priority Alerts Panel */}
            <section
              aria-label="High-priority alerts"
              className="xl:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden"
            >
              <div className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50/70 transition-colors">
                <button
                  type="button"
                  onClick={() => setIsAlertsExpanded((v) => !v)}
                  aria-expanded={isAlertsExpanded}
                  aria-controls="snapshot-high-priority-alerts-body"
                  className="flex flex-1 min-w-0 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                >
                  <AlertOctagon className="h-4 w-4 text-red-700 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 truncate">
                    High-Priority Alerts ({highPriorityAlerts.length})
                  </h2>
                </button>
                <div className="flex items-center gap-3 text-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigateSection('vendor-wip')}
                    className="font-medium text-teal-900 hover:text-teal-700 whitespace-nowrap shrink-0"
                  >
                    Vendor Queue
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateSection('po-quality')}
                    className="font-medium text-teal-900 hover:text-teal-700 whitespace-nowrap shrink-0"
                  >
                    All Exceptions
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAlertsExpanded((v) => !v)}
                    aria-expanded={isAlertsExpanded}
                    aria-controls="snapshot-high-priority-alerts-body"
                    aria-label={isAlertsExpanded ? 'Collapse High-Priority Alerts' : 'Expand High-Priority Alerts'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-800 shrink-0"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform duration-200 ${
                        isAlertsExpanded ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              <div
                id="snapshot-high-priority-alerts-body"
                className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                  isAlertsExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="border-t border-slate-200">
                    {highPriorityAlerts.length === 0 ? (
                      <div className="px-6 py-10 text-center">
                        <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-600" aria-hidden="true" />
                        <p className="mt-2 text-xs font-medium text-slate-900">
                          {hasActiveFilters
                            ? 'No high-priority alerts match the active filters'
                            : 'No unresolved critical alerts right now'}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Analyse emails in Mail Sync to surface vendor delay risks here.
                        </p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-200 max-h-[380px] overflow-y-auto">
                        {highPriorityAlerts.map((alert) => (
                          <li
                            key={alert.id}
                            className="px-4 py-3 hover:bg-slate-50 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <SeverityIndicator severity={alert.severity} />
                                <span className="text-[11px] font-medium text-slate-500">
                                  {alert.source === 'WIP'
                                    ? 'Mail Sync'
                                    : 'PO Fix'}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="text-[11px] text-slate-500 truncate">
                                  {alert.vendor}
                                </span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {alert.title}
                              </div>
                              <p className="text-[11px] text-slate-600 line-clamp-2">
                                {alert.detail}
                              </p>
                              <div className="text-[11px] font-mono text-slate-400">
                                {alert.meta}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={alert.onOpen}
                              className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-teal-900 hover:bg-teal-50 hover:border-teal-200 whitespace-nowrap shrink-0 self-start sm:self-center"
                            >
                              <span>{alert.actionLabel}</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* Recent Activity Panel */}
            <section
              aria-label="Recent activity"
              className="xl:col-span-5 rounded-lg border border-slate-200 bg-white overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50/70 transition-colors">
                <button
                  type="button"
                  onClick={() => setIsActivityExpanded((v) => !v)}
                  aria-expanded={isActivityExpanded}
                  aria-controls="snapshot-recent-activity-body"
                  className="flex flex-1 min-w-0 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
                >
                  <Activity className="h-4 w-4 text-teal-800 shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-900 truncate">
                    Recent Activity ({filteredActivity.length})
                  </h2>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label="Filter activity by type"
                    value={activityTypeFilter}
                    onChange={(e) =>
                      setActivityTypeFilter(e.target.value as 'All' | ActivityEventType)
                    }
                    className="h-7 rounded border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                  >
                    <option value="All">All Events</option>
                    <option value="Email analysed">Email analysed</option>
                    <option value="PO matched">PO matched</option>
                    <option value="Discrepancy detected">Discrepancy detected</option>
                    <option value="Exception created">Exception created</option>
                    <option value="Human review completed">Human review completed</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setIsActivityExpanded((v) => !v)}
                    aria-expanded={isActivityExpanded}
                    aria-controls="snapshot-recent-activity-body"
                    aria-label={isActivityExpanded ? 'Collapse Recent Activity' : 'Expand Recent Activity'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-800 shrink-0"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform duration-200 ${
                        isActivityExpanded ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              <div
                id="snapshot-recent-activity-body"
                className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                  isActivityExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="border-t border-slate-200">
                    {filteredActivity.length === 0 ? (
                      <div className="px-6 py-10 text-center">
                        <Clock className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                        <p className="mt-2 text-xs font-medium text-slate-800">
                          No activity recorded yet
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Events appear here as emails are analysed, POs matched, discrepancies detected, exceptions created, and human reviews completed.
                        </p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-200 max-h-[380px] overflow-y-auto">
                        {filteredActivity.map((event) => (
                          <li
                            key={event.id}
                            className="px-4 py-3 hover:bg-slate-50 transition-colors"
                          >
                            <div className="flex items-start gap-2.5">
                              <div className="mt-0.5">{renderActivityIcon(event.type)}</div>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-slate-800">
                                    {event.type}
                                  </span>
                                  <span className="text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                                    {formatReadableTimestamp(event.timestampIso)}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-900">{event.summary}</div>
                                <div className="text-[11px] text-slate-500">{event.detail}</div>
                                {(event.targetEmailRowIndex !== undefined ||
                                  event.targetExceptionKey !== undefined) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (event.targetEmailRowIndex !== undefined) {
                                        onOpenWipAlert(event.targetEmailRowIndex);
                                      } else if (event.targetExceptionKey !== undefined) {
                                        onOpenQualityAlert(event.targetExceptionKey);
                                      }
                                    }}
                                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-teal-900 hover:text-teal-700"
                                  >
                                    <span>Open item</span>
                                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Global Snapshot Filter Bar (Vendor, Status, Risk Level, Category, Search) */}
          <section
            aria-label="Snapshot filters"
            className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search PO #, style, brand, vendor, country, destination..."
                  aria-label="Search PO lines"
                  className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus-visible:outline-2 focus-visible:outline-teal-800"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by vendor"
                  value={vendorFilter}
                  onChange={(e) => setVendorFilter(e.target.value)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  {availableVendors.map((v) => (
                    <option key={v} value={v}>
                      {v === 'All' ? 'All Vendors' : v}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by PO status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  <option value="All">All PO Statuses</option>
                  <option value="Open">Open</option>
                  <option value="Shipped">Shipped</option>
                  <option value="Missing Fields">Missing Fields</option>
                </select>

                <select
                  aria-label="Filter by risk level"
                  value={riskFilter}
                  onChange={(e) => setRiskFilter(e.target.value as RiskFilter)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  <option value="All">All Risk Levels</option>
                  <option value="Critical">Critical Risk</option>
                  <option value="Warning">Warning Risk</option>
                  <option value="Nominal">Nominal</option>
                </select>

                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  {availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'All' ? 'All Categories' : c}
                    </option>
                  ))}
                </select>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="h-9 inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                Vendor, category, search, and risk filters apply across Alerts, Early Delay Watchlist, and the PO Lines table.
              </span>
              <span className="inline-flex items-center gap-1">
                <span>Risk rules</span>
                <InfoTooltip
                  label="How risk level is calculated"
                  text="Critical: suspicious date, critical DQ exception, or Critical vendor email contradiction. Warning: missing required field, duty rate > 1.0 or alias warning, or Warning vendor update. Nominal: no open flags."
                  align="right"
                />
              </span>
            </div>
          </section>

          {/* Early Delay Watchlist (Leading Indicators before Planned Ex-Factory Passes) */}
          <section
            aria-label="Early delay watchlist"
            className="rounded-lg border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3 border-b border-slate-200">
              <button
                type="button"
                onClick={() => setIsWatchlistExpanded((v) => !v)}
                aria-expanded={isWatchlistExpanded}
                aria-controls="snapshot-early-delay-watchlist-body"
                className="flex flex-1 min-w-0 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-teal-800 rounded"
              >
                <div className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                  <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Early Delay Watchlist ({earlyDelayItems.length})
                    </h2>
                    <span className="text-[11px] font-mono tabular-nums text-red-700 font-medium">
                      {watchlistSummary.critical} Crit
                    </span>
                    <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                    <span className="text-[11px] font-mono tabular-nums text-amber-800 font-medium">
                      {watchlistSummary.warning} Warn
                    </span>
                    {watchlistSummary.silentVendorCount > 0 && (
                      <>
                        <span className="text-slate-300 text-xs" aria-hidden="true">·</span>
                        <span className="text-[11px] text-slate-500">
                          {watchlistSummary.silentVendorCount} silent vendor{watchlistSummary.silentVendorCount === 1 ? '' : 's'}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Ranks open POs before ex-factory passes using lead-time compression, booked load, on-time rate, sibling slippage, silent vendors &amp; Mail Sync.
                  </p>
                </div>
              </button>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  className="inline-flex items-center rounded-md bg-slate-100 p-0.5 text-[11px]"
                  role="group"
                  aria-label="Early delay horizon"
                >
                  {(
                    [
                      {id: '14d', label: 'Next 14d'},
                      {id: '30d', label: 'Next 30d'},
                      {id: 'all', label: 'All Open'},
                    ] as Array<{id: EarlyDelayHorizon; label: string}>
                  ).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setEarlyHorizon(h.id);
                        setShowAllWatchlist(false);
                      }}
                      className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                        earlyHorizon === h.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>

                {isBatchAnalyzing ? (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-2.5 h-7 text-[11px] font-medium text-teal-900 whitespace-nowrap">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      <span>
                        Mail Sync {batchProgress?.completed ?? 0}/{batchProgress?.total ?? 0}
                      </span>
                    </span>
                    {onCancelBatchAnalyze && (
                      <button
                        type="button"
                        onClick={onCancelBatchAnalyze}
                        className="h-7 rounded-md border border-red-200 bg-white px-2 text-[11px] font-medium text-red-700 hover:bg-red-50"
                      >
                        Stop
                      </button>
                    )}
                  </div>
                ) : (
                  pendingEmailCount > 0 &&
                  onBatchAnalyzeEmails && (
                    <button
                      type="button"
                      onClick={onBatchAnalyzeEmails}
                      className="inline-flex h-7 items-center gap-1.5 rounded-md bg-teal-900 px-2.5 text-[11px] font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Analyse {pendingEmailCount} Pending Emails</span>
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() => setIsWatchlistExpanded((v) => !v)}
                  aria-expanded={isWatchlistExpanded}
                  aria-controls="snapshot-early-delay-watchlist-body"
                  aria-label={isWatchlistExpanded ? 'Collapse Early Delay Watchlist' : 'Expand Early Delay Watchlist'}
                  className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-800 shrink-0"
                >
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-200 ${
                      isWatchlistExpanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            <div
              id="snapshot-early-delay-watchlist-body"
              className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                isWatchlistExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
              }`}
            >
              <div className="overflow-hidden">
                {earlyDelayItems.length === 0 ? (
                  <div className="px-6 py-8 text-center">
                    <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-600" aria-hidden="true" />
                    <p className="mt-2 text-xs font-medium text-slate-900">
                      No open POs with leading delay risk in this horizon
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Switch to "All Open" or clear active Snapshot filters to view other horizons.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                          <tr>
                            <th className="py-2 px-3 whitespace-nowrap">PO / Style</th>
                            <th className="py-2 px-3 whitespace-nowrap">Vendor</th>
                            <th className="py-2 px-3 whitespace-nowrap">Planned Ex-Factory</th>
                            <th className="py-2 px-3 whitespace-nowrap">Tracker Slip</th>
                            <th className="py-2 px-3 whitespace-nowrap">Leading Risk Signals</th>
                            <th className="py-2 px-3 whitespace-nowrap">Risk / Score</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Inspect</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {(showAllWatchlist
                            ? earlyDelayItems
                            : earlyDelayItems.slice(0, 6)
                          ).map((item) => {
                            const r = item.poLine;
                            return (
                              <tr key={r.rowIndex} className="hover:bg-slate-50 transition-colors">
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <div className="font-mono font-medium text-slate-900">
                                    {r.poNumber.raw ?? `Row ${r.rowIndex}`}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {r.style.raw ?? '—'} · {(r.orderQty.numericValue ?? 0).toLocaleString('en-US')} u
                                  </div>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <div className="font-medium text-slate-900">
                                    {r.vendor.raw ?? '—'}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    {r.factoryCountry.raw ?? '—'} → {r.destination.raw ?? '—'}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono whitespace-nowrap tabular-nums">
                                  <div className="text-slate-900">{item.plannedIso}</div>
                                  <div
                                    className={`text-[11px] ${
                                      item.daysUntilPlanned < 0
                                        ? 'text-red-700 font-medium'
                                        : item.daysUntilPlanned <= 7
                                          ? 'text-amber-800 font-medium'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {item.daysUntilPlanned < 0
                                      ? `${Math.abs(item.daysUntilPlanned)}d overdue`
                                      : item.daysUntilPlanned === 0
                                        ? 'Due today'
                                        : `In ${item.daysUntilPlanned}d`}
                                  </div>
                                </td>
                                <td className="py-2 px-3 font-mono whitespace-nowrap tabular-nums">
                                  {item.trackerSlipDays !== null && item.trackerSlipDays > 0 ? (
                                    <span className="text-amber-800 font-medium">
                                      +{item.trackerSlipDays}d
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">0d (silent)</span>
                                  )}
                                </td>
                                <td className="py-2 px-3">
                                  <div className="flex flex-wrap gap-1">
                                    {item.signals
                                      .filter((s) => s.code !== 'IMMINENT_DUE')
                                      .map((sig) => (
                                        <span
                                          key={sig.code}
                                          title={sig.detail}
                                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                                            sig.severity === 'Critical'
                                              ? 'border-red-200 bg-red-50 text-red-800'
                                              : sig.severity === 'Warning'
                                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                                : 'border-slate-200 bg-slate-50 text-slate-600'
                                          }`}
                                        >
                                          {sig.label}
                                        </span>
                                      ))}
                                  </div>
                                </td>
                                <td className="py-2 px-3 whitespace-nowrap">
                                  <div className="flex items-center gap-2">
                                    <SeverityIndicator severity={item.riskLevel} />
                                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      {item.riskScore}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveSheetTab('po-lines');
                                        setSelectedRowIndex(r.rowIndex);
                                        document
                                          .getElementById('snapshot-worksheet-explorer')
                                          ?.scrollIntoView({behavior: 'smooth', block: 'start'});
                                      }}
                                      className="text-xs font-medium text-teal-900 hover:text-teal-700"
                                    >
                                      Inspect PO
                                    </button>
                                    {item.linkedEmailRowIndex !== null && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenWipAlert(item.linkedEmailRowIndex!)}
                                        className="text-xs font-medium text-slate-600 hover:text-teal-900"
                                      >
                                        Mail Sync
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {earlyDelayItems.length > 6 && (
                      <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-2 flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          Showing {showAllWatchlist ? earlyDelayItems.length : 6} of {earlyDelayItems.length} open POs with leading signals
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowAllWatchlist((v) => !v)}
                          className="font-medium text-teal-900 hover:text-teal-700"
                        >
                          {showAllWatchlist ? 'Show top 6' : `Show all (${earlyDelayItems.length})`}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Worksheet Explorer Switcher */}
          <div id="snapshot-worksheet-explorer" className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div
              className="inline-flex items-center gap-1 rounded-md bg-slate-200/70 p-1 overflow-x-auto max-w-full"
              role="tablist"
              aria-label="Inspect parsed worksheets"
            >
              {(
                [
                  {
                    id: 'po-lines',
                    label: `PO Lines (${workbookData.poLines.length})`,
                  },
                  {
                    id: 'vendor-master',
                    label: `Vendor Master (${workbookData.vendorMaster.length})`,
                  },
                  {
                    id: 'vendor-emails',
                    label: `Vendor Emails (${workbookData.vendorEmails.length})`,
                  },
                ] as Array<{id: SheetTab; label: string}>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSheetTab === tab.id}
                  onClick={() => {
                    setActiveSheetTab(tab.id);
                    setSheetSearch('');
                  }}
                  className={`rounded px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeSheetTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeSheetTab !== 'po-lines' && (
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  placeholder="Search this worksheet..."
                  aria-label="Search current worksheet"
                  className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-teal-800"
                />
              </div>
            )}
          </div>

          {activeSheetTab === 'po-lines' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <section
                aria-label="Parsed PO Lines table"
                className="xl:col-span-8 rounded-lg border border-slate-200 bg-white overflow-hidden"
              >
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      PO Lines ({sortedPoRows.length.toLocaleString('en-US')})
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Click any column header to sort · Original values preserved in detail inspector
                    </p>
                  </div>
                  <span className="text-xs text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
                    Select a row to inspect
                  </span>
                </div>

                {sortedPoRows.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <p className="text-sm font-medium text-slate-900">
                      No PO lines match the current filter criteria
                    </p>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Reset Filters</span>
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                        <tr>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('rowIndex')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Row</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('poNumber')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>PO Number</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('style')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Brand / Style</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('vendor')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Vendor & Origin</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('orderQty')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Qty</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('plannedExFactory')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Planned Ex-Factory</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              <button type="button" onClick={() => togglePoSort('dutyRate')} className="inline-flex items-center gap-1 hover:text-slate-900">
                                <span>Duty</span>
                                <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                              </button>
                              <InfoTooltip
                                label="Duty Rate validation rule"
                                text="Workbook defines Duty Rate as a share of FOB. Values above 1.0 are flagged for review without automatic division by 100."
                              />
                            </span>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('status')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Status</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            <button type="button" onClick={() => togglePoSort('risk')} className="inline-flex items-center gap-1 hover:text-slate-900">
                              <span>Risk</span>
                              <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                            </button>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sortedPoRows.map((row) => {
                          const isSelected = selectedRow?.rowIndex === row.rowIndex;
                          const rowRisk = getPoRowRisk(row);
                          const isHighDuty =
                            row.dutyRate.numericValue !== null &&
                            row.dutyRate.numericValue > 1;
                          return (
                            <tr
                              key={row.rowIndex}
                              onClick={() => setSelectedRowIndex(row.rowIndex)}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                              }`}
                            >
                              <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                                {row.rowIndex}
                              </td>
                              <td className="py-2.5 px-3 font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                                {row.poNumber.raw ?? (
                                  <span className="text-red-700 font-sans">Missing</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 min-w-[160px]">
                                <div className="font-medium text-slate-900 truncate max-w-[180px]">
                                  {row.style.raw ?? '—'}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                                  {row.brand.raw ?? '—'} · {row.category.raw ?? '—'}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 min-w-[170px]">
                                <div className="text-slate-900 truncate max-w-[190px]">
                                  {row.vendor.raw ?? '—'}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {row.factoryCountry.raw ?? '—'}
                                  {row.factoryCountry.raw &&
                                    row.factoryCountry.normalized !==
                                      row.factoryCountry.raw && (
                                      <span className="text-amber-700">
                                        {' '}→ {row.factoryCountry.normalized}
                                      </span>
                                    )}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                                {row.orderQty.numericValue !== null
                                  ? row.orderQty.numericValue.toLocaleString('en-US')
                                  : row.orderQty.formattedRaw || '—'}
                              </td>
                              <td
                                title={
                                  row.plannedExFactory.formattedRaw
                                    ? `Raw: ${row.plannedExFactory.formattedRaw}`
                                    : undefined
                                }
                                className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap"
                              >
                                <span
                                  className={
                                    row.plannedExFactory.isSuspicious
                                      ? 'text-red-700 font-medium'
                                      : 'text-slate-700'
                                  }
                                >
                                  {formatReadableDate(
                                    row.plannedExFactory.isoDate,
                                    row.plannedExFactory.formattedRaw,
                                  )}
                                </span>
                              </td>
                              <td
                                className={`py-2.5 px-3 font-mono tabular-nums whitespace-nowrap ${
                                  isHighDuty ? 'text-red-700 font-medium' : 'text-slate-700'
                                }`}
                              >
                                {row.dutyRate.formattedRaw || '—'}
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                                {row.status.raw ?? '—'}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <SeverityIndicator severity={rowRisk} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <aside
                aria-label="Selected PO Line detail inspector"
                className="xl:col-span-4 rounded-lg border border-slate-200 bg-white"
              >
                {selectedRow ? (
                  <div>
                    <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
                      <div>
                        <div className="text-xs text-slate-500">
                          Excel Row {selectedRow.rowIndex} · {selectedRow.brand.raw ?? '—'}
                        </div>
                        <h2 className="mt-0.5 text-base font-semibold font-mono text-slate-900 tabular-nums">
                          {selectedRow.poNumber.raw ?? 'Missing PO Number'}
                        </h2>
                      </div>
                      <SeverityIndicator severity={getPoRowRisk(selectedRow)} />
                    </div>

                    <div className="p-4 space-y-4 text-xs">
                      {selectedRow.missingFields.length > 0 && (
                        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
                          <div className="font-semibold flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Missing Fields ({selectedRow.missingFields.length})</span>
                          </div>
                          <div className="mt-1 text-[11px]">
                            {selectedRow.missingFields.join(', ')}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="text-slate-500">Style / Category</div>
                          <div className="mt-0.5 font-medium text-slate-900">
                            {selectedRow.style.raw ?? '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {selectedRow.category.raw ?? '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Destination / Mode</div>
                          <div className="mt-0.5 font-medium text-slate-900">
                            {selectedRow.destination.raw ?? '—'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {selectedRow.shipMode.raw ?? '—'}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="font-medium text-slate-700">
                          Preserved Original vs. Formatted Values
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="text-slate-500">Factory Country</div>
                          <div className="font-mono text-slate-900">
                            Raw: {selectedRow.factoryCountry.raw ?? '—'}
                            {selectedRow.factoryCountry.normalized !==
                              (selectedRow.factoryCountry.raw ?? '') &&
                              ` · Std: ${selectedRow.factoryCountry.normalized}`}
                          </div>

                          <div className="text-slate-500">Duty Rate (unmodified)</div>
                          <div className="font-mono text-slate-900 tabular-nums">
                            {selectedRow.dutyRate.formattedRaw || '—'}
                            {selectedRow.dutyRate.raw !== null &&
                              ` (raw: ${String(selectedRow.dutyRate.raw)})`}
                          </div>

                          <div className="text-slate-500">FOB (USD/unit)</div>
                          <div className="font-mono text-slate-900 tabular-nums">
                            {formatUsd(
                              selectedRow.fobUsdUnit.numericValue,
                              selectedRow.fobUsdUnit.formattedRaw,
                              2,
                            )}
                          </div>

                          <div className="text-slate-500">Order FOB Exposure</div>
                          <div className="font-mono text-slate-900 tabular-nums">
                            {selectedRow.orderQty.numericValue !== null &&
                            selectedRow.fobUsdUnit.numericValue !== null
                              ? formatUsd(
                                  selectedRow.orderQty.numericValue *
                                    selectedRow.fobUsdUnit.numericValue,
                                  undefined,
                                  0,
                                )
                              : '—'}
                          </div>

                          <div className="text-slate-500">Quoted Lead Time</div>
                          <div className="font-mono text-slate-900 tabular-nums">
                            {selectedRow.quotedLeadTimeDays.formattedRaw
                              ? `${selectedRow.quotedLeadTimeDays.formattedRaw} days`
                              : '—'}
                          </div>

                          <div className="text-slate-500">Air Freight Cost</div>
                          <div className="font-mono text-slate-900 tabular-nums">
                            {formatUsd(
                              selectedRow.airFreightCostUsd.numericValue,
                              selectedRow.airFreightCostUsd.formattedRaw,
                              0,
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="font-medium text-slate-700">Schedule Dates</div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums">
                          <div className="text-slate-500 font-sans">PO Date</div>
                          <div className="text-slate-900">
                            {formatReadableDate(
                              selectedRow.poDate.isoDate,
                              selectedRow.poDate.formattedRaw,
                            )}
                          </div>

                          <div className="text-slate-500 font-sans">Planned Ex-Factory</div>
                          <div
                            className={
                              selectedRow.plannedExFactory.isSuspicious
                                ? 'text-red-700 font-medium'
                                : 'text-slate-900'
                            }
                          >
                            {formatReadableDate(
                              selectedRow.plannedExFactory.isoDate,
                              selectedRow.plannedExFactory.formattedRaw,
                            )}
                            {selectedRow.plannedExFactory.suspicionReason && (
                              <div className="font-sans text-[10px] text-red-700">
                                {selectedRow.plannedExFactory.suspicionReason}
                              </div>
                            )}
                          </div>

                          <div className="text-slate-500 font-sans">Latest Vendor Ex-Factory</div>
                          <div className="text-slate-900">
                            {formatReadableDate(
                              selectedRow.latestVendorExFactory.isoDate,
                              selectedRow.latestVendorExFactory.formattedRaw,
                            )}
                          </div>

                          <div className="text-slate-500 font-sans">Actual Ex-Factory</div>
                          <div className="text-slate-900">
                            {formatReadableDate(
                              selectedRow.actualExFactory.isoDate,
                              selectedRow.actualExFactory.formattedRaw,
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-200 flex flex-col gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedRowWipInfo) {
                              onOpenWipAlert(selectedRowWipInfo.emailRowIndex);
                            } else {
                              onNavigateSection('vendor-wip');
                            }
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100"
                        >
                          <span>
                            {selectedRowWipInfo
                              ? 'Open Matched Email Analysis'
                              : 'Inspect in Mail Sync'}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedRowDqInfo?.firstKey) {
                              onOpenQualityAlert(selectedRowDqInfo.firstKey);
                            } else {
                              onNavigateSection('po-quality');
                            }
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100"
                        >
                          <span>
                            {selectedRowDqInfo
                              ? `Open ${selectedRowDqInfo.count} PO Fix Exception${selectedRowDqInfo.count === 1 ? '' : 's'}`
                              : 'Inspect in PO Fix'}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Select a PO line row to inspect preserved and formatted values.
                  </div>
                )}
              </aside>
            </div>
          )}

          {activeSheetTab === 'vendor-master' && (
            <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Vendor Master ({filteredAndSortedVendors.length})
                </h2>
                <span className="text-xs text-slate-500">
                  Click column headers to sort · Original values preserved
                </span>
              </div>
              <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('rowIndex')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Row</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('vendor')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Vendor</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('country')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Country</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Categories</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('monthlyCapacity')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Monthly Capacity (units)</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('bookedLoad')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Booked Load Next Season</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('onTimeRate')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>On-Time Rate, Last 12 Months</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('qualityScore')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Quality Score (1–5)</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('strategicTier')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Strategic Tier</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleVendorSort('capacityLastUpdated')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Capacity Last Updated</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredAndSortedVendors.map((v) => (
                      <tr key={v.rowIndex} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">{v.rowIndex}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">{v.vendor.raw ?? '—'}</td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{v.country.raw ?? '—'}</td>
                        <td className="py-2.5 px-3 text-slate-700">{v.categories.raw ?? '—'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {v.monthlyCapacityUnits.numericValue !== null
                            ? v.monthlyCapacityUnits.numericValue.toLocaleString('en-US')
                            : v.monthlyCapacityUnits.formattedRaw || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {v.bookedLoadNextSeason.formattedRaw || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {v.onTimeRateLast12Months.formattedRaw || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {v.qualityScore.formattedRaw || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                          {v.strategicTier.raw ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          {formatReadableDate(
                            v.capacityLastUpdated.isoDate,
                            v.capacityLastUpdated.formattedRaw,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeSheetTab === 'vendor-emails' && (
            <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">
                  Vendor Emails ({filteredAndSortedEmails.length})
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateSection('vendor-wip')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-900 hover:text-teal-700"
                >
                  <span>Open in Mail Sync</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                    <tr>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleEmailSort('rowIndex')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Row</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleEmailSort('date')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Date</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleEmailSort('vendor')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Vendor</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleEmailSort('subject')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Subject</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">
                        <button type="button" onClick={() => toggleEmailSort('risk')} className="inline-flex items-center gap-1 hover:text-slate-900">
                          <span>Review Status</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredAndSortedEmails.map((em) => {
                      const analysis = wipAnalyses[em.rowIndex];
                      return (
                        <tr key={em.rowIndex} className="hover:bg-slate-50 align-top">
                          <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                            {em.rowIndex}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {formatReadableDate(em.date.isoDate, em.date.formattedRaw)}
                          </td>
                          <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                            {em.vendor.raw ?? '—'}
                          </td>
                          <td className="py-2.5 px-3 text-slate-900 min-w-[220px]">
                            <div className="font-medium">{em.subject.raw ?? '—'}</div>
                            <div className="mt-1 text-[11px] text-slate-500 line-clamp-2">
                              {em.email.raw ?? '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {analysis?.reconciliation ? (
                              <SeverityIndicator severity={analysis.reconciliation.overallRisk} />
                            ) : (
                              <span className="text-[11px] text-slate-400">Not analysed</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenWipAlert(em.rowIndex)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-teal-900 hover:text-teal-700"
                            >
                              <span>Inspect</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
