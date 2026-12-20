import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Code2,
  HelpCircle,
  Loader2,
  Mail,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {
  EmailWipAnalysisState,
  FreeTierGeminiModel,
  HumanDecisionStatus,
  ParsedWorkbookData,
  VendorMatchStatus,
} from '../types/supply';
import {SeverityIndicator} from './SeverityIndicator';

interface VendorWipShellProps {
  workbookData: ParsedWorkbookData | null;
  selectedModel: FreeTierGeminiModel;
  onChangeModel: (model: FreeTierGeminiModel) => void;
  wipAnalyses: Record<number, EmailWipAnalysisState>;
  onAnalyzeEmail: (
    emailRowIndex: number,
    modelOverride?: FreeTierGeminiModel,
  ) => void;
  onRecordDecision: (
    emailRowIndex: number,
    status: HumanDecisionStatus,
    note: string,
    emailResponse: string,
  ) => void;
  onReturnToControlTower: () => void;
  focusedEmailRowIndex?: number | null;
  onClearFocusedEmail?: () => void;
  isBatchAnalyzing?: boolean;
  batchProgress?: {
    completed: number;
    total: number;
    currentVendor: string | null;
  } | null;
  onBatchAnalyzeEmails?: () => void;
  onCancelBatchAnalyze?: () => void;
}

const FREE_TIER_MODELS: Array<{id: FreeTierGeminiModel; label: string}> = [
  {id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Free Tier)'},
  {id: 'gemini-4-hydrogen', label: 'gemini-4-hydrogen (Free Tier)'},
];

function VendorMatchBadge({status}: {status: VendorMatchStatus}) {
  if (status === 'Exact Match') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Exact Match</span>
      </span>
    );
  }
  if (status === 'Partial Match') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap shrink-0">
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Partial Match</span>
      </span>
    );
  }
  if (status === 'Mismatch') {
    return (
      <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium bg-red-50 text-red-700 border border-red-200 whitespace-nowrap shrink-0">
        <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>Mismatch</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap shrink-0">
      {status}
    </span>
  );
}

function DecisionTag({status}: {status: HumanDecisionStatus}) {
  if (status === 'Approved') {
    return (
      <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap shrink-0">
        Approved (Local)
      </span>
    );
  }
  if (status === 'Rejected') {
    return (
      <span className="text-[11px] font-medium text-red-700 whitespace-nowrap shrink-0">
        Rejected (Local)
      </span>
    );
  }
  if (status === 'Clarification Requested') {
    return (
      <span className="text-[11px] font-medium text-amber-800 whitespace-nowrap shrink-0">
        Clarification Requested
      </span>
    );
  }
  return (
    <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
      Pending Review
    </span>
  );
}

function formatNullableValue(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') {
    return 'Not stated (null)';
  }
  return String(val);
}

export function VendorWipShell({
  workbookData,
  selectedModel,
  onChangeModel,
  wipAnalyses,
  onAnalyzeEmail,
  onRecordDecision,
  onReturnToControlTower,
  focusedEmailRowIndex,
  onClearFocusedEmail,
  isBatchAnalyzing = false,
  batchProgress = null,
  onBatchAnalyzeEmails,
  onCancelBatchAnalyze,
}: VendorWipShellProps) {
  const emails = workbookData?.vendorEmails ?? [];
  const pendingEmailCount = useMemo(
    () => emails.filter((e) => !wipAnalyses[e.rowIndex]?.extraction).length,
    [emails, wipAnalyses],
  );
  const [selectedEmailRow, setSelectedEmailRow] = useState<number | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);
  const [decisionNoteDrafts, setDecisionNoteDrafts] = useState<
    Record<number, string>
  >({});
  const [emailResponseDrafts, setEmailResponseDrafts] = useState<
    Record<number, string>
  >({});
  const [templateNotice, setTemplateNotice] = useState<
    Record<number, string>
  >({});

  useEffect(() => {
    setSelectedEmailRow(null);
    setDecisionNoteDrafts({});
    setEmailResponseDrafts({});
    setTemplateNotice({});
    setShowRawJson(false);
  }, [workbookData?.loadedAtIso]);

  useEffect(() => {
    if (
      focusedEmailRowIndex !== null &&
      focusedEmailRowIndex !== undefined &&
      emails.some((e) => e.rowIndex === focusedEmailRowIndex)
    ) {
      setSelectedEmailRow(focusedEmailRowIndex);
      onClearFocusedEmail?.();
    }
  }, [emails, focusedEmailRowIndex, onClearFocusedEmail]);

  const activeEmail = useMemo(() => {
    if (emails.length === 0) return null;
    if (selectedEmailRow !== null) {
      const found = emails.find((e) => e.rowIndex === selectedEmailRow);
      if (found) return found;
    }
    return emails[0];
  }, [emails, selectedEmailRow]);

  const activeAnalysis: EmailWipAnalysisState | null = activeEmail
    ? (wipAnalyses[activeEmail.rowIndex] ?? null)
    : null;

  const currentNoteDraft = activeEmail
    ? (decisionNoteDrafts[activeEmail.rowIndex] ??
      activeAnalysis?.decision.note ??
      '')
    : '';

  const currentEmailResponseDraft = activeEmail
    ? (emailResponseDrafts[activeEmail.rowIndex] ??
      activeAnalysis?.decision.emailResponse ??
      '')
    : '';

  const handleSetNoteDraft = (rowIndex: number, note: string) => {
    setDecisionNoteDrafts((prev) => ({...prev, [rowIndex]: note}));
  };

  const handleSetEmailResponseDraft = (rowIndex: number, text: string) => {
    setEmailResponseDrafts((prev) => ({...prev, [rowIndex]: text}));
    setTemplateNotice((prev) => ({
      ...prev,
      [rowIndex]: 'Edited draft (local state only)',
    }));
  };

  const applyBackendTemplate = (
    rowIndex: number,
    kind: 'reject' | 'requestClarification',
    text: string,
  ) => {
    setEmailResponseDrafts((prev) => ({...prev, [rowIndex]: text}));
    setTemplateNotice((prev) => ({
      ...prev,
      [rowIndex]:
        kind === 'reject'
          ? 'Loaded backend Reject template (editable)'
          : 'Loaded backend Request Clarification template (editable)',
    }));
  };

  if (!workbookData) {
    return (
      <div className="space-y-6">
        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
          <UploadCloud className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            No Workbook Loaded
          </h2>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
            Upload <span className="font-medium text-slate-700">Summit Outdoor Group Data Pack.xlsx</span> on the Snapshot view to load the Vendor Emails and PO Lines worksheets.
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
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Operational Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="text-xs text-slate-600">
          <span className="font-semibold text-slate-900">
            Mail Sync
          </span>
          {' · '}
          <span>
            Sends only the selected email to server-side Gemini for structured extraction, then reconciles deterministically against local PO Lines.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isBatchAnalyzing ? (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-2.5 h-8 text-xs font-medium text-teal-900 whitespace-nowrap">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>
                  Analysing {batchProgress?.completed ?? 0}/{batchProgress?.total ?? 0}
                  {batchProgress?.currentVendor ? ` · ${batchProgress.currentVendor}` : ''}
                </span>
              </span>
              {onCancelBatchAnalyze && (
                <button
                  type="button"
                  onClick={onCancelBatchAnalyze}
                  className="inline-flex h-8 items-center rounded-md border border-red-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0"
                >
                  Stop
                </button>
              )}
            </div>
          ) : (
            onBatchAnalyzeEmails &&
            pendingEmailCount > 0 && (
              <button
                type="button"
                onClick={onBatchAnalyzeEmails}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-teal-900 px-3 text-xs font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Batch Analyse Pending ({pendingEmailCount})</span>
              </button>
            )
          )}

          <label htmlFor="wip-model-select" className="text-xs text-slate-500">
            Model:
          </label>
          <select
            id="wip-model-select"
            value={selectedModel}
            disabled={isBatchAnalyzing}
            onChange={(e) =>
              onChangeModel(e.target.value as FreeTierGeminiModel)
            }
            className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-teal-800"
          >
            {FREE_TIER_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Vendor Emails List */}
        <section
          aria-label="Vendor Emails list"
          className="lg:col-span-4 rounded-lg border border-slate-200 bg-white overflow-hidden"
        >
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Vendor Emails
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {emails.length} total{pendingEmailCount > 0 ? ` · ${pendingEmailCount} pending` : ' · all analysed'}
            </span>
          </div>

          {emails.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No rows found in the Vendor Emails worksheet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 max-h-[720px] overflow-y-auto">
              {emails.map((email) => {
                const isSelected = activeEmail?.rowIndex === email.rowIndex;
                const state = wipAnalyses[email.rowIndex];
                const hasExtraction = Boolean(state?.extraction);
                const risk = state?.reconciliation?.overallRisk;
                const decisionStatus = state?.decision.status ?? 'Pending Review';

                return (
                  <li key={email.rowIndex}>
                    <button
                      type="button"
                      onClick={() => setSelectedEmailRow(email.rowIndex)}
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {email.vendor.raw ?? 'Missing Vendor'}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                          {email.date.isoDate ?? (email.date.formattedRaw || '—')}
                        </span>
                      </div>

                      <div className="mt-1 text-xs text-slate-700 line-clamp-1">
                        {email.subject.raw ?? '(No Subject)'}
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-2">
                          {state?.isAnalyzing ? (
                            <span className="inline-flex items-center gap-1 text-teal-800 font-medium">
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              <span>Analyzing...</span>
                            </span>
                          ) : hasExtraction && risk ? (
                            <SeverityIndicator severity={risk} />
                          ) : state?.error ? (
                            <span className="text-red-700 font-medium">
                              Analysis failed
                            </span>
                          ) : (
                            <span className="text-slate-400">Not analyzed</span>
                          )}
                        </div>
                        <DecisionTag status={decisionStatus} />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Email + Extraction + Reconciliation + Approval */}
        <div className="lg:col-span-8 space-y-4">
          {!activeEmail ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
              Select a vendor email from the list to inspect and analyze it.
            </div>
          ) : (
            <>
              {/* 1. Original Email Panel */}
              <section
                aria-label="Original vendor email"
                className="rounded-lg border border-slate-200 bg-white p-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-200 pb-3.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-medium text-slate-800">
                        {activeEmail.vendor.raw ?? 'Missing Vendor'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {activeEmail.date.isoDate ??
                          (activeEmail.date.formattedRaw || 'Missing Date')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Row {activeEmail.rowIndex}</span>
                    </div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      {activeEmail.subject.raw ?? '(No Subject)'}
                    </h2>
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(activeAnalysis?.isAnalyzing)}
                    onClick={() => onAnalyzeEmail(activeEmail.rowIndex)}
                    className="inline-flex h-9 items-center gap-2 rounded-md bg-teal-900 px-3.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    {activeAnalysis?.isAnalyzing ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                        <span>Analysing email...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {activeAnalysis?.extraction
                            ? 'Re-analyse email'
                            : 'Analyse email'}
                        </span>
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-800 whitespace-pre-line">
                  {activeEmail.email.raw ?? '(Empty email body)'}
                </div>
              </section>

              {/* Error Handling & Free-Tier Retry Banner */}
              {activeAnalysis?.error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-3"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5 text-red-700" aria-hidden="true" />
                    <div className="space-y-1">
                      <div className="font-semibold">
                        Email Analysis Failed ({activeAnalysis.error.modelAttempted})
                      </div>
                      <p className="text-red-800 leading-relaxed">
                        {activeAnalysis.error.message}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={activeAnalysis.isAnalyzing}
                      onClick={() => onAnalyzeEmail(activeEmail.rowIndex)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100/50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry ({activeAnalysis.error.modelAttempted})</span>
                    </button>

                    {activeAnalysis.error.alternativeFreeTierModel && (
                      <button
                        type="button"
                        disabled={activeAnalysis.isAnalyzing}
                        onClick={() => {
                          const alt =
                            activeAnalysis.error!.alternativeFreeTierModel!;
                          onChangeModel(alt);
                          onAnalyzeEmail(activeEmail.rowIndex, alt);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-teal-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Retry with {activeAnalysis.error.alternativeFreeTierModel} (Free Tier)
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Loading Skeleton Placeholder */}
              {activeAnalysis?.isAnalyzing && !activeAnalysis.extraction && (
                <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-2">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-teal-800" aria-hidden="true" />
                  <div className="text-xs font-medium text-slate-800">
                    Extracting structured vendor claims via {selectedModel} and reconciling against PO Lines...
                  </div>
                </div>
              )}

              {/* 2. Structured Extraction + Reconciliation + Approval */}
              {activeAnalysis?.extraction && activeAnalysis?.reconciliation && (
                <>
                  {/* Risk Classification & Recommended Next Action */}
                  <section
                    aria-label="Risk classification and recommended action"
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-4 w-4 text-teal-900 shrink-0" aria-hidden="true" />
                        <h3 className="text-sm font-semibold text-slate-900">
                          Risk Assessment & Recommended Next Action
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        <SeverityIndicator
                          severity={activeAnalysis.reconciliation.overallRisk}
                        />
                        <DecisionTag status={activeAnalysis.decision.status} />
                      </div>
                    </div>

                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
                      <div className="font-semibold text-slate-900">
                        Recommended Action (PO tracker NOT modified automatically)
                      </div>
                      <p className="mt-1 leading-relaxed">
                        {activeAnalysis.reconciliation.recommendedNextAction}
                      </p>
                    </div>

                    {activeAnalysis.reconciliation.summaryEvidence.length > 0 && (
                      <div className="text-xs">
                        <div className="font-medium text-slate-500">
                          Evidence Trail
                        </div>
                        <ul className="mt-1.5 space-y-1 text-slate-700 list-disc pl-4">
                          {activeAnalysis.reconciliation.summaryEvidence.map(
                            (ev, idx) => (
                              <li key={idx}>{ev}</li>
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                  </section>

                  {/* Structured Extraction (Vendor Claim - Unverified) */}
                  <section
                    aria-label="Structured email extraction"
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Structured Extraction (Vendor Claim — Unverified)
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                          Model: {activeAnalysis.modelUsed} · Validated JSON schema · Missing values preserved as null
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowRawJson((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{showRawJson ? 'Hide JSON' : 'Inspect JSON'}</span>
                      </button>
                    </div>

                    {showRawJson && (
                      <pre className="rounded-md border border-slate-200 bg-slate-900 text-slate-100 p-3 text-[11px] font-mono overflow-x-auto">
                        {activeAnalysis.rawJsonText ??
                          JSON.stringify(activeAnalysis.extraction, null, 2)}
                      </pre>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Extracted Vendor</div>
                        <div className="mt-1 font-medium text-slate-900">
                          {formatNullableValue(activeAnalysis.extraction.vendor)}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Mentioned PO Numbers</div>
                        <div className="mt-1 font-mono font-medium text-slate-900 tabular-nums">
                          {activeAnalysis.extraction.mentioned_po_numbers &&
                          activeAnalysis.extraction.mentioned_po_numbers.length > 0
                            ? activeAnalysis.extraction.mentioned_po_numbers.join(', ')
                            : 'Not stated (null)'}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Reported Delay</div>
                        <div className="mt-1 font-mono font-medium text-slate-900 tabular-nums">
                          {activeAnalysis.extraction.reported_delay_min_days !== null ||
                          activeAnalysis.extraction.reported_delay_max_days !== null
                            ? `${activeAnalysis.extraction.reported_delay_min_days ?? '?'}–${activeAnalysis.extraction.reported_delay_max_days ?? '?'} ${activeAnalysis.extraction.reported_delay_unit ?? ''}`.trim()
                            : 'Not stated (null)'}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Reported Dates</div>
                        <div className="mt-1 font-mono text-slate-900 tabular-nums">
                          {activeAnalysis.extraction.reported_dates &&
                          activeAnalysis.extraction.reported_dates.length > 0
                            ? activeAnalysis.extraction.reported_dates.join(', ')
                            : 'Not stated (null)'}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Reported Quantities</div>
                        <div className="mt-1 font-mono text-slate-900 tabular-nums">
                          {activeAnalysis.extraction.reported_quantities &&
                          activeAnalysis.extraction.reported_quantities.length > 0
                            ? activeAnalysis.extraction.reported_quantities.join(', ')
                            : 'Not stated (null)'}
                        </div>
                      </div>

                      <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                        <div className="text-slate-500">Proposed Shipment Split</div>
                        <div className="mt-1 font-mono text-slate-900 tabular-nums">
                          {activeAnalysis.extraction.proposed_shipment_split
                            ? `1st: ${activeAnalysis.extraction.proposed_shipment_split.first_shipment_percentage ?? 'null'}% · 2nd: ${activeAnalysis.extraction.proposed_shipment_split.second_shipment_percentage ?? 'null'}% (+${activeAnalysis.extraction.proposed_shipment_split.second_shipment_delay_days ?? 'null'}d)`
                            : 'Not stated (null)'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="rounded-md border border-slate-200 p-3">
                        <div className="font-medium text-slate-500">Reason for Delay</div>
                        <p className="mt-1 text-slate-800 leading-relaxed">
                          {formatNullableValue(
                            activeAnalysis.extraction.reason_for_delay,
                          )}
                        </p>
                      </div>
                      <div className="rounded-md border border-slate-200 p-3">
                        <div className="font-medium text-slate-500">Vendor Statement</div>
                        <p className="mt-1 text-slate-800 leading-relaxed">
                          {formatNullableValue(
                            activeAnalysis.extraction.vendor_statement,
                          )}
                        </p>
                      </div>
                      <div className="rounded-md border border-slate-200 p-3">
                        <div className="font-medium text-slate-500">Uncertainty Notes</div>
                        <p className="mt-1 text-slate-800 leading-relaxed">
                          {formatNullableValue(
                            activeAnalysis.extraction.uncertainty_notes,
                          )}
                        </p>
                      </div>
                    </div>
                    {activeAnalysis.reconciliation.delayBaseline.source !==
                      'none' && (
                      <div className="rounded-md border border-teal-200 bg-teal-50/60 p-3 text-xs text-teal-950 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="space-y-0.5">
                          <div className="font-semibold">
                            Delay Timeline Baseline:{' '}
                            <span className="font-mono">
                              {
                                activeAnalysis.reconciliation.delayBaseline
                                  .baselineLabel
                              }
                            </span>
                          </div>
                          <p className="text-[11px] text-teal-900/90 leading-relaxed">
                            {
                              activeAnalysis.reconciliation.delayBaseline
                                .explanation
                            }
                          </p>
                        </div>
                        {(activeAnalysis.reconciliation.delayBaseline
                          .projectedMinDateIso ||
                          activeAnalysis.reconciliation.delayBaseline
                            .projectedMaxDateIso) && (
                          <div className="text-[11px] font-mono font-semibold text-teal-900 whitespace-nowrap shrink-0 tabular-nums">
                            Projected:{' '}
                            {activeAnalysis.reconciliation.delayBaseline
                              .projectedMinDateIso ===
                            activeAnalysis.reconciliation.delayBaseline
                              .projectedMaxDateIso
                              ? activeAnalysis.reconciliation.delayBaseline
                                  .projectedMaxDateIso
                              : `${activeAnalysis.reconciliation.delayBaseline.projectedMinDateIso ?? '?'} → ${activeAnalysis.reconciliation.delayBaseline.projectedMaxDateIso ?? '?'}`}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Matched PO Records & Tracker Comparison */}
                  <section
                    aria-label="Matched PO records and tracker reconciliation"
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-4"
                  >
                    <div className="border-b border-slate-200 pb-3">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Matched PO Records & Tracker Comparison
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Deterministic reconciliation against locally loaded PO Lines
                      </p>
                    </div>

                    {activeAnalysis.reconciliation.unreferencedEmailNote && (
                      <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <div className="font-semibold">
                          {activeAnalysis.reconciliation.unreferencedEmailNote}
                        </div>
                      </div>
                    )}

                    <div className="space-y-4">
                      {activeAnalysis.reconciliation.poReconciliations.map((poRec) => (
                        <div
                          key={`${poRec.matchSource}-${poRec.extractedPoNumber}`}
                          className="rounded-md border border-slate-200 overflow-hidden"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border-b border-slate-200 px-3.5 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                {poRec.extractedPoNumber}
                              </span>
                              <span className="text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-500">
                                {poRec.matchSource}
                              </span>
                              <span className="text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={
                                  poRec.existsInTracker
                                    ? 'text-emerald-700 font-medium'
                                    : 'text-red-700 font-medium'
                                }
                              >
                                {poRec.existsInTracker
                                  ? `${poRec.matchedLines.length} matched PO line(s)`
                                  : 'Not found in PO Lines'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2">
                              <VendorMatchBadge status={poRec.overallVendorMatch} />
                              <SeverityIndicator severity={poRec.riskLevel} />
                            </div>
                          </div>

                          <div className="p-3.5 space-y-3 text-xs">
                            {poRec.matchedLines.length > 0 && (
                              <div className="overflow-x-auto">
                                <table className="w-full border-collapse text-left text-xs">
                                  <thead>
                                    <tr className="border-b border-slate-200 text-slate-500 font-medium">
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Row / Style</th>
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Tracker Vendor</th>
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Status</th>
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Planned Ex-Factory</th>
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Latest Vendor Ex-Factory</th>
                                      <th className="py-1.5 pr-3 whitespace-nowrap">Actual Ex-Factory</th>
                                      <th className="py-1.5 text-right whitespace-nowrap">Tracker Variance</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {poRec.matchedLines.map((line) => (
                                      <tr key={line.poLine.rowIndex}>
                                        <td className="py-2 pr-3 whitespace-nowrap">
                                          <span className="font-mono text-slate-400 mr-1.5">
                                            #{line.poLine.rowIndex}
                                          </span>
                                          <span className="font-medium text-slate-900">
                                            {line.poLine.style.raw ?? '—'}
                                          </span>
                                        </td>
                                        <td className="py-2 pr-3">
                                          <div className="text-slate-900">
                                            {line.poLine.vendor.raw ?? '—'}
                                          </div>
                                          <div className="text-[11px] text-slate-500">
                                            Email match: {line.extractedVendorMatch} · Sheet match: {line.sheetVendorMatch}
                                          </div>
                                        </td>
                                        <td className="py-2 pr-3 whitespace-nowrap text-slate-700">
                                          {line.statusRaw ?? '—'}
                                        </td>
                                        <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap text-slate-700">
                                          {line.plannedExFactory ?? '—'}
                                        </td>
                                        <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap text-slate-700">
                                          <div>{line.latestVendorExFactory ?? '—'}</div>
                                          {(line.projectedMinDateIso ||
                                            line.projectedMaxDateIso) && (
                                            <div className="text-[10px] text-teal-800">
                                              Est:{' '}
                                              {line.projectedMinDateIso ===
                                              line.projectedMaxDateIso
                                                ? line.projectedMaxDateIso
                                                : `${line.projectedMinDateIso ?? '?'}–${line.projectedMaxDateIso ?? '?'}`}
                                            </div>
                                          )}
                                        </td>
                                        <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap text-slate-700">
                                          {line.actualExFactory ?? '—'}
                                        </td>
                                        <td className="py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                                          {line.trackerVarianceDays === null ? (
                                            <span className="text-slate-400">—</span>
                                          ) : line.trackerVarianceDays > 0 ? (
                                            <span className="text-amber-800">
                                              +{line.trackerVarianceDays}d
                                            </span>
                                          ) : (
                                            <span className="text-emerald-700">
                                              {line.trackerVarianceDays}d
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {poRec.contradictions.length > 0 && (
                              <div className="rounded border border-red-200 bg-red-50/70 p-2.5 text-red-900">
                                <div className="font-semibold text-[11px]">
                                  Contradictions & Discrepancies
                                </div>
                                <ul className="mt-1 space-y-1 list-disc pl-4 text-[11px]">
                                  {poRec.contradictions.map((c, idx) => (
                                    <li key={idx}>{c}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            <div className="text-[11px] text-slate-700">
                              <span className="font-semibold text-slate-900">
                                Recommended Action:{' '}
                              </span>
                              <span>{poRec.recommendedAction}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Manual Approval Panel */}
                  <section
                    aria-label="Manual approval panel"
                    className="rounded-lg border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Manual Approval Panel
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Updates demonstration local state only. Does not modify PO Lines or send vendor emails.
                        </p>
                      </div>
                      <DecisionTag status={activeAnalysis.decision.status} />
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label
                          htmlFor={`decision-note-${activeEmail.rowIndex}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Reviewer Notes
                        </label>
                        <textarea
                          id={`decision-note-${activeEmail.rowIndex}`}
                          rows={2}
                          value={currentNoteDraft}
                          onChange={(e) =>
                            handleSetNoteDraft(
                              activeEmail.rowIndex,
                              e.target.value,
                            )
                          }
                          placeholder="Add rationale for approval, rejection, or clarification..."
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus-visible:outline-2 focus-visible:outline-teal-800"
                        />
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <label
                              htmlFor={`email-response-${activeEmail.rowIndex}`}
                              className="block text-xs font-medium text-slate-700"
                            >
                              Email Response
                            </label>
                            <span className="text-[11px] text-slate-500">
                              {templateNotice[activeEmail.rowIndex] ??
                                'Draft only — not sent'}
                            </span>
                          </div>
                          {activeAnalysis.responseTemplates &&
                            (activeAnalysis.decision.status === 'Rejected' ||
                              activeAnalysis.decision.status ===
                                'Clarification Requested') && (
                              <button
                                type="button"
                                onClick={() => {
                                  const isReject =
                                    activeAnalysis.decision.status ===
                                    'Rejected';
                                  applyBackendTemplate(
                                    activeEmail.rowIndex,
                                    isReject
                                      ? 'reject'
                                      : 'requestClarification',
                                    isReject
                                      ? activeAnalysis.responseTemplates!.reject
                                      : activeAnalysis.responseTemplates!
                                          .requestClarification,
                                  );
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline"
                              >
                                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                <span>Reload backend template</span>
                              </button>
                            )}
                        </div>
                        <textarea
                          id={`email-response-${activeEmail.rowIndex}`}
                          rows={8}
                          value={currentEmailResponseDraft}
                          onChange={(e) =>
                            handleSetEmailResponseDraft(
                              activeEmail.rowIndex,
                              e.target.value,
                            )
                          }
                          placeholder="Select Reject or Request clarification to auto-populate the corresponding backend-generated email template, or write a custom draft here..."
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono leading-relaxed text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:bg-white focus-visible:outline-2 focus-visible:outline-teal-800"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onRecordDecision(
                            activeEmail.rowIndex,
                            'Approved',
                            currentNoteDraft,
                            currentEmailResponseDraft,
                          )
                        }
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          activeAnalysis.decision.status === 'Approved'
                            ? 'bg-emerald-700 text-white'
                            : 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Approve</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const templateText =
                            activeAnalysis.responseTemplates?.reject ??
                            currentEmailResponseDraft;
                          if (activeAnalysis.responseTemplates?.reject) {
                            applyBackendTemplate(
                              activeEmail.rowIndex,
                              'reject',
                              templateText,
                            );
                          }
                          onRecordDecision(
                            activeEmail.rowIndex,
                            'Rejected',
                            currentNoteDraft,
                            templateText,
                          );
                        }}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          activeAnalysis.decision.status === 'Rejected'
                            ? 'bg-red-700 text-white'
                            : 'border border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
                        }`}
                      >
                        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Reject</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const templateText =
                            activeAnalysis.responseTemplates
                              ?.requestClarification ??
                            currentEmailResponseDraft;
                          if (
                            activeAnalysis.responseTemplates
                              ?.requestClarification
                          ) {
                            applyBackendTemplate(
                              activeEmail.rowIndex,
                              'requestClarification',
                              templateText,
                            );
                          }
                          onRecordDecision(
                            activeEmail.rowIndex,
                            'Clarification Requested',
                            currentNoteDraft,
                            templateText,
                          );
                        }}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          activeAnalysis.decision.status ===
                          'Clarification Requested'
                            ? 'bg-amber-700 text-white'
                            : 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                        }`}
                      >
                        <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Request clarification</span>
                      </button>
                    </div>

                    {activeAnalysis.decision.decidedAtIso && (
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Recorded locally: {activeAnalysis.decision.status} at{' '}
                        {new Date(
                          activeAnalysis.decision.decidedAtIso,
                        ).toLocaleString()}
                        {activeAnalysis.decision.note
                          ? ` — "${activeAnalysis.decision.note}"`
                          : ''}
                      </div>
                    )}
                  </section>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
