import {useMemo, useRef, useState} from 'react';
import {ControlTowerView} from './components/ControlTowerView';
import {PoQualityShell} from './components/PoQualityShell';
import {RoadmapPlaceholderView} from './components/RoadmapPlaceholderView';
import {Sidebar} from './components/Sidebar';
import {TopBar} from './components/TopBar';
import {VendorWipShell} from './components/VendorWipShell';
import {
  PO_LINES_COLUMNS,
  type ActivityEvent,
  type EmailExtractionResult,
  type EmailResponseTemplates,
  type EmailWipAnalysisState,
  type ExceptionReviewDecision,
  type ExceptionReviewStatus,
  type FreeTierGeminiModel,
  type HumanDecisionStatus,
  type NavSection,
  type ParsedWorkbookData,
} from './types/supply';
import {type AsOfDateMode} from './components/AsOfDateControl';
import {
  DEFAULT_DEMO_AS_OF_DATE_ISO,
  getExceptionStableKey,
  getTodayIsoDate,
  runPoDataQualityChecks,
} from './utils/poDataQuality';
import {reconcileEmailWithPoLines} from './utils/wipReconciliation';
import {parseWorkbookArrayBuffer} from './utils/workbookParser';

let activitySequence = 1;
function makeActivityEvent(
  event: Omit<ActivityEvent, 'id' | 'timestampIso'>,
): ActivityEvent {
  return {
    ...event,
    id: `act-${Date.now()}-${activitySequence++}`,
    timestampIso: new Date().toISOString(),
  };
}

function exportWorkbookPoLinesCsv(workbookData: ParsedWorkbookData): void {
  const headers = [...PO_LINES_COLUMNS, 'Missing Fields'];

  const escapeCell = (val: string | number | boolean | null | undefined) => {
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
    ...workbookData.poLines.map((row) =>
      [
        ...PO_LINES_COLUMNS.map((col) => row.originalValues[col]),
        row.missingFields.join('; '),
      ]
        .map(escapeCell)
        .join(','),
    ),
  ];

  const blob = new Blob([lines.join('\n')], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'po-lines-snapshot.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('control-tower');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [workbookData, setWorkbookData] = useState<ParsedWorkbookData | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState<boolean>(false);

  const [selectedModel, setSelectedModel] =
    useState<FreeTierGeminiModel>('gemini-3.5-flash-lite');
  const [wipAnalyses, setWipAnalyses] = useState<
    Record<number, EmailWipAnalysisState>
  >({});
  const [asOfDateMode, setAsOfDateMode] = useState<AsOfDateMode>('custom');
  const [customAsOfDateIso, setCustomAsOfDateIso] = useState<string>(
    DEFAULT_DEMO_AS_OF_DATE_ISO,
  );
  const dqAsOfDateIso =
    asOfDateMode === 'current' ? getTodayIsoDate() : customAsOfDateIso;

  const handleChangeCustomAsOfDate = (isoDate: string) => {
    setCustomAsOfDateIso(isoDate);
    setAsOfDateMode('custom');
  };
  const [dqReviewDecisions, setDqReviewDecisions] = useState<
    Record<string, ExceptionReviewDecision>
  >({});
  const [activityLog, setActivityLog] = useState<ActivityEvent[]>([]);
  const [focusedEmailRowIndex, setFocusedEmailRowIndex] = useState<number | null>(
    null,
  );
  const [focusedExceptionKey, setFocusedExceptionKey] = useState<string | null>(
    null,
  );
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{
    completed: number;
    total: number;
    currentVendor: string | null;
  } | null>(null);
  const batchCancelRef = useRef<boolean>(false);

  const dqReport = useMemo(() => {
    if (!workbookData) return null;
    return runPoDataQualityChecks(workbookData, dqAsOfDateIso);
  }, [workbookData, dqAsOfDateIso]);

  const appendActivities = (events: ActivityEvent[]) => {
    if (events.length === 0) return;
    setActivityLog((prev) => [...events, ...prev].slice(0, 60));
  };

  const handleOpenWipAlert = (emailRowIndex: number) => {
    setFocusedEmailRowIndex(emailRowIndex);
    setActiveSection('vendor-wip');
  };

  const handleOpenQualityAlert = (exceptionKey: string) => {
    setFocusedExceptionKey(exceptionKey);
    setActiveSection('po-quality');
  };

  const handleUploadFile = async (file: File) => {
    setParseError(null);
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setParseError(
        `Unsupported file "${file.name}". Please upload an Excel workbook with a .xlsx extension.`,
      );
      return;
    }

    setIsParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseWorkbookArrayBuffer(buffer, file.name, false);
      const initialReport = runPoDataQualityChecks(parsed, dqAsOfDateIso);
      setWorkbookData(parsed);
      setWipAnalyses({});
      setDqReviewDecisions({});
      setFocusedEmailRowIndex(null);
      setFocusedExceptionKey(null);

      const newEvents: ActivityEvent[] = [];
      if (initialReport.totalCount > 0) {
        const firstCritical =
          initialReport.exceptions.find((ex) => ex.severity === 'Critical') ??
          initialReport.exceptions[0];
        newEvents.push(
          makeActivityEvent({
            type: 'Exception created',
            summary: `${initialReport.totalCount} data quality exceptions flagged`,
            detail: `${initialReport.criticalCount} Critical and ${initialReport.warningCount} Warning across ${parsed.fileName} (as of ${dqAsOfDateIso}).`,
            targetSection: 'po-quality',
            targetExceptionKey: firstCritical
              ? getExceptionStableKey(firstCritical)
              : undefined,
          }),
        );
      }
      setActivityLog(newEvents);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to parse Excel workbook.';
      setParseError(msg);
    } finally {
      setIsParsing(false);
    }
  };

  const handleClearWorkbook = () => {
    batchCancelRef.current = true;
    setIsBatchAnalyzing(false);
    setBatchProgress(null);
    setWorkbookData(null);
    setParseError(null);
    setWipAnalyses({});
    setDqReviewDecisions({});
    setActivityLog([]);
    setFocusedEmailRowIndex(null);
    setFocusedExceptionKey(null);
  };

  const handleAnalyzeEmail = async (
    emailRowIndex: number,
    modelOverride?: FreeTierGeminiModel,
    allowAutoFallbackInBatch = false,
  ): Promise<boolean> => {
    if (!workbookData) return false;
    const emailRecord = workbookData.vendorEmails.find(
      (e) => e.rowIndex === emailRowIndex,
    );
    if (!emailRecord) return false;

    const modelToUse = modelOverride ?? selectedModel;

    setWipAnalyses((prev) => {
      const existing = prev[emailRowIndex];
      return {
        ...prev,
        [emailRowIndex]: {
          emailRowIndex,
          isAnalyzing: true,
          error: null,
          modelUsed: existing?.modelUsed ?? null,
          analyzedAtIso: existing?.analyzedAtIso ?? null,
          extraction: existing?.extraction ?? null,
          rawJsonText: existing?.rawJsonText ?? null,
          responseTemplates: existing?.responseTemplates ?? null,
          reconciliation: existing?.reconciliation ?? null,
          decision: existing?.decision ?? {
            status: 'Pending Review',
            note: '',
            emailResponse: '',
            decidedAtIso: null,
          },
        },
      };
    });

    try {
      const response = await fetch('/api/wip/analyze-email', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          model: modelToUse,
          email: {
            date:
              emailRecord.date.isoDate ??
              (emailRecord.date.formattedRaw || null),
            vendor: emailRecord.vendor.raw,
            subject: emailRecord.subject.raw,
            body: emailRecord.email.raw ?? '',
          },
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        code?: string;
        modelAttempted?: string;
        alternativeFreeTierModel?: FreeTierGeminiModel | null;
        modelUsed?: FreeTierGeminiModel;
        analyzedAtIso?: string;
        extraction?: EmailExtractionResult;
        rawJsonText?: string;
        responseTemplates?: EmailResponseTemplates;
      };

      if (!response.ok || !payload.extraction) {
        const altModel: FreeTierGeminiModel =
          payload.alternativeFreeTierModel ??
          (modelToUse === 'gemini-4-hydrogen'
            ? 'gemini-3.5-flash-lite'
            : 'gemini-4-hydrogen');

        const isRetryableFreeTierIssue =
          response.status === 429 ||
          response.status === 404 ||
          response.status === 503 ||
          payload.code === 'RATE_LIMITED' ||
          payload.code === 'MODEL_UNAVAILABLE';

        if (allowAutoFallbackInBatch && isRetryableFreeTierIssue && !modelOverride) {
          return handleAnalyzeEmail(emailRowIndex, altModel, false);
        }

        setWipAnalyses((prev) => {
          const existing = prev[emailRowIndex];
          return {
            ...prev,
            [emailRowIndex]: {
              emailRowIndex,
              isAnalyzing: false,
              error: {
                message:
                  payload.error ??
                  `Email analysis failed with HTTP ${response.status}.`,
                code: payload.code,
                modelAttempted: payload.modelAttempted ?? modelToUse,
                alternativeFreeTierModel: altModel,
              },
              modelUsed: existing?.modelUsed ?? null,
              analyzedAtIso: existing?.analyzedAtIso ?? null,
              extraction: existing?.extraction ?? null,
              rawJsonText: existing?.rawJsonText ?? null,
              responseTemplates: existing?.responseTemplates ?? null,
              reconciliation: existing?.reconciliation ?? null,
              decision: existing?.decision ?? {
                status: 'Pending Review',
                note: '',
                emailResponse: '',
                decidedAtIso: null,
              },
            },
          };
        });
        return false;
      }

      const reconciliation = reconcileEmailWithPoLines(
        emailRecord,
        payload.extraction,
        workbookData.poLines,
      );

      setWipAnalyses((prev) => {
        const existing = prev[emailRowIndex];
        return {
          ...prev,
          [emailRowIndex]: {
            emailRowIndex,
            isAnalyzing: false,
            error: null,
            modelUsed: payload.modelUsed ?? modelToUse,
            analyzedAtIso: payload.analyzedAtIso ?? new Date().toISOString(),
            extraction: payload.extraction!,
            rawJsonText: payload.rawJsonText ?? null,
            responseTemplates: payload.responseTemplates ?? null,
            reconciliation,
            decision: existing?.decision ?? {
              status: 'Pending Review',
              note: '',
              emailResponse: '',
              decidedAtIso: null,
            },
          },
        };
      });

      const emailVendorLabel =
        emailRecord.vendor.raw ?? payload.extraction.vendor ?? `Email Row ${emailRowIndex}`;
      const matchedCount = reconciliation.poReconciliations.filter(
        (r) => r.existsInTracker,
      ).length;
      const openFallbackCount = reconciliation.poReconciliations.filter(
        (r) => r.matchSource === 'Open PO for Vendor (No PO Specified)',
      ).length;
      const contradictionCount = reconciliation.poReconciliations.reduce(
        (acc, r) => acc + r.contradictions.length,
        0,
      );

      const newEvents: ActivityEvent[] = [];
      if (contradictionCount > 0 || reconciliation.overallRisk !== 'Nominal') {
        newEvents.push(
          makeActivityEvent({
            type: 'Discrepancy detected',
            summary: `${reconciliation.overallRisk} risk on ${emailVendorLabel}`,
            detail:
              contradictionCount > 0
                ? `${contradictionCount} discrepancy note${contradictionCount === 1 ? '' : 's'} detected in email row ${emailRowIndex}.`
                : `Vendor update flagged ${reconciliation.overallRisk} during PO reconciliation.`,
            targetSection: 'vendor-wip',
            targetEmailRowIndex: emailRowIndex,
          }),
        );
      }
      if (matchedCount > 0) {
        newEvents.push(
          makeActivityEvent({
            type: 'PO matched',
            summary: `${matchedCount} PO reference${matchedCount === 1 ? '' : 's'} matched`,
            detail:
              openFallbackCount > 0
                ? `No PO specified in email; matched ${openFallbackCount} open PO(s) for ${emailVendorLabel}.`
                : `Matched extracted PO references from ${emailVendorLabel} against local PO Lines.`,
            targetSection: 'vendor-wip',
            targetEmailRowIndex: emailRowIndex,
          }),
        );
      }
      newEvents.push(
        makeActivityEvent({
          type: 'Email analysed',
          summary: `Analysed email from ${emailVendorLabel}`,
          detail: `${emailRecord.subject.raw ?? 'No subject'} · Model: ${payload.modelUsed ?? modelToUse}.`,
          targetSection: 'vendor-wip',
          targetEmailRowIndex: emailRowIndex,
        }),
      );
      appendActivities(newEvents);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error while reaching the analysis server.';
      setWipAnalyses((prev) => {
        const existing = prev[emailRowIndex];
        return {
          ...prev,
          [emailRowIndex]: {
            emailRowIndex,
            isAnalyzing: false,
            error: {
              message: msg,
              code: 'NETWORK_ERROR',
              modelAttempted: modelToUse,
              alternativeFreeTierModel:
                modelToUse === 'gemini-4-hydrogen'
                  ? 'gemini-3.5-flash-lite'
                  : 'gemini-4-hydrogen',
            },
            modelUsed: existing?.modelUsed ?? null,
            analyzedAtIso: existing?.analyzedAtIso ?? null,
            extraction: existing?.extraction ?? null,
            rawJsonText: existing?.rawJsonText ?? null,
            responseTemplates: existing?.responseTemplates ?? null,
            reconciliation: existing?.reconciliation ?? null,
            decision: existing?.decision ?? {
              status: 'Pending Review',
              note: '',
              emailResponse: '',
              decidedAtIso: null,
            },
          },
        };
      });
      return false;
    }
  };

  const handleCancelBatchAnalyze = () => {
    batchCancelRef.current = true;
  };

  const handleBatchAnalyzeEmails = async () => {
    if (!workbookData || isBatchAnalyzing) return;
    const pendingEmails = workbookData.vendorEmails.filter(
      (em) => !wipAnalyses[em.rowIndex]?.extraction,
    );
    if (pendingEmails.length === 0) return;

    batchCancelRef.current = false;
    setIsBatchAnalyzing(true);
    setBatchProgress({
      completed: 0,
      total: pendingEmails.length,
      currentVendor: pendingEmails[0]?.vendor.raw ?? null,
    });

    try {
      for (let i = 0; i < pendingEmails.length; i += 1) {
        if (batchCancelRef.current) break;
        const email = pendingEmails[i];
        setBatchProgress({
          completed: i,
          total: pendingEmails.length,
          currentVendor: email.vendor.raw ?? `Row ${email.rowIndex}`,
        });
        await handleAnalyzeEmail(email.rowIndex, undefined, true);
        setBatchProgress({
          completed: i + 1,
          total: pendingEmails.length,
          currentVendor: email.vendor.raw ?? `Row ${email.rowIndex}`,
        });
      }
    } finally {
      setIsBatchAnalyzing(false);
      setBatchProgress(null);
      batchCancelRef.current = false;
    }
  };

  const handleRecordDecision = (
    emailRowIndex: number,
    status: HumanDecisionStatus,
    note: string,
    emailResponse: string,
  ) => {
    setWipAnalyses((prev) => {
      const existing = prev[emailRowIndex];
      if (!existing) return prev;
      return {
        ...prev,
        [emailRowIndex]: {
          ...existing,
          decision: {
            status,
            note: note.trim(),
            emailResponse,
            decidedAtIso: new Date().toISOString(),
          },
        },
      };
    });
    const emailRecord = workbookData?.vendorEmails.find(
      (e) => e.rowIndex === emailRowIndex,
    );
    appendActivities([
      makeActivityEvent({
        type: 'Human review completed',
        summary: `Vendor review marked ${status}`,
        detail: `${emailRecord?.vendor.raw ?? `Email Row ${emailRowIndex}`}${note.trim() ? ` · "${note.trim()}"` : ''}`,
        targetSection: 'vendor-wip',
        targetEmailRowIndex: emailRowIndex,
      }),
    ]);
  };

  const handleRecordDqDecision = (
    exceptionKey: string,
    status: ExceptionReviewStatus,
    note: string,
  ) => {
    setDqReviewDecisions((prev) => ({
      ...prev,
      [exceptionKey]: {
        status,
        note: note.trim(),
        updatedAtIso: new Date().toISOString(),
      },
    }));
    const matchedEx = dqReport?.exceptions.find(
      (ex) => getExceptionStableKey(ex) === exceptionKey,
    );
    appendActivities([
      makeActivityEvent({
        type: 'Human review completed',
        summary: `Exception ${matchedEx?.id ?? ''} marked ${status}`.trim(),
        detail: matchedEx
          ? `${matchedEx.exceptionType} (${matchedEx.poNumber ?? matchedEx.sourceSheet})${note.trim() ? ` · "${note.trim()}"` : ''}`
          : note.trim() || 'Local data quality review decision saved.',
        targetSection: 'po-quality',
        targetExceptionKey: exceptionKey,
      }),
    ]);
  };

  const handleClearDqDecision = (exceptionKey: string) => {
    setDqReviewDecisions((prev) => {
      const next = {...prev};
      delete next[exceptionKey];
      return next;
    });
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activeSection={activeSection}
          workbookData={workbookData}
          onExportCsv={() => {
            if (workbookData) exportWorkbookPoLinesCsv(workbookData);
          }}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onJumpToControlTower={() => setActiveSection('control-tower')}
        />

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeSection === 'control-tower' && (
            <ControlTowerView
              workbookData={workbookData}
              dqReport={dqReport}
              dqAsOfDateIso={dqAsOfDateIso}
              asOfDateMode={asOfDateMode}
              customAsOfDateIso={customAsOfDateIso}
              onChangeAsOfDateMode={setAsOfDateMode}
              onChangeCustomAsOfDate={handleChangeCustomAsOfDate}
              wipAnalyses={wipAnalyses}
              dqReviewDecisions={dqReviewDecisions}
              activityLog={activityLog}
              parseError={parseError}
              isParsing={isParsing}
              onUploadFile={handleUploadFile}
              onClearWorkbook={handleClearWorkbook}
              onNavigateSection={setActiveSection}
              onOpenWipAlert={handleOpenWipAlert}
              onOpenQualityAlert={handleOpenQualityAlert}
              isBatchAnalyzing={isBatchAnalyzing}
              batchProgress={batchProgress}
              onBatchAnalyzeEmails={handleBatchAnalyzeEmails}
              onCancelBatchAnalyze={handleCancelBatchAnalyze}
            />
          )}

          {activeSection === 'vendor-wip' && (
            <VendorWipShell
              workbookData={workbookData}
              selectedModel={selectedModel}
              onChangeModel={setSelectedModel}
              wipAnalyses={wipAnalyses}
              onAnalyzeEmail={handleAnalyzeEmail}
              onRecordDecision={handleRecordDecision}
              onReturnToControlTower={() => setActiveSection('control-tower')}
              focusedEmailRowIndex={focusedEmailRowIndex}
              onClearFocusedEmail={() => setFocusedEmailRowIndex(null)}
              isBatchAnalyzing={isBatchAnalyzing}
              batchProgress={batchProgress}
              onBatchAnalyzeEmails={handleBatchAnalyzeEmails}
              onCancelBatchAnalyze={handleCancelBatchAnalyze}
            />
          )}

          {activeSection === 'po-quality' && (
            <PoQualityShell
              workbookData={workbookData}
              reportOverride={dqReport}
              asOfDateIso={dqAsOfDateIso}
              asOfDateMode={asOfDateMode}
              customAsOfDateIso={customAsOfDateIso}
              onChangeAsOfDateMode={setAsOfDateMode}
              onChangeCustomAsOfDate={handleChangeCustomAsOfDate}
              reviewDecisions={dqReviewDecisions}
              onRecordReviewDecision={handleRecordDqDecision}
              onClearReviewDecision={handleClearDqDecision}
              onReturnToControlTower={() => setActiveSection('control-tower')}
              focusedExceptionKey={focusedExceptionKey}
              onClearFocusedException={() => setFocusedExceptionKey(null)}
            />
          )}

          {(activeSection === 'allocation-workbench' ||
            activeSection === 'policy-assistant') && (
            <RoadmapPlaceholderView
              section={activeSection}
              onReturnToControlTower={() => setActiveSection('control-tower')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
