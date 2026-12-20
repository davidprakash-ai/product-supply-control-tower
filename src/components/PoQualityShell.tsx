import {
  AlertCircle,
  AlertOctagon,
  ArrowLeft,
  ArrowUpDown,
  CheckCircle2,
  Download,
  Info,
  RotateCcw,
  Search,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {createPortal} from 'react-dom';
import type {
  DataQualityException,
  DataQualityExceptionType,
  DataQualityReport,
  ExceptionReviewDecision,
  ExceptionReviewStatus,
  ParsedWorkbookData,
} from '../types/supply';
import {
  ALL_EXCEPTION_TYPES,
  getExceptionStableKey,
  runPoDataQualityChecks,
} from '../utils/poDataQuality';
import {AsOfDateControl, type AsOfDateMode} from './AsOfDateControl';
import {EarlyDeliveriesPanel} from './EarlyDeliveriesPanel';
import {SeverityIndicator} from './SeverityIndicator';

interface PoQualityShellProps {
  workbookData: ParsedWorkbookData | null;
  asOfDateIso: string;
  asOfDateMode: AsOfDateMode;
  customAsOfDateIso: string;
  onChangeAsOfDateMode: (mode: AsOfDateMode) => void;
  onChangeCustomAsOfDate: (isoDate: string) => void;
  reviewDecisions: Record<string, ExceptionReviewDecision>;
  onRecordReviewDecision: (
    exceptionKey: string,
    status: ExceptionReviewStatus,
    note: string,
  ) => void;
  onClearReviewDecision: (exceptionKey: string) => void;
  onReturnToControlTower: () => void;
  reportOverride?: DataQualityReport | null;
  focusedExceptionKey?: string | null;
  onClearFocusedException?: () => void;
}

type SeverityFilter = 'All' | 'Critical' | 'Warning';
type ReviewFilter = 'All' | ExceptionReviewStatus;
type QueueSortKey = 'id' | 'poVendor' | 'type' | 'severity' | 'status';

interface HoveredExceptionTooltip {
  exception: DataQualityException;
  left: number;
  top: number;
  placement: 'above' | 'below';
}

function ReviewStatusLabel({status}: {status: ExceptionReviewStatus}) {
  if (status === 'Accepted') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Accepted</span>
      </span>
    );
  }
  if (status === 'Rejected') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 whitespace-nowrap shrink-0">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Rejected</span>
      </span>
    );
  }
  if (status === 'Investigation Required') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 whitespace-nowrap shrink-0">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Investigation Required</span>
      </span>
    );
  }
  return (
    <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
      Pending
    </span>
  );
}

function exportExceptionsCsv(
  exceptions: DataQualityException[],
  reviewDecisions: Record<string, ExceptionReviewDecision>,
  asOfDateIso: string,
): void {
  const headers = [
    'Exception ID',
    'Source Sheet',
    'Excel Row',
    'PO Number',
    'Vendor',
    'Country',
    'Field Name',
    'Original Value',
    'Proposed Normalised Value',
    'Exception Type',
    'Severity',
    'Explanation',
    'Recommended Action',
    'Review Status',
    'Reviewer Note',
    'Reviewed At',
    'As-Of Reference Date',
  ];

  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    if (
      str.includes(',') ||
      str.includes('"') ||
      str.includes('\n') ||
      str.includes('\r')
    ) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...exceptions.map((ex) => {
      const key = getExceptionStableKey(ex);
      const decision = reviewDecisions[key];
      const status: ExceptionReviewStatus = decision?.status ?? 'Pending';
      return [
        ex.id,
        ex.sourceSheet,
        ex.rowIndex,
        ex.poNumber ?? '',
        ex.vendor ?? '',
        ex.country ?? '',
        ex.fieldName,
        ex.originalValue,
        ex.proposedNormalizedValue ?? '',
        ex.exceptionType,
        ex.severity,
        ex.explanation,
        ex.recommendedAction,
        status,
        decision?.note ?? '',
        decision?.updatedAtIso ?? '',
        asOfDateIso,
      ]
        .map(escapeCell)
        .join(',');
    }),
  ];

  const blob = new Blob([lines.join('\n')], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `po-data-quality-exceptions-${asOfDateIso}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function PoQualityShell({
  workbookData,
  asOfDateIso,
  asOfDateMode,
  customAsOfDateIso,
  onChangeAsOfDateMode,
  onChangeCustomAsOfDate,
  reviewDecisions,
  onRecordReviewDecision,
  onClearReviewDecision,
  onReturnToControlTower,
  reportOverride,
  focusedExceptionKey,
  onClearFocusedException,
}: PoQualityShellProps) {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('All');
  const [vendorFilter, setVendorFilter] = useState<string>('All');
  const [countryFilter, setCountryFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<'All' | DataQualityExceptionType>(
    'All',
  );
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [sortKey, setSortKey] = useState<QueueSortKey>('severity');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [hoveredTooltip, setHoveredTooltip] =
    useState<HoveredExceptionTooltip | null>(null);

  const showExceptionTooltip = (
    exception: DataQualityException,
    anchorEl: HTMLElement,
  ) => {
    const rect = anchorEl.getBoundingClientRect();
    const tooltipWidth = 340;
    const margin = 12;
    const maxLeft = Math.max(margin, window.innerWidth - tooltipWidth - margin);
    const preferredLeft = rect.left + Math.min(rect.width * 0.35, 180);
    const left = Math.min(Math.max(margin, preferredLeft), maxLeft);
    const placement = rect.top > 190 ? 'above' : 'below';
    const top = placement === 'above' ? rect.top - 8 : rect.bottom + 8;
    setHoveredTooltip({exception, left, top, placement});
  };

  const report = useMemo(() => {
    if (reportOverride !== undefined) return reportOverride;
    if (!workbookData) return null;
    return runPoDataQualityChecks(workbookData, asOfDateIso);
  }, [reportOverride, workbookData, asOfDateIso]);

  useEffect(() => {
    if (!focusedExceptionKey || !report) return;
    const found = report.exceptions.find(
      (ex) => getExceptionStableKey(ex) === focusedExceptionKey,
    );
    if (found) {
      setSeverityFilter('All');
      setVendorFilter('All');
      setCountryFilter('All');
      setTypeFilter('All');
      setReviewFilter('All');
      setSearchQuery('');
      setSelectedKey(focusedExceptionKey);
    }
    onClearFocusedException?.();
  }, [focusedExceptionKey, onClearFocusedException, report]);

  const toggleSort = (key: QueueSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'severity' ? 'desc' : 'asc');
    }
  };

  const reviewCounts = useMemo(() => {
    const counts = {
      pending: 0,
      accepted: 0,
      rejected: 0,
      investigation: 0,
    };
    if (!report) return counts;
    for (const ex of report.exceptions) {
      const status =
        reviewDecisions[getExceptionStableKey(ex)]?.status ?? 'Pending';
      if (status === 'Accepted') counts.accepted += 1;
      else if (status === 'Rejected') counts.rejected += 1;
      else if (status === 'Investigation Required') counts.investigation += 1;
      else counts.pending += 1;
    }
    return counts;
  }, [report, reviewDecisions]);

  const filteredExceptions = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.exceptions.filter((ex) => {
      if (severityFilter !== 'All' && ex.severity !== severityFilter) {
        return false;
      }
      if (vendorFilter !== 'All' && (ex.vendor ?? '') !== vendorFilter) {
        return false;
      }
      if (countryFilter !== 'All' && (ex.country ?? '') !== countryFilter) {
        return false;
      }
      if (typeFilter !== 'All' && ex.exceptionType !== typeFilter) {
        return false;
      }
      const status: ExceptionReviewStatus =
        reviewDecisions[getExceptionStableKey(ex)]?.status ?? 'Pending';
      if (reviewFilter !== 'All' && status !== reviewFilter) {
        return false;
      }
      if (q.length > 0) {
        const hay = [
          ex.id,
          ex.poNumber ?? '',
          ex.vendor ?? '',
          ex.country ?? '',
          ex.fieldName,
          ex.originalValue,
          ex.proposedNormalizedValue ?? '',
          ex.exceptionType,
          ex.explanation,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    countryFilter,
    report,
    reviewDecisions,
    reviewFilter,
    searchQuery,
    severityFilter,
    typeFilter,
    vendorFilter,
  ]);

  const sortedExceptions = useMemo(() => {
    const severityRank = (sev: 'Critical' | 'Warning') =>
      sev === 'Critical' ? 2 : 1;
    const statusRank = (st: ExceptionReviewStatus) => {
      if (st === 'Investigation Required') return 4;
      if (st === 'Pending') return 3;
      if (st === 'Rejected') return 2;
      return 1;
    };
    return [...filteredExceptions].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'id') {
        cmp = a.id.localeCompare(b.id, undefined, {numeric: true});
      } else if (sortKey === 'poVendor') {
        cmp = (a.poNumber ?? a.sourceSheet).localeCompare(
          b.poNumber ?? b.sourceSheet,
        );
      } else if (sortKey === 'type') {
        cmp = a.exceptionType.localeCompare(b.exceptionType);
      } else if (sortKey === 'severity') {
        cmp = severityRank(a.severity) - severityRank(b.severity);
      } else if (sortKey === 'status') {
        const sa =
          reviewDecisions[getExceptionStableKey(a)]?.status ?? 'Pending';
        const sb =
          reviewDecisions[getExceptionStableKey(b)]?.status ?? 'Pending';
        cmp = statusRank(sa) - statusRank(sb);
      }
      if (cmp === 0) cmp = a.rowIndex - b.rowIndex;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredExceptions, reviewDecisions, sortDir, sortKey]);

  const activeException: DataQualityException | null = useMemo(() => {
    if (sortedExceptions.length === 0) return null;
    if (selectedKey) {
      const found = sortedExceptions.find(
        (ex) => getExceptionStableKey(ex) === selectedKey,
      );
      if (found) return found;
    }
    return sortedExceptions[0];
  }, [sortedExceptions, selectedKey]);

  const activeKey = activeException ? getExceptionStableKey(activeException) : null;
  const activeDecision = activeKey ? reviewDecisions[activeKey] : undefined;
  const activeStatus: ExceptionReviewStatus = activeDecision?.status ?? 'Pending';
  const activeNoteDraft = activeKey
    ? (noteDrafts[activeKey] ?? activeDecision?.note ?? '')
    : '';

  const hasActiveFilters =
    severityFilter !== 'All' ||
    vendorFilter !== 'All' ||
    countryFilter !== 'All' ||
    typeFilter !== 'All' ||
    reviewFilter !== 'All' ||
    searchQuery.trim().length > 0;

  const handleResetFilters = () => {
    setSeverityFilter('All');
    setVendorFilter('All');
    setCountryFilter('All');
    setTypeFilter('All');
    setReviewFilter('All');
    setSearchQuery('');
  };

  if (!workbookData || !report) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
        <UploadCloud className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h2 className="mt-3 text-sm font-semibold text-slate-900">
          No Workbook Loaded
        </h2>
        <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
          Upload <span className="font-medium text-slate-700">Summit Outdoor Group Data Pack.xlsx</span> on the Snapshot view to run the deterministic PO Fix audit across PO Lines and Vendor Master.
        </p>
        <button
          type="button"
          onClick={onReturnToControlTower}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-teal-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-teal-800"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Go to Workbook Upload</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Disclosure + Deterministic As-Of Date + CSV Export */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-start lg:items-center gap-2.5 text-xs text-slate-700">
          <Info className="h-4 w-4 shrink-0 text-teal-800 mt-0.5 lg:mt-0" aria-hidden="true" />
          <div>
            <span className="font-semibold text-slate-900">
              Deterministic TypeScript Validation (No AI Calls)
            </span>
            <span className="text-slate-500">
              {' '}
              — Original workbook values are preserved verbatim. Review decisions update local demonstration state only.
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <AsOfDateControl
            inputId="dq-as-of-date"
            mode={asOfDateMode}
            customDateIso={customAsOfDateIso}
            onChangeMode={onChangeAsOfDateMode}
            onChangeCustomDate={onChangeCustomAsOfDate}
          />

          <button
            type="button"
            disabled={filteredExceptions.length === 0}
            onClick={() =>
              exportExceptionsCsv(
                filteredExceptions,
                reviewDecisions,
                asOfDateIso,
              )
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-teal-900 px-3 text-xs font-medium text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Export Exceptions CSV</span>
          </button>
        </div>
      </div>

      {/* Collapsible Early Vendor Deliveries Panel (Collapsed by Default) */}
      <EarlyDeliveriesPanel poLines={workbookData.poLines} />

      {/* Summary KPI Row */}
      <section aria-label="Exception queue summary totals">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">
              Total Exceptions
            </div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {report.totalCount.toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              PO Lines ({workbookData.poLines.length}) · Vendors ({workbookData.vendorMaster.length})
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-red-700">
              <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Critical</span>
            </div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {report.criticalCount.toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              High-priority integrity flags
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Warning</span>
            </div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {report.warningCount.toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Normalization & review items
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Pending Review</div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {reviewCounts.pending.toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Awaiting buyer decision
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-emerald-700">
              Accepted / Rejected
            </div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {reviewCounts.accepted} / {reviewCounts.rejected}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Local review decisions
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-amber-800">
              Investigation
            </div>
            <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
              {reviewCounts.investigation.toLocaleString('en-US')}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Marked for follow-up
            </div>
          </div>
        </div>
      </section>

      {/* Summary Breakdown by Exception Type and Severity */}
      <section
        aria-label="Exception counts by type and severity"
        className="rounded-lg border border-slate-200 bg-white overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Exceptions by Validation Type & Severity
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any exception type to filter the queue below. Repeated Style identifiers across distinct POs are not classified as duplicate POs
              {report.repeatedStyleNote.repeatedStyleCount > 0
                ? ` (${report.repeatedStyleNote.repeatedStyleCount} style(s) appear across multiple POs).`
                : '.'}
            </p>
          </div>
          {typeFilter !== 'All' && (
            <button
              type="button"
              onClick={() => setTypeFilter('All')}
              className="text-xs font-medium text-teal-900 hover:text-teal-700 whitespace-nowrap shrink-0"
            >
              Show all types
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200">
          {report.byType.map((item) => {
            const isActive = typeFilter === item.exceptionType;
            return (
              <button
                key={item.exceptionType}
                type="button"
                onClick={() =>
                  setTypeFilter(isActive ? 'All' : item.exceptionType)
                }
                className={`text-left px-3.5 py-3 transition-colors ${
                  isActive
                    ? 'bg-teal-50/90'
                    : item.total > 0
                      ? 'bg-white hover:bg-slate-50'
                      : 'bg-slate-50/70 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {item.exceptionType}
                  </span>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums shrink-0 ${
                      item.total > 0 ? 'text-slate-900' : 'text-slate-400'
                    }`}
                  >
                    {item.total}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11px] font-mono tabular-nums">
                  <span
                    className={
                      item.critical > 0 ? 'text-red-700 font-medium' : 'text-slate-400'
                    }
                  >
                    {item.critical} Crit
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={
                      item.warning > 0 ? 'text-amber-800 font-medium' : 'text-slate-400'
                    }
                  >
                    {item.warning} Warn
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Filter Bar */}
      <section
        aria-label="Exception queue filters"
        className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Search */}
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ID, PO, value..."
              aria-label="Search exceptions"
              className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus-visible:outline-2 focus-visible:outline-teal-800"
            />
          </div>

          {/* Severity */}
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as SeverityFilter)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="Warning">Warning</option>
          </select>

          {/* Vendor */}
          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            <option value="All">All Vendors ({report.uniqueVendors.length})</option>
            {report.uniqueVendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          {/* Country */}
          <select
            aria-label="Filter by country"
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            <option value="All">All Countries ({report.uniqueCountries.length})</option>
            {report.uniqueCountries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Exception Type */}
          <select
            aria-label="Filter by exception type"
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'All' | DataQualityExceptionType)
            }
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            <option value="All">All Exception Types</option>
            {ALL_EXCEPTION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          {/* Review Status */}
          <select
            aria-label="Filter by review status"
            value={reviewFilter}
            onChange={(e) => setReviewFilter(e.target.value as ReviewFilter)}
            className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            <option value="All">All Review Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Accepted">Accepted</option>
            <option value="Rejected">Rejected</option>
            <option value="Investigation Required">Investigation Required</option>
          </select>
        </div>

        {hasActiveFilters && (
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>
              Showing <span className="font-mono font-medium text-slate-900 tabular-nums">{filteredExceptions.length}</span> of{' '}
              <span className="font-mono tabular-nums">{report.totalCount}</span> exceptions
            </span>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 font-medium text-teal-900 hover:text-teal-700"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          </div>
        )}
      </section>

      {/* Main Split: Exception Queue Table + Detail Inspector Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section
          aria-label="Data quality exception queue"
          className="xl:col-span-7 rounded-lg border border-slate-200 bg-white overflow-hidden"
        >
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Exception Queue ({filteredExceptions.length.toLocaleString('en-US')})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hover any row for a quick explanation, or select an exception to inspect evidence and record a local review action
              </p>
            </div>
          </div>

          {filteredExceptions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-900">
                {report.totalCount === 0
                  ? 'No data quality exceptions detected'
                  : 'No exceptions match the active filters'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {report.totalCount === 0
                  ? `All 12 deterministic checks passed for as-of date ${asOfDateIso}.`
                  : 'Adjust or reset your filters to inspect other exceptions.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>
          ) : (
            <div
              onScroll={() => setHoveredTooltip(null)}
              onMouseLeave={() => setHoveredTooltip(null)}
              className="overflow-x-auto max-h-[640px] overflow-y-auto"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('id')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>ID</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('poVendor')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>PO / Vendor</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('type')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Type / Field</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Original → Proposed</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('severity')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Severity</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Status</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sortedExceptions.map((ex) => {
                    const key = getExceptionStableKey(ex);
                    const isSelected = activeKey === key;
                    const status: ExceptionReviewStatus =
                      reviewDecisions[key]?.status ?? 'Pending';
                    return (
                      <tr
                        key={key}
                        onClick={() => setSelectedKey(key)}
                        onMouseEnter={(e) => showExceptionTooltip(ex, e.currentTarget)}
                        onMouseLeave={() => setHoveredTooltip(null)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono font-medium text-slate-900 tabular-nums whitespace-nowrap">
                          {ex.id}
                        </td>
                        <td className="py-2.5 px-3 min-w-[140px]">
                          <div className="font-mono text-slate-900 tabular-nums whitespace-nowrap">
                            {ex.poNumber ?? ex.sourceSheet}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[160px]">
                            {ex.vendor ?? '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 min-w-[150px]">
                          <div className="flex items-center gap-1.5 font-medium text-slate-900">
                            <span className="truncate max-w-[155px]">
                              {ex.exceptionType}
                            </span>
                            <button
                              type="button"
                              aria-label={`Explain ${ex.id}: ${ex.exceptionType}`}
                              onFocus={(e) => showExceptionTooltip(ex, e.currentTarget)}
                              onBlur={() => setHoveredTooltip(null)}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedKey(key);
                                showExceptionTooltip(ex, e.currentTarget);
                              }}
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-teal-800"
                            >
                              <Info className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {ex.fieldName} · Row {ex.rowIndex}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] max-w-[190px]">
                          <div className="text-slate-800 truncate">
                            {ex.originalValue}
                          </div>
                          {ex.proposedNormalizedValue && (
                            <div className="text-teal-800 truncate">
                              → {ex.proposedNormalizedValue}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <SeverityIndicator severity={ex.severity} />
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <ReviewStatusLabel status={status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Detail Panel */}
        <aside
          aria-label="Exception detail inspector"
          className="xl:col-span-5 rounded-lg border border-slate-200 bg-white overflow-hidden"
        >
          {activeException && activeKey ? (
            <div>
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 bg-slate-50">
                <div>
                  <div className="text-xs text-slate-500">
                    {activeException.sourceSheet} · Excel Row {activeException.rowIndex}
                    {activeException.relatedRowIndices &&
                    activeException.relatedRowIndices.length > 0
                      ? ` (related: ${activeException.relatedRowIndices.join(', ')})`
                      : ''}
                  </div>
                  <h3 className="mt-0.5 text-base font-semibold font-mono text-slate-900 tabular-nums">
                    {activeException.id}
                  </h3>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <SeverityIndicator severity={activeException.severity} />
                  <ReviewStatusLabel status={activeStatus} />
                </div>
              </div>

              <div className="p-4 space-y-4 text-xs">
                {/* Core Metadata */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-slate-500">Exception Type</div>
                    <div className="mt-0.5 font-semibold text-slate-900">
                      {activeException.exceptionType}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Field Name</div>
                    <div className="mt-0.5 font-medium text-slate-900">
                      {activeException.fieldName}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">PO Number</div>
                    <div className="mt-0.5 font-mono text-slate-900 tabular-nums">
                      {activeException.poNumber ?? 'Not applicable'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Vendor</div>
                    <div className="mt-0.5 text-slate-900">
                      {activeException.vendor ?? 'Not applicable'}
                    </div>
                  </div>
                </div>

                {/* Original vs Proposed Normalisation */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200">
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-medium text-slate-500">
                      Original Value (Preserved)
                    </div>
                    <div className="mt-1 font-mono font-medium text-slate-900 break-words">
                      {activeException.originalValue}
                    </div>
                  </div>
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] font-medium text-slate-500">
                      Proposed Normalised Value
                    </div>
                    <div className="mt-1 font-mono font-medium break-words">
                      {activeException.proposedNormalizedValue ? (
                        <span className="text-teal-900">
                          {activeException.proposedNormalizedValue}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-sans font-normal">
                          None (manual verification required)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Explanation & Recommended Action */}
                <div className="space-y-3 pt-3 border-t border-slate-200">
                  <div>
                    <div className="font-medium text-slate-500">Explanation</div>
                    <p className="mt-1 leading-relaxed text-slate-800">
                      {activeException.explanation}
                    </p>
                  </div>
                  <div>
                    <div className="font-medium text-slate-500">
                      Recommended Action
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-800">
                      {activeException.recommendedAction}
                    </p>
                  </div>
                </div>

                {/* Local Review Controls */}
                <div className="space-y-3 pt-3 border-t border-slate-200">
                  <div>
                    <label
                      htmlFor={`dq-note-${activeException.id}`}
                      className="block font-medium text-slate-700 mb-1"
                    >
                      Reviewer Note (optional, local state only)
                    </label>
                    <input
                      id={`dq-note-${activeException.id}`}
                      type="text"
                      value={activeNoteDraft}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [activeKey]: e.target.value,
                        }))
                      }
                      placeholder="Document justification, tariff check, or buyer follow-up..."
                      className="h-9 w-full rounded-md border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus-visible:outline-2 focus-visible:outline-teal-800"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!activeException.proposedNormalizedValue}
                      onClick={() =>
                        onRecordReviewDecision(
                          activeKey,
                          'Accepted',
                          activeNoteDraft,
                        )
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        !activeException.proposedNormalizedValue
                          ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                          : activeStatus === 'Accepted'
                            ? 'bg-emerald-700 text-white'
                            : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Accept proposed normalisation</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onRecordReviewDecision(
                          activeKey,
                          'Rejected',
                          activeNoteDraft,
                        )
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeStatus === 'Rejected'
                          ? 'bg-red-700 text-white'
                          : 'border border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                      }`}
                    >
                      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Reject proposed normalisation</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onRecordReviewDecision(
                          activeKey,
                          'Investigation Required',
                          activeNoteDraft,
                        )
                      }
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        activeStatus === 'Investigation Required'
                          ? 'bg-amber-700 text-white'
                          : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Mark as requiring investigation</span>
                    </button>

                    {activeDecision && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearReviewDecision(activeKey);
                          setNoteDrafts((prev) => {
                            const next = {...prev};
                            delete next[activeKey];
                            return next;
                          });
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>

                  {activeDecision && (
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      Local decision recorded: {activeDecision.status} at{' '}
                      {new Date(activeDecision.updatedAtIso).toLocaleString()}
                      {activeDecision.note ? ` — "${activeDecision.note}"` : ''}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-500">
              Select an exception from the queue to view full evidence and record a local decision.
            </div>
          )}
        </aside>
      </div>

      {hoveredTooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              left: `${hoveredTooltip.left}px`,
              top: `${hoveredTooltip.top}px`,
              transform:
                hoveredTooltip.placement === 'above'
                  ? 'translateY(-100%)'
                  : 'none',
            }}
            className="pointer-events-none fixed z-50 w-[340px] max-w-[calc(100vw-24px)] rounded-md border border-slate-700 bg-slate-900 p-3 text-left text-white shadow-lg"
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-700/80">
              <span className="font-mono text-[11px] font-semibold text-teal-300 truncate">
                {hoveredTooltip.exception.id} ·{' '}
                {hoveredTooltip.exception.exceptionType}
              </span>
              <span
                className={`text-[10px] font-semibold uppercase tracking-wide shrink-0 ${
                  hoveredTooltip.exception.severity === 'Critical'
                    ? 'text-red-300'
                    : 'text-amber-300'
                }`}
              >
                {hoveredTooltip.exception.severity}
              </span>
            </div>
            <div className="mt-1.5 text-[10px] font-mono text-slate-300">
              {hoveredTooltip.exception.fieldName} ·{' '}
              {hoveredTooltip.exception.poNumber ??
                hoveredTooltip.exception.sourceSheet}{' '}
              (Row {hoveredTooltip.exception.rowIndex})
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-100">
              {hoveredTooltip.exception.explanation}
            </p>
            <div className="mt-2 pt-1.5 border-t border-slate-700/80 text-[10.5px] leading-relaxed text-teal-200">
              <span className="font-semibold text-white">Recommended: </span>
              {hoveredTooltip.exception.recommendedAction}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
