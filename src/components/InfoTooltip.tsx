import {Info} from 'lucide-react';
import {useId, useState} from 'react';

interface InfoTooltipProps {
  text: string;
  label?: string;
  align?: 'left' | 'right' | 'center';
}

export function InfoTooltip({
  text,
  label = 'More information',
  align = 'center',
}: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  const positionClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? tooltipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 hover:text-teal-800 focus-visible:outline-2 focus-visible:outline-teal-800"
      >
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none absolute bottom-full z-40 mb-1.5 w-60 rounded-md border border-slate-200 bg-slate-900 px-2.5 py-2 text-[11px] font-normal leading-relaxed text-white shadow-sm ${positionClass}`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
