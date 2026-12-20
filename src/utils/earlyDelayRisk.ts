import type {
  EarlyDelayHorizon,
  EarlyDelayRiskItem,
  EarlyDelaySignal,
  EmailWipAnalysisState,
  ParsedWorkbookData,
  PoLineRecord,
  SeverityLevel,
  VendorEmailRecord,
  VendorMasterRecord,
} from '../types/supply';
import {compareVendorIdentity, diffIsoCalendarDays} from './wipReconciliation';
import {isAirShipMode} from './workbookParser';

export interface VendorEarlyProfile {
  vendorMaster: VendorMasterRecord | null;
  bookedLoadFraction: number | null;
  onTimeRateFraction: number | null;
  monthlyCapacityUnits: number | null;
  capacityStaleDays: number | null;
  openQtyByMonth: Map<string, number>;
  slippingOpenPoCount: number;
  priorAirCount: number;
  matchingEmails: VendorEmailRecord[];
  analyzedEmailCount: number;
  highestEmailRisk: SeverityLevel | null;
  primaryEmailRowIndex: number | null;
}

function normalizeFraction(
  raw: string | number | boolean | null,
  numeric: number | null,
): number | null {
  if (numeric === null || !Number.isFinite(numeric)) return null;
  const isPct = typeof raw === 'string' && raw.includes('%');
  const frac = isPct ? numeric / 100 : numeric;
  if (frac < 0 || frac > 1.5) return null;
  return frac;
}

function findMatchingVendorMaster(
  vendorRaw: string | null,
  vendorMaster: VendorMasterRecord[],
): VendorMasterRecord | null {
  if (!vendorRaw || !vendorRaw.trim()) return null;
  let partial: VendorMasterRecord | null = null;
  for (const vm of vendorMaster) {
    if (!vm.vendor.raw) continue;
    const match = compareVendorIdentity(vendorRaw, vm.vendor.raw);
    if (match === 'Exact Match') return vm;
    if (match === 'Partial Match' && !partial) partial = vm;
  }
  return partial;
}

const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  Critical: 3,
  Warning: 2,
  Nominal: 1,
};

export function buildVendorEarlyProfiles(
  poLines: PoLineRecord[],
  vendorMaster: VendorMasterRecord[],
  vendorEmails: VendorEmailRecord[],
  wipAnalyses: Record<number, EmailWipAnalysisState>,
  asOfDateIso: string,
): Map<string, VendorEarlyProfile> {
  const profiles = new Map<string, VendorEarlyProfile>();

  const getKey = (raw: string | null): string =>
    (raw ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

  const ensureProfile = (vendorRaw: string | null): VendorEarlyProfile => {
    const key = getKey(vendorRaw);
    const existing = profiles.get(key);
    if (existing) return existing;

    const vm = findMatchingVendorMaster(vendorRaw, vendorMaster);
    const bookedLoadFraction = vm
      ? normalizeFraction(
          vm.bookedLoadNextSeason.raw,
          vm.bookedLoadNextSeason.numericValue,
        )
      : null;
    const onTimeRateFraction = vm
      ? normalizeFraction(
          vm.onTimeRateLast12Months.raw,
          vm.onTimeRateLast12Months.numericValue,
        )
      : null;
    const monthlyCapacityUnits = vm?.monthlyCapacityUnits.numericValue ?? null;
    const capacityStaleDays =
      vm?.capacityLastUpdated.isoDate && !vm.capacityLastUpdated.isSuspicious
        ? diffIsoCalendarDays(vm.capacityLastUpdated.isoDate, asOfDateIso)
        : null;

    const matchingEmails = vendorEmails.filter((em) => {
      if (!vendorRaw || !em.vendor.raw) return false;
      const status = compareVendorIdentity(vendorRaw, em.vendor.raw);
      return status === 'Exact Match' || status === 'Partial Match';
    });

    let analyzedEmailCount = 0;
    let highestEmailRisk: SeverityLevel | null = null;
    for (const em of matchingEmails) {
      const analysis = wipAnalyses[em.rowIndex];
      if (analysis?.extraction) {
        analyzedEmailCount += 1;
      }
      const risk = analysis?.reconciliation?.overallRisk;
      if (
        risk &&
        (!highestEmailRisk || SEVERITY_ORDER[risk] > SEVERITY_ORDER[highestEmailRisk])
      ) {
        highestEmailRisk = risk;
      }
    }

    const profile: VendorEarlyProfile = {
      vendorMaster: vm,
      bookedLoadFraction,
      onTimeRateFraction,
      monthlyCapacityUnits,
      capacityStaleDays,
      openQtyByMonth: new Map<string, number>(),
      slippingOpenPoCount: 0,
      priorAirCount: 0,
      matchingEmails,
      analyzedEmailCount,
      highestEmailRisk,
      primaryEmailRowIndex: matchingEmails[0]?.rowIndex ?? null,
    };
    profiles.set(key, profile);
    return profile;
  };

  for (const row of poLines) {
    if (!row.vendor.raw) continue;
    const profile = ensureProfile(row.vendor.raw);

    if (isAirShipMode(row.shipMode.normalized)) {
      profile.priorAirCount += 1;
    }

    if (row.statusCategory === 'open') {
      const plannedIso = !row.plannedExFactory.isSuspicious
        ? row.plannedExFactory.isoDate
        : null;
      const latestIso = !row.latestVendorExFactory.isSuspicious
        ? row.latestVendorExFactory.isoDate
        : null;
      const qty = row.orderQty.numericValue ?? 0;
      if (plannedIso && qty > 0) {
        const monthKey = plannedIso.slice(0, 7);
        profile.openQtyByMonth.set(
          monthKey,
          (profile.openQtyByMonth.get(monthKey) ?? 0) + qty,
        );
      }
      if (plannedIso && latestIso) {
        const slip = diffIsoCalendarDays(plannedIso, latestIso);
        if (slip !== null && slip > 0) {
          profile.slippingOpenPoCount += 1;
        }
      }
    }
  }

  return profiles;
}

export function assessOpenPoEarlyDelayRisks(
  workbookData: ParsedWorkbookData,
  asOfDateIso: string,
  wipAnalyses: Record<number, EmailWipAnalysisState>,
  horizon: EarlyDelayHorizon = '30d',
): EarlyDelayRiskItem[] {
  const {poLines, vendorMaster, vendorEmails} = workbookData;

  const profiles = buildVendorEarlyProfiles(
    poLines,
    vendorMaster,
    vendorEmails,
    wipAnalyses,
    asOfDateIso,
  );

  // Track styles that previously required Air freight expedite
  const airStyles = new Set<string>();
  const slippingStyles = new Set<string>();
  for (const row of poLines) {
    const styleKey = row.style.normalized.trim().toLowerCase();
    if (!styleKey) continue;
    if (isAirShipMode(row.shipMode.normalized)) {
      airStyles.add(styleKey);
    }
    if (
      row.statusCategory === 'open' &&
      !row.plannedExFactory.isSuspicious &&
      row.plannedExFactory.isoDate &&
      !row.latestVendorExFactory.isSuspicious &&
      row.latestVendorExFactory.isoDate
    ) {
      const slip = diffIsoCalendarDays(
        row.plannedExFactory.isoDate,
        row.latestVendorExFactory.isoDate,
      );
      if (slip !== null && slip > 0) {
        slippingStyles.add(styleKey);
      }
    }
  }

  // Also map PO number -> analyzed Mail Sync risk
  const poMailRiskMap = new Map<
    string,
    {risk: SeverityLevel; emailRowIndex: number}
  >();
  for (const analysis of Object.values(wipAnalyses)) {
    if (!analysis.reconciliation) continue;
    for (const rec of analysis.reconciliation.poReconciliations) {
      const poKey = rec.extractedPoNumber.trim().toUpperCase();
      if (!poKey) continue;
      const existing = poMailRiskMap.get(poKey);
      if (
        !existing ||
        SEVERITY_ORDER[rec.riskLevel] > SEVERITY_ORDER[existing.risk]
      ) {
        poMailRiskMap.set(poKey, {
          risk: rec.riskLevel,
          emailRowIndex: analysis.emailRowIndex,
        });
      }
    }
  }

  const items: EarlyDelayRiskItem[] = [];

  for (const row of poLines) {
    if (row.statusCategory !== 'open') continue;
    const plannedIso = !row.plannedExFactory.isSuspicious
      ? row.plannedExFactory.isoDate
      : null;
    if (!plannedIso) continue;

    const daysUntilPlanned = diffIsoCalendarDays(asOfDateIso, plannedIso);
    if (daysUntilPlanned === null) continue;

    if (horizon === '14d' && (daysUntilPlanned < 0 || daysUntilPlanned > 14)) {
      continue;
    }
    if (horizon === '30d' && (daysUntilPlanned < 0 || daysUntilPlanned > 30)) {
      continue;
    }

    const poIso = !row.poDate.isSuspicious ? row.poDate.isoDate : null;
    const latestIso = !row.latestVendorExFactory.isSuspicious
      ? row.latestVendorExFactory.isoDate
      : null;

    const plannedWindowDays =
      poIso !== null ? diffIsoCalendarDays(poIso, plannedIso) : null;
    const quotedLeadTimeDays = row.quotedLeadTimeDays.numericValue;
    const trackerSlipDays =
      latestIso !== null ? diffIsoCalendarDays(plannedIso, latestIso) : null;

    const vendorKey = (row.vendor.raw ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    const profile = profiles.get(vendorKey);

    const signals: EarlyDelaySignal[] = [];

    // 1. Overdue or imminent due window
    if (daysUntilPlanned < 0) {
      signals.push({
        code: 'OVERDUE',
        label: `Overdue ${Math.abs(daysUntilPlanned)}d`,
        detail: `Planned Ex-Factory (${plannedIso}) is ${Math.abs(daysUntilPlanned)} day(s) past ${asOfDateIso}.`,
        points: Math.abs(daysUntilPlanned) >= 14 ? 35 : 25,
        severity: Math.abs(daysUntilPlanned) >= 14 ? 'Critical' : 'Warning',
      });
    } else if (daysUntilPlanned <= 14) {
      signals.push({
        code: 'IMMINENT_DUE',
        label: daysUntilPlanned === 0 ? 'Due today' : `Due in ${daysUntilPlanned}d`,
        detail: `Planned Ex-Factory (${plannedIso}) falls within the next 14 days.`,
        points: 10,
        severity: 'Nominal',
      });
    }

    // 2. Compressed Lead Time: (Planned - PO Date) < Quoted Lead Time
    if (
      plannedWindowDays !== null &&
      plannedWindowDays >= 0 &&
      quotedLeadTimeDays !== null &&
      quotedLeadTimeDays > 0 &&
      plannedWindowDays < quotedLeadTimeDays
    ) {
      const shortfall = Math.round(quotedLeadTimeDays - plannedWindowDays);
      signals.push({
        code: 'COMPRESSED_LEAD_TIME',
        label: `Lead time -${shortfall}d short`,
        detail: `Planned window is ${plannedWindowDays}d vs quoted ${quotedLeadTimeDays}d lead time (-${shortfall}d compression).`,
        points: shortfall >= 14 ? 35 : 26,
        severity: shortfall >= 14 ? 'Critical' : 'Warning',
      });
    }

    // 3. Tracker Slip (Latest Vendor Ex-Factory > Planned)
    if (trackerSlipDays !== null && trackerSlipDays > 0) {
      signals.push({
        code: 'TRACKER_SLIP',
        label: `Tracker +${trackerSlipDays}d`,
        detail: `Latest Vendor Ex-Factory (${latestIso}) already trails Planned (${plannedIso}) by +${trackerSlipDays} day(s).`,
        points: trackerSlipDays >= 14 ? 32 : 22,
        severity: trackerSlipDays >= 14 ? 'Critical' : 'Warning',
      });
    }

    // 4. Vendor Capacity Saturation (Booked Load >= 90% or Monthly Open Qty >= 85% capacity)
    const bookedLoad = profile?.bookedLoadFraction ?? null;
    const monthKey = plannedIso.slice(0, 7);
    const monthOpenQty = profile?.openQtyByMonth.get(monthKey) ?? 0;
    const monthlyCap = profile?.monthlyCapacityUnits ?? null;
    const monthUtil =
      monthlyCap && monthlyCap > 0 ? monthOpenQty / monthlyCap : null;

    if (
      (bookedLoad !== null && bookedLoad >= 0.9) ||
      (monthUtil !== null && monthUtil >= 0.85)
    ) {
      const isSevere =
        (bookedLoad !== null && bookedLoad >= 0.95) ||
        (monthUtil !== null && monthUtil >= 1.0);
      const loadPct =
        bookedLoad !== null ? `${Math.round(bookedLoad * 100)}% booked` : null;
      const capPct =
        monthUtil !== null && monthUtil >= 0.85
          ? `${Math.round(monthUtil * 100)}% monthly cap`
          : null;
      signals.push({
        code: 'CAPACITY_SATURATION',
        label: [loadPct, capPct].filter(Boolean).join(' · ') || 'High load',
        detail: `Vendor capacity constraint (${[loadPct, capPct].filter(Boolean).join(', ')}) increases slip risk.`,
        points: isSevere ? 26 : 18,
        severity: isSevere ? 'Critical' : 'Warning',
      });
    }

    // 5. Low Historical On-Time Rate (< 80%)
    const onTimeRate = profile?.onTimeRateFraction ?? null;
    if (onTimeRate !== null && onTimeRate < 0.8) {
      signals.push({
        code: 'LOW_ON_TIME_RATE',
        label: `${Math.round(onTimeRate * 100)}% on-time`,
        detail: `Vendor 12-month On-Time Rate is ${(onTimeRate * 100).toFixed(0)}% (below 80% threshold).`,
        points: onTimeRate < 0.75 ? 22 : 15,
        severity: onTimeRate < 0.75 ? 'Critical' : 'Warning',
      });
    }

    // 6. Silent Vendor (No emails at all in Vendor Emails for approaching Open PO)
    const vendorEmailCount = profile?.matchingEmails.length ?? 0;
    if (vendorEmailCount === 0 && daysUntilPlanned <= 30) {
      signals.push({
        code: 'SILENT_VENDOR',
        label: 'No vendor email',
        detail: `Vendor has 0 updates in Vendor Emails while PO is due in ${daysUntilPlanned}d.`,
        points: 14,
        severity: 'Warning',
      });
    }

    // 7. Sibling PO / Style Slippage or Prior Air Expedite
    const siblingSlips =
      (profile?.slippingOpenPoCount ?? 0) -
      (trackerSlipDays !== null && trackerSlipDays > 0 ? 1 : 0);
    const styleKey = row.style.normalized.trim().toLowerCase();
    const styleHasSlip = Boolean(styleKey && slippingStyles.has(styleKey));
    if (
      (siblingSlips > 0 || styleHasSlip) &&
      (trackerSlipDays === null || trackerSlipDays <= 0)
    ) {
      signals.push({
        code: 'SIBLING_SLIPPAGE',
        label: `${Math.max(1, siblingSlips)} sibling slip${siblingSlips === 1 ? '' : 's'}`,
        detail: `Tracker shows 0d variance on this PO, but ${Math.max(1, siblingSlips)} other Open PO(s) for this vendor/style are already slipping.`,
        points: 12,
        severity: 'Warning',
      });
    }

    const isCurrentAir = isAirShipMode(row.shipMode.normalized);
    if (isCurrentAir || (styleKey && airStyles.has(styleKey))) {
      signals.push({
        code: 'PRIOR_AIR_EXPEDITE',
        label: isCurrentAir ? 'Air ship mode' : 'Prior Air expedite',
        detail: isCurrentAir
          ? 'Order uses Air freight mode, indicating schedule urgency or prior delay.'
          : `Style ${row.style.raw ?? ''} previously required Air freight expedite.`,
        points: 12,
        severity: 'Warning',
      });
    }

    // 8. Mail Sync Extraction Risk or Pending Unanalysed Email
    const poKey = row.poNumber.normalized.trim().toUpperCase();
    const poMailMatch = poKey ? poMailRiskMap.get(poKey) : undefined;
    const mailRisk = poMailMatch?.risk ?? profile?.highestEmailRisk ?? null;
    const linkedEmailRowIndex =
      poMailMatch?.emailRowIndex ?? profile?.primaryEmailRowIndex ?? null;
    const analyzedCount = profile?.analyzedEmailCount ?? 0;

    if (mailRisk === 'Critical' || mailRisk === 'Warning') {
      signals.push({
        code: 'MAIL_SYNC_RISK',
        label: `Mail Sync: ${mailRisk}`,
        detail: `Analysed vendor email flagged ${mailRisk} delay/discrepancy risk.`,
        points: mailRisk === 'Critical' ? 30 : 18,
        severity: mailRisk,
      });
    } else if (vendorEmailCount > analyzedCount && daysUntilPlanned <= 30) {
      signals.push({
        code: 'UNANALYSED_EMAIL',
        label: 'Email not analysed',
        detail: `${vendorEmailCount - analyzedCount} vendor email(s) pending Mail Sync analysis.`,
        points: 8,
        severity: 'Nominal',
      });
    }

    // Keep only substantive signals (require >=1 non-IMMINENT signal to avoid noise)
    const substantiveSignals = signals.filter((s) => s.code !== 'IMMINENT_DUE');
    if (substantiveSignals.length === 0) continue;

    const rawScore = signals.reduce((sum, s) => sum + s.points, 0);
    const riskScore = Math.min(100, rawScore);
    const riskLevel: SeverityLevel =
      riskScore >= 50 ? 'Critical' : riskScore >= 25 ? 'Warning' : 'Nominal';

    items.push({
      poLine: row,
      daysUntilPlanned,
      plannedIso,
      plannedWindowDays,
      quotedLeadTimeDays,
      trackerSlipDays,
      vendorBookedLoad: bookedLoad,
      vendorOnTimeRate: onTimeRate,
      vendorEmailCount,
      vendorAnalyzedEmailCount: analyzedCount,
      linkedEmailRowIndex,
      riskScore,
      riskLevel,
      signals,
    });
  }

  items.sort((a, b) => {
    if (b.riskScore !== a.riskScore) return b.riskScore - a.riskScore;
    if (a.daysUntilPlanned !== b.daysUntilPlanned) {
      return a.daysUntilPlanned - b.daysUntilPlanned;
    }
    return a.poLine.rowIndex - b.poLine.rowIndex;
  });

  return items;
}
