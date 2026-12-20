import {Calendar, RotateCcw} from 'lucide-react';
import {
  DEFAULT_DEMO_AS_OF_DATE_ISO,
  getTodayIsoDate,
} from '../utils/poDataQuality';

export type AsOfDateMode = 'custom' | 'current';

interface AsOfDateControlProps {
  mode: AsOfDateMode;
  customDateIso: string;
  onChangeMode: (mode: AsOfDateMode) => void;
  onChangeCustomDate: (isoDate: string) => void;
  inputId: string;
}

export function AsOfDateControl({
  mode,
  customDateIso,
  onChangeMode,
  onChangeCustomDate,
  inputId,
}: AsOfDateControlProps) {
  const effectiveDateIso =
    mode === 'current' ? getTodayIsoDate() : customDateIso;
  const isCustomDefault =
    mode === 'custom' && customDateIso === DEFAULT_DEMO_AS_OF_DATE_ISO;

  return (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      <label
        htmlFor={inputId}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap"
      >
        <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        <span>As-of date:</span>
      </label>

      <div
        role="group"
        aria-label="As-of date mode"
        className="inline-flex h-8 rounded-md border border-slate-200 bg-slate-100 p-0.5"
      >
        <button
          type="button"
          onClick={() => onChangeMode('custom')}
          aria-pressed={mode === 'custom'}
          className={`rounded px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-800 ${
            mode === 'custom'
              ? 'bg-white text-teal-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Custom
        </button>
        <button
          type="button"
          onClick={() => onChangeMode('current')}
          aria-pressed={mode === 'current'}
          className={`rounded px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-800 ${
            mode === 'current'
              ? 'bg-white text-teal-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Current
        </button>
      </div>

      <input
        id={inputId}
        type="date"
        value={effectiveDateIso}
        disabled={mode === 'current'}
        onChange={(e) => {
          if (e.target.value) onChangeCustomDate(e.target.value);
        }}
        title={
          mode === 'current'
            ? 'Using current system date. Switch to Custom to edit.'
            : 'Custom reference date for overdue and stale-capacity checks.'
        }
        className="h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-mono text-slate-800 focus:bg-white disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-teal-800"
      />

      {!isCustomDefault && (
        <button
          type="button"
          onClick={() => {
            onChangeMode('custom');
            onChangeCustomDate(DEFAULT_DEMO_AS_OF_DATE_ISO);
          }}
          title="Reset to demo dataset date (30 Nov 2026)"
          className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-800"
        >
          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>30 Nov 2026</span>
        </button>
      )}
    </div>
  );
}
