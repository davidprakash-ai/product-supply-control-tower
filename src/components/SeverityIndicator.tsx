import {AlertCircle, AlertOctagon, CheckCircle2} from 'lucide-react';
import type {SeverityLevel} from '../types/supply';

interface SeverityIndicatorProps {
  severity: SeverityLevel;
}

export function SeverityIndicator({severity}: SeverityIndicatorProps) {
  if (severity === 'Critical') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-red-50 text-red-700 border border-red-200 whitespace-nowrap shrink-0">
        <AlertOctagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Critical</span>
      </span>
    );
  }

  if (severity === 'Warning') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap shrink-0">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Warning</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap shrink-0">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Nominal</span>
    </span>
  );
}
