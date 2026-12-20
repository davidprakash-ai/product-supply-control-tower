import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {useRef, useState, type DragEvent} from 'react';
import type {ParsedWorkbookData} from '../types/supply';

interface WorkbookUploadPanelProps {
  workbookData: ParsedWorkbookData | null;
  parseError: string | null;
  isParsing: boolean;
  onUploadFile: (file: File) => void;
  onClearWorkbook: () => void;
}

export function WorkbookUploadPanel({
  workbookData,
  parseError,
  isParsing,
  onUploadFile,
  onClearWorkbook,
}: WorkbookUploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragActive, setIsDragActive] = useState(false);

  const handleFileSelection = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onUploadFile(files[0]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragActive(false);
    handleFileSelection(e.dataTransfer.files);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragActive) setIsDragActive(true);
  };

  const handleDragLeave = () => {
    setIsDragActive(false);
  };

  return (
    <section
      aria-label="Excel workbook ingestion"
      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <FileSpreadsheet
            className="h-4 w-4 text-teal-900 shrink-0 mt-0.5 sm:mt-0"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Workbook Ingestion
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload <span className="font-medium text-slate-700">Summit Outdoor Group Data Pack.xlsx</span> to parse all worksheets locally in browser state.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            className="hidden"
            onChange={(e) => {
              handleFileSelection(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isParsing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-teal-900 px-3 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{workbookData ? 'Upload Another Workbook' : 'Upload workbook'}</span>
          </button>

          {workbookData && (
            <button
              type="button"
              onClick={onClearWorkbook}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {!workbookData && (
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`m-4 rounded-md border border-dashed px-6 py-8 text-center cursor-pointer transition-colors ${
            isDragActive
              ? 'border-teal-700 bg-teal-50/50'
              : 'border-slate-300 bg-slate-50 hover:bg-slate-100/60'
          }`}
        >
          <Upload className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <div className="mt-2 text-sm font-medium text-slate-900">
            {isParsing
              ? 'Parsing workbook worksheets...'
              : 'Drop "Summit Outdoor Group Data Pack.xlsx" here or click to upload'}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Required worksheets: PO Lines · Vendor Master · Vendor Emails
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            Actual Ex-Factory is required only when Status is Shipped · Air Freight Cost (USD) is required only when Ship Mode is Air
          </p>
        </div>
      )}

      {parseError && (
        <div className="mx-4 my-3 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-semibold">Workbook Parse Error: </span>
            <span>{parseError}</span>
          </div>
        </div>
      )}

      {workbookData && (
        <div className="p-4 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {workbookData.validation.isValid ? (
                <CheckCircle2
                  className="h-4 w-4 text-emerald-700 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="h-4 w-4 text-amber-700 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span className="font-medium text-slate-900 truncate">
                {workbookData.fileName}
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-500 whitespace-nowrap shrink-0">
                Loaded in browser state
              </span>
            </div>
            <div className="text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {workbookData.validation.isValid
                ? 'All 3 required worksheets & schemas verified'
                : 'Schema validation issues detected'}
            </div>
          </div>

          {!workbookData.validation.isValid && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Missing Required Worksheets or Columns</span>
              </div>
              {workbookData.validation.missingSheets.length > 0 && (
                <div>
                  <span className="font-medium">Missing worksheets: </span>
                  <span className="font-mono">
                    {workbookData.validation.missingSheets.join(', ')}
                  </span>
                </div>
              )}
              {Object.entries(workbookData.validation.missingColumnsBySheet).map(
                ([sheetName, cols]) => (
                  <div key={sheetName}>
                    <span className="font-medium">{sheetName} missing columns: </span>
                    <span className="font-mono">{cols.join(', ')}</span>
                  </div>
                ),
              )}
            </div>
          )}

          {workbookData.validation.warnings.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle
                className="h-4 w-4 shrink-0 mt-0.5 text-amber-700"
                aria-hidden="true"
              />
              <div className="space-y-0.5">
                {workbookData.validation.warnings.map((warn, idx) => (
                  <div key={idx}>{warn}</div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {workbookData.sheetSummaries.map((sheet) => (
              <div
                key={sheet.name}
                className={`rounded-md border px-3 py-2.5 ${
                  !sheet.found || sheet.missingColumns.length > 0
                    ? 'border-red-200 bg-red-50/40'
                    : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {sheet.name}
                  </span>
                  <span
                    className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      !sheet.found
                        ? 'text-red-700'
                        : sheet.missingColumns.length > 0
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                    }`}
                  >
                    {!sheet.found
                      ? 'Missing'
                      : sheet.missingColumns.length > 0
                        ? `${sheet.missingColumns.length} col missing`
                        : 'Verified'}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {sheet.rowCount.toLocaleString('en-US')} rows
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {sheet.headers.length} cols
                  </span>
                </div>
              </div>
            ))}
          </div>

          <p className="text-[11px] text-slate-500">
            Active PO Lines rules: <span className="font-mono">Actual Ex-Factory</span> is required only when <span className="font-mono">Status</span> is <span className="font-medium text-slate-700">Shipped</span> · <span className="font-mono">Air Freight Cost (USD)</span> is required only when <span className="font-mono">Ship Mode</span> is <span className="font-medium text-slate-700">Air</span>.
          </p>
        </div>
      )}
    </section>
  );
}
