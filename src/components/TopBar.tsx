import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Menu,
} from 'lucide-react';
import type {NavSection, ParsedWorkbookData} from '../types/supply';

interface TopBarProps {
  activeSection: NavSection;
  workbookData: ParsedWorkbookData | null;
  onExportCsv: () => void;
  onOpenMobileMenu: () => void;
  onJumpToControlTower: () => void;
}

const SECTION_META: Record<NavSection, {breadcrumb: string; title: string}> = {
  'control-tower': {
    breadcrumb: 'Operations',
    title: 'Snapshot',
  },
  'vendor-wip': {
    breadcrumb: 'Operations',
    title: 'Mail Sync',
  },
  'po-quality': {
    breadcrumb: 'Operations',
    title: 'PO Fix',
  },
  'allocation-workbench': {
    breadcrumb: 'Roadmap Preview',
    title: 'Allocation Workbench',
  },
  'policy-assistant': {
    breadcrumb: 'Roadmap Preview',
    title: 'Sourcing Policy Assistant',
  },
};

export function TopBar({
  activeSection,
  workbookData,
  onExportCsv,
  onOpenMobileMenu,
  onJumpToControlTower,
}: TopBarProps) {
  const meta = SECTION_META[activeSection];

  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-4 bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden inline-flex items-center justify-center rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-teal-800"
          aria-label="Open navigation menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
            {meta.breadcrumb}
          </span>
          <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
            /
          </span>
          <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
            {meta.title}
          </h1>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Data-loaded indicator in application header */}
        {workbookData ? (
          <button
            type="button"
            onClick={onJumpToControlTower}
            title={`Loaded workbook: ${workbookData.fileName}`}
            className={`hidden md:inline-flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              workbookData.validation.isValid
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70'
                : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70'
            }`}
          >
            {workbookData.validation.isValid ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="max-w-[200px] truncate">{workbookData.fileName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {workbookData.metrics.poRowCount} PO rows
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onJumpToControlTower}
            className="hidden md:inline-flex h-9 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span>No workbook loaded</span>
          </button>
        )}

        <button
          type="button"
          disabled={!workbookData || workbookData.poLines.length === 0}
          onClick={onExportCsv}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-teal-900 px-3.5 text-xs sm:text-sm font-medium text-white hover:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-teal-800"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Export Snapshot</span>
          <span className="sm:hidden">Export</span>
        </button>
      </div>
    </header>
  );
}
