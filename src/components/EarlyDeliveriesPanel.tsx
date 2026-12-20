import {ChevronDown, Clock, TrendingDown} from 'lucide-react';
import {useMemo, useState} from 'react';
import type {PoLineRecord} from '../types/supply';
import {formatUsd} from '../utils/formatters';
import {diffIsoCalendarDays} from '../utils/wipReconciliation';

interface EarlyDeliveriesPanelProps {
  poLines: PoLineRecord[];
}

interface EarlyDeliveryRow {
  rowIndex: number;
  poNumber: string;
  vendor: string;
  category: string;
  factoryCountry: string;
  destination: string;
  orderQty: number;
  fobUsdUnit: number;
  fobValue: number;
  dutyRateRaw: string | number | boolean | null;
  dutyRateNumeric: number | null;
  actualIso: string;
  daysEarly: number;
}

function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatDutyRateCell(
  raw: string | number | boolean | null,
  numeric: number | null,
): {text: string; isSuspicious: boolean} {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return {text: '—', isSuspicious: false};
  }
  if (numeric === null || !Number.isFinite(numeric)) {
    return {text: String(raw), isSuspicious: false};
  }
  if (numeric > 1.0 || numeric < 0) {
    // Preserve suspicious duty rates without dividing by 100
    return {text: `${String(raw)} (suspect)`, isSuspicious: true};
  }
  return {text: `${(numeric * 100).toFixed(1)}%`, isSuspicious: false};
}

export function EarlyDeliveriesPanel({poLines}: EarlyDeliveriesPanelProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [destinationFilter, setDestinationFilter] = useState<string>('All');

  // Identify shipped rows with usable planned & actual dates, keeping date anomalies out of KPI math.
  const {allShippedRows, allEarlyRows, excludedAnomalousCount} = useMemo(() => {
    const shipped: PoLineRecord[] = [];
    const early: EarlyDeliveryRow[] = [];
    let excludedAnomalous = 0;

    for (const row of poLines) {
      const hasDates =
        Boolean(row.actualExFactory.isoDate) &&
        Boolean(row.plannedExFactory.isoDate) &&
        !row.actualExFactory.isSuspicious &&
        !row.plannedExFactory.isSuspicious;
      if (!hasDates) continue;

      shipped.push(row);

      const daysEarly = diffIsoCalendarDays(
        row.actualExFactory.isoDate,
        row.plannedExFactory.isoDate,
      );
      if (daysEarly === null || daysEarly <= 0) continue;

      // Exclude chronologically impossible records (Actual < PO Date) from early delivery stats.
      const beforePoDate =
        row.poDate.isoDate && !row.poDate.isSuspicious
          ? (diffIsoCalendarDays(
              row.poDate.isoDate,
              row.actualExFactory.isoDate,
            ) ?? 0) < 0
          : false;

      if (beforePoDate) {
        excludedAnomalous += 1;
        continue;
      }

      const orderQty = row.orderQty.numericValue ?? 0;
      const fobUsdUnit = row.fobUsdUnit.numericValue ?? 0;
      early.push({
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw ?? `Row ${row.rowIndex}`,
        vendor: row.vendor.raw ?? '—',
        category: row.category.raw ?? 'Uncategorized',
        factoryCountry: row.factoryCountry.raw ?? 'Unknown',
        destination: row.destination.raw ?? 'Unknown',
        orderQty,
        fobUsdUnit,
        fobValue: orderQty * fobUsdUnit,
        dutyRateRaw: row.originalValues['Duty Rate'] ?? null,
        dutyRateNumeric: row.dutyRate.numericValue,
        actualIso: row.actualExFactory.isoDate!,
        daysEarly,
      });
    }

    early.sort((a, b) => b.actualIso.localeCompare(a.actualIso));
    return {
      allShippedRows: shipped,
      allEarlyRows: early,
      excludedAnomalousCount: excludedAnomalous,
    };
  }, [poLines]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const r of allShippedRows) {
      if (r.category.raw) set.add(r.category.raw);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allShippedRows]);

  const destinations = useMemo(() => {
    const set = new Set<string>();
    for (const r of allShippedRows) {
      if (r.destination.raw) set.add(r.destination.raw);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allShippedRows]);

  const {filteredShippedCount, filteredEarlyRows} = useMemo(() => {
    const shippedCount = allShippedRows.filter((row) => {
      if (categoryFilter !== 'All' && row.category.raw !== categoryFilter) {
        return false;
      }
      if (
        destinationFilter !== 'All' &&
        row.destination.raw !== destinationFilter
      ) {
        return false;
      }
      return true;
    }).length;

    const early = allEarlyRows.filter((row) => {
      if (categoryFilter !== 'All' && row.category !== categoryFilter) {
        return false;
      }
      if (
        destinationFilter !== 'All' &&
        row.destination !== destinationFilter
      ) {
        return false;
      }
      return true;
    });

    return {filteredShippedCount: shippedCount, filteredEarlyRows: early};
  }, [allShippedRows, allEarlyRows, categoryFilter, destinationFilter]);

  const kpis = useMemo(() => {
    const earlyCount = filteredEarlyRows.length;
    const ratePct =
      filteredShippedCount > 0 ? (earlyCount / filteredShippedCount) * 100 : 0;
    const avgDaysEarly =
      earlyCount > 0
        ? filteredEarlyRows.reduce((sum, r) => sum + r.daysEarly, 0) / earlyCount
        : 0;
    const totalQty = filteredEarlyRows.reduce((sum, r) => sum + r.orderQty, 0);
    const totalFobValue = filteredEarlyRows.reduce(
      (sum, r) => sum + r.fobValue,
      0,
    );
    return {earlyCount, ratePct, avgDaysEarly, totalQty, totalFobValue};
  }, [filteredEarlyRows, filteredShippedCount]);

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of filteredEarlyRows) {
      counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, count]) => ({
        label,
        count,
        pct:
          filteredEarlyRows.length > 0
            ? (count / filteredEarlyRows.length) * 100
            : 0,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [filteredEarlyRows]);

  const corridorBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of filteredEarlyRows) {
      const route = `${r.factoryCountry} → ${r.destination}`;
      counts.set(route, (counts.get(route) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([label, count]) => ({
        label,
        count,
        pct:
          filteredEarlyRows.length > 0
            ? (count / filteredEarlyRows.length) * 100
            : 0,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .slice(0, 5);
  }, [filteredEarlyRows]);

  const topFiveRecent = filteredEarlyRows.slice(0, 5);
  const maxCategoryCount = categoryBreakdown[0]?.count ?? 1;
  const maxCorridorCount = corridorBreakdown[0]?.count ?? 1;

  return (
    <section
      aria-label="Early Vendor Deliveries tracking"
      className="rounded-lg border border-slate-200 bg-white overflow-hidden"
    >
      {/* Collapsed Header Bar (Always Visible) */}
      <button
        type="button"
        onClick={() => setIsExpanded((v) => !v)}
        aria-expanded={isExpanded}
        aria-controls="early-deliveries-content"
        className="w-full flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50/80 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-800"
      >
        <div className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">
                Early Vendor Deliveries
              </span>
              <span className="text-[11px] text-slate-500 font-mono tabular-nums whitespace-nowrap">
                {kpis.earlyCount} / {filteredShippedCount} shipped
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-x-5 gap-y-2 lg:ml-auto">
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] text-slate-500">Rate</span>
            <span className="text-xs font-semibold font-mono text-emerald-800 tabular-nums">
              {kpis.ratePct.toFixed(1)}%
            </span>
          </div>
          <div
            className="hidden sm:block h-3.5 w-px bg-slate-200"
            aria-hidden="true"
          />
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] text-slate-500">Avg. Days Early</span>
            <span className="text-xs font-semibold font-mono text-slate-900 tabular-nums">
              {kpis.avgDaysEarly.toFixed(1)}d
            </span>
          </div>
          <div
            className="hidden sm:block h-3.5 w-px bg-slate-200"
            aria-hidden="true"
          />
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] text-slate-500">Early Qty</span>
            <span className="text-xs font-semibold font-mono text-slate-900 tabular-nums">
              {kpis.totalQty.toLocaleString('en-US')} units
            </span>
          </div>
          <div
            className="hidden sm:block h-3.5 w-px bg-slate-200"
            aria-hidden="true"
          />
          <div className="flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] text-slate-500">FOB Value</span>
            <span className="text-xs font-semibold font-mono text-slate-900 tabular-nums">
              {formatCompactUsd(kpis.totalFobValue)}
            </span>
          </div>
          <span
            className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 shrink-0 ml-1"
            aria-hidden="true"
          >
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-200 ${
                isExpanded ? 'rotate-180' : ''
              }`}
            />
          </span>
        </div>
      </button>

      {/* Smoothly Expanded Content */}
      <div
        id="early-deliveries-content"
        className={`grid transition-[grid-template-rows] duration-200 ease-out ${
          isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
        }`}
      >
        <div className="overflow-hidden">
          <div className="border-t border-slate-200 p-4 space-y-4 bg-slate-50/40">
            {/* Disclosure + Filter Dropdowns */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2 text-[11px] text-slate-600">
                <Clock
                  className="h-3.5 w-3.5 shrink-0 text-slate-400 mt-0.5 sm:mt-0"
                  aria-hidden="true"
                />
                <span>
                  Compares valid Actual vs Planned Ex-Factory dates on shipped orders.
                  {excludedAnomalousCount > 0 && (
                    <span className="text-amber-800 font-medium">
                      {' '}
                      Excludes {excludedAnomalousCount} row(s) where Actual Ex-Factory precedes PO Date (flagged below).
                    </span>
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Filter early deliveries by category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  <option value="All">All Categories</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter early deliveries by destination"
                  value={destinationFilter}
                  onChange={(e) => setDestinationFilter(e.target.value)}
                  className="h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-teal-800"
                >
                  <option value="All">All Destinations</option>
                  {destinations.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 1. 4-Column KPI Summary Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Early Delivery Rate
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono text-emerald-800 tabular-nums">
                  {kpis.ratePct.toFixed(1)}%
                </div>
                <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  {kpis.earlyCount} of {filteredShippedCount} shipped orders
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Avg. Days Early
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {kpis.avgDaysEarly.toFixed(1)}d
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Mean lead time saved
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Total Early Order Qty
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {kpis.totalQty.toLocaleString('en-US')}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Units shipped ahead of plan
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <div className="text-xs font-medium text-slate-500">
                  Early Shipment FOB Value
                </div>
                <div className="mt-1.5 text-2xl font-semibold font-mono text-slate-900 tabular-nums">
                  {formatCompactUsd(kpis.totalFobValue)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  Order Qty × FOB (USD)
                </div>
              </div>
            </div>

            {/* 2. Breakdown Strip: By Category & Top Corridors */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <h3 className="text-xs font-semibold text-slate-900 mb-2.5">
                  By Category
                </h3>
                {categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No early deliveries match the selected filters.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {categoryBreakdown.map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-700 font-medium truncate pr-2">
                            {item.label}
                          </span>
                          <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                            {item.count} ({item.pct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-teal-800"
                            style={{
                              width: `${Math.max(4, (item.count / maxCategoryCount) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-3.5">
                <h3 className="text-xs font-semibold text-slate-900 mb-2.5">
                  Top Corridors (Factory Country → Destination)
                </h3>
                {corridorBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No early deliveries match the selected filters.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {corridorBreakdown.map((item) => (
                      <div key={item.label} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-700 font-medium truncate pr-2">
                            {item.label}
                          </span>
                          <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                            {item.count} ({item.pct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{
                              width: `${Math.max(4, (item.count / maxCorridorCount) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* 3. Recent Early Deliveries Table (Top 5 Rows) */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
                <h3 className="text-xs font-semibold text-slate-900">
                  Recent Early Deliveries (Top 5)
                </h3>
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Showing {topFiveRecent.length} of {filteredEarlyRows.length}
                </span>
              </div>

              {topFiveRecent.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500">
                  No early deliveries match the selected Category / Destination filters.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                        <th className="py-2 pl-3.5 pr-3 whitespace-nowrap">Vendor</th>
                        <th className="py-2 pr-3 whitespace-nowrap">Category</th>
                        <th className="py-2 pr-3 whitespace-nowrap">Factory Country</th>
                        <th className="py-2 pr-3 whitespace-nowrap">Destination</th>
                        <th className="py-2 pr-3 text-right whitespace-nowrap">Order Qty</th>
                        <th className="py-2 pr-3 text-right whitespace-nowrap">FOB (USD/unit)</th>
                        <th className="py-2 pr-3 text-right whitespace-nowrap">Duty Rate (%)</th>
                        <th className="py-2 pl-2 pr-3.5 text-right whitespace-nowrap">Days Early</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {topFiveRecent.map((row) => {
                        const duty = formatDutyRateCell(
                          row.dutyRateRaw,
                          row.dutyRateNumeric,
                        );
                        return (
                          <tr
                            key={row.rowIndex}
                            className="hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="py-2 pl-3.5 pr-3 font-medium text-slate-900 whitespace-nowrap">
                              {row.vendor}
                            </td>
                            <td className="py-2 pr-3 text-slate-700 whitespace-nowrap">
                              {row.category}
                            </td>
                            <td className="py-2 pr-3 text-slate-700 whitespace-nowrap">
                              {row.factoryCountry}
                            </td>
                            <td className="py-2 pr-3 text-slate-700 whitespace-nowrap">
                              {row.destination}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                              {row.orderQty.toLocaleString('en-US')}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap">
                              {formatUsd(row.fobUsdUnit)}
                            </td>
                            <td
                              className={`py-2 pr-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                duty.isSuspicious
                                  ? 'text-amber-800 font-semibold'
                                  : 'text-slate-700'
                              }`}
                            >
                              {duty.text}
                            </td>
                            <td className="py-2 pl-2 pr-3.5 text-right font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                              {row.daysEarly}d
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
