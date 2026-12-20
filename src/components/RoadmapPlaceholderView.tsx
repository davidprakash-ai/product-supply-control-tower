import {
  ArrowLeft,
  BookOpenCheck,
  GitBranch,
  Info,
  Lock,
  Search,
} from 'lucide-react';
import {COMPANY_NAME} from '../data/illustrativeData';

interface RoadmapPlaceholderViewProps {
  section: 'allocation-workbench' | 'policy-assistant';
  onReturnToControlTower: () => void;
}

const ROADMAP_SPECS = {
  'allocation-workbench': {
    title: 'Allocation Workbench',
    subtitle: 'Future Capability Preview · Non-Functional Mockup',
    icon: GitBranch,
    overview:
      `Planned workspace for ${COMPANY_NAME} supply planners to evaluate constrained factory allocations across regional distribution centers, balancing wholesale delivery windows, DTC safety stock, and ocean-versus-air freight trade-offs.`,
    plannedCapabilities: [
      {
        name: 'Channel Priority Weighting',
        detail:
          'Rank wholesale retail launch commitments against direct-to-consumer safety stock targets.',
      },
      {
        name: 'Split-Shipment Routing',
        detail:
          'Assign partial ex-factory lots reviewed in Mail Sync to priority distribution centers.',
      },
      {
        name: 'Mode Escalation Costing',
        detail:
          'Compare ocean versus air-freight landed cost exposure before approving expedited splits.',
      },
    ],
  },
  'policy-assistant': {
    title: 'Sourcing Policy Assistant',
    subtitle: 'Future Capability Preview · Non-Functional Mockup',
    icon: BookOpenCheck,
    overview:
      `Planned policy reference workspace for ${COMPANY_NAME} providing grounded lookup across purchasing SOPs, vendor chargeback rules, customs compliance requirements, and freight escalation sign-off thresholds.`,
    plannedCapabilities: [
      {
        name: 'Air-Freight Escalation Thresholds',
        detail:
          'Check VP and Director sign-off tiers based on FOB value at risk and launch window sensitivity.',
      },
      {
        name: 'Vendor Chargeback & Split Rules',
        detail:
          'Review tolerance windows for late ex-factory deliveries and unauthorized split shipments.',
      },
      {
        name: 'HTS & Origin Compliance Guidance',
        detail:
          'Reference standard tariff and origin documentation rules by apparel, footwear, and equipment category.',
      },
    ],
  },
} as const;

export function RoadmapPlaceholderView({
  section,
  onReturnToControlTower,
}: RoadmapPlaceholderViewProps) {
  const spec = ROADMAP_SPECS[section];
  const Icon = spec.icon;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-900">
          <Info className="h-4 w-4 shrink-0 text-amber-800 mt-0.5 sm:mt-0" aria-hidden="true" />
          <div>
            <span className="font-semibold">{spec.subtitle}</span>
            <span>
              {' '}
              — Not implemented in the current build. Controls shown below are disabled preview placeholders and are not connected to live data, AI, or a backend service.
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onReturnToControlTower}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-900 hover:text-teal-700 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Return to Snapshot</span>
        </button>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3 max-w-2xl">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">{spec.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {spec.overview}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 whitespace-nowrap shrink-0">
            <Lock className="h-3 w-3" aria-hidden="true" />
            <span>Future Capability</span>
          </span>
        </div>

        {/* Non-functional preview wireframe */}
        <div className="mt-6 rounded-md border border-dashed border-slate-300 bg-slate-50/80 p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <span className="text-xs font-semibold text-slate-700">
              Non-Functional Concept Preview
            </span>
            <span className="text-[11px] text-slate-500">
              Read-only illustration · Disabled
            </span>
          </div>

          {section === 'allocation-workbench' ? (
            <div className="mt-4 space-y-4 opacity-75">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="rounded border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Scenario Input</div>
                  <div className="mt-1.5 h-8 rounded border border-slate-200 bg-slate-100 px-2.5 flex items-center text-xs text-slate-400">
                    Select constrained PO (disabled)
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Channel Priority Mode</div>
                  <div className="mt-1.5 h-8 rounded border border-slate-200 bg-slate-100 px-2.5 flex items-center text-xs text-slate-400">
                    Wholesale / DTC Split (disabled)
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-white p-3">
                  <div className="text-[11px] text-slate-500">Freight Simulation</div>
                  <div className="mt-1.5 h-8 rounded border border-slate-200 bg-slate-100 px-2.5 flex items-center text-xs text-slate-400">
                    Compare Ocean vs. Air (disabled)
                  </div>
                </div>
              </div>
              <div className="rounded border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                No allocation engine or scenario data is connected in this release.
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3 opacity-75">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    disabled
                    value=""
                    placeholder="Ask a sourcing policy question (disabled in preview)..."
                    aria-label="Disabled sourcing policy search preview"
                    className="h-9 w-full rounded-md border border-slate-200 bg-slate-100 pl-9 pr-3 text-xs text-slate-400 cursor-not-allowed"
                  />
                </div>
                <button
                  type="button"
                  disabled
                  className="h-9 rounded-md bg-slate-200 px-4 text-xs font-medium text-slate-500 cursor-not-allowed whitespace-nowrap shrink-0"
                >
                  Search Policy
                </button>
              </div>
              <div className="rounded border border-slate-200 bg-white p-4 text-center text-xs text-slate-500">
                No SOP document repository or policy retrieval index is connected in this release.
              </div>
            </div>
          )}
        </div>

        <div className="mt-6 pt-6 border-t border-slate-200">
          <h3 className="text-xs font-semibold text-slate-500">
            Planned Operational Scope
          </h3>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4">
            {spec.plannedCapabilities.map((cap) => (
              <div
                key={cap.name}
                className="rounded-md border border-slate-200 bg-slate-50 p-4"
              >
                <div className="text-sm font-semibold text-slate-900">
                  {cap.name}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {cap.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
