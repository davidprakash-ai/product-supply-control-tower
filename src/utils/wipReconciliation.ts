import type {
  DelayBaselineInfo,
  EmailExtractionResult,
  EmailReconciliationReport,
  PoLineReconciliationDetail,
  PoLineRecord,
  PoReferenceReconciliation,
  SeverityLevel,
  VendorEmailRecord,
  VendorMatchStatus,
} from '../types/supply';

function normalizePoKey(po: string): string {
  return po.replace(/\s+/g, '').trim().toUpperCase();
}

function cleanVendorCore(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, ' ')
    .replace(
      /\b(ltd|limited|inc|incorporated|corp|corporation|llc|jsc|srl|co|company|gmbh|plc|pte)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function compareVendorIdentity(
  a: string | null | undefined,
  b: string | null | undefined,
): VendorMatchStatus {
  const normA = (a ?? '').replace(/\s+/g, ' ').trim();
  const normB = (b ?? '').replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return 'Missing';
  if (normA.toLowerCase() === normB.toLowerCase()) return 'Exact Match';

  const coreA = cleanVendorCore(normA);
  const coreB = cleanVendorCore(normB);
  if (!coreA || !coreB) return 'Mismatch';
  if (coreA === coreB) return 'Partial Match';
  if (
    coreA.length >= 5 &&
    coreB.length >= 5 &&
    (coreA.includes(coreB) || coreB.includes(coreA))
  ) {
    return 'Partial Match';
  }
  return 'Mismatch';
}

function parseIsoUtcMs(iso: string | null): number | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function diffIsoCalendarDays(
  fromIso: string | null,
  toIso: string | null,
): number | null {
  const fromMs = parseIsoUtcMs(fromIso);
  const toMs = parseIsoUtcMs(toIso);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

function convertDelayToDays(
  value: number | null,
  unit: string | null,
): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const u = (unit ?? 'days').toLowerCase();
  if (u.includes('week')) return Math.round(value * 7);
  if (u.includes('month')) return Math.round(value * 30);
  return Math.round(value);
}

function tryExtractIsoFromEmailDateText(text: string): string | null {
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text.trim());
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const monthNames: Record<string, string> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const mdy = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(text.trim());
  if (mdy) {
    const mm = monthNames[mdy[1].slice(0, 3).toLowerCase()];
    if (mm) return `${mdy[3]}-${mm}-${mdy[2].padStart(2, '0')}`;
  }
  const dmy = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,](\d{4})$/.exec(text.trim());
  if (dmy) {
    const mm = monthNames[dmy[2].slice(0, 3).toLowerCase()];
    if (mm) return `${dmy[3]}-${mm}-${dmy[1].padStart(2, '0')}`;
  }
  return null;
}

function maxSeverity(a: SeverityLevel, b: SeverityLevel): SeverityLevel {
  const rank: Record<SeverityLevel, number> = {
    Nominal: 0,
    Warning: 1,
    Critical: 2,
  };
  return rank[a] >= rank[b] ? a : b;
}

export function addIsoCalendarDays(
  iso: string | null,
  days: number | null,
): string | null {
  const baseMs = parseIsoUtcMs(iso);
  if (baseMs === null || days === null || !Number.isFinite(days)) return null;
  const target = new Date(baseMs + Math.round(days) * 86_400_000);
  return target.toISOString().slice(0, 10);
}

function tryExtractExplicitStartDateIso(
  bodyText: string,
  defaultYear: number | null,
): {iso: string; rawMatch: string} | null {
  const monthNames: Record<string, string> = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };

  // Match explicit starting reference phrases like "starting 15 Dec 2026", "from 2026-12-01", "as of Dec 5"
  const startIso =
    /\b(?:starting(?:\s+from|\s+on)?|beginning(?:\s+on)?|since|effective|from|as of)\s+(\d{4}[-/]\d{1,2}[-/]\d{1,2})\b/i.exec(
      bodyText,
    );
  if (startIso) {
    const iso = tryExtractIsoFromEmailDateText(startIso[1]);
    if (iso) return {iso, rawMatch: startIso[1]};
  }

  const startDmy =
    /\b(?:starting(?:\s+from|\s+on)?|beginning(?:\s+on)?|since|effective|from|as of)\s+(\d{1,2}[-\s][A-Za-z]{3,9}(?:[-\s,]\s*\d{4})?)\b/i.exec(
      bodyText,
    );
  if (startDmy) {
    const full = tryExtractIsoFromEmailDateText(startDmy[1]);
    if (full) return {iso: full, rawMatch: startDmy[1]};
    if (defaultYear !== null) {
      const partial = /^(\d{1,2})[-\s]([A-Za-z]{3,9})$/.exec(startDmy[1].trim());
      if (partial) {
        const mm = monthNames[partial[2].slice(0, 3).toLowerCase()];
        if (mm) {
          return {
            iso: `${defaultYear}-${mm}-${partial[1].padStart(2, '0')}`,
            rawMatch: startDmy[1],
          };
        }
      }
    }
  }

  const startMdy =
    /\b(?:starting(?:\s+from|\s+on)?|beginning(?:\s+on)?|since|effective|from|as of)\s+([A-Za-z]{3,9}\s+\d{1,2}(?:,?\s+\d{4})?)\b/i.exec(
      bodyText,
    );
  if (startMdy) {
    const full = tryExtractIsoFromEmailDateText(startMdy[1]);
    if (full) return {iso: full, rawMatch: startMdy[1]};
    if (defaultYear !== null) {
      const partial = /^([A-Za-z]{3,9})\s+(\d{1,2})$/.exec(startMdy[1].trim());
      if (partial) {
        const mm = monthNames[partial[1].slice(0, 3).toLowerCase()];
        if (mm) {
          return {
            iso: `${defaultYear}-${mm}-${partial[2].padStart(2, '0')}`,
            rawMatch: startMdy[1],
          };
        }
      }
    }
  }

  return null;
}

function isDeadlineMention(bodyText: string, rawDateText: string): boolean {
  const escaped = rawDateText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `\\b(?:approve|confirm|reply|respond|placed|submit|decision|notice|respond)\\b[^.\\n]{0,30}\\bby\\s+${escaped}`,
    'i',
  );
  return pattern.test(bodyText);
}

export function resolveDelayBaseline(
  emailRecord: VendorEmailRecord,
  extraction: EmailExtractionResult,
  emailDelayMinDays: number | null,
  emailDelayMaxDays: number | null,
): DelayBaselineInfo {
  if (emailDelayMaxDays === null || emailDelayMaxDays <= 0) {
    return {
      source: 'none',
      baselineDateIso: null,
      baselineLabel: 'No delay reported',
      delayMinDays: null,
      delayMaxDays: null,
      projectedMinDateIso: null,
      projectedMaxDateIso: null,
      explanation: 'No numeric delay duration was extracted from the email.',
    };
  }

  const bodyText = `${extraction.vendor_statement ?? ''}\n${emailRecord.email.raw ?? ''}`;
  const emailSentIso =
    emailRecord.date.isoDate ??
    tryExtractIsoFromEmailDateText(emailRecord.date.formattedRaw || '');
  const defaultYear = emailSentIso ? Number(emailSentIso.slice(0, 4)) : null;

  // 1. Explicit starting reference date phrase in email (e.g. "starting 15 Dec", "from 2026-12-01")
  const explicitStart = tryExtractExplicitStartDateIso(bodyText, defaultYear);
  if (explicitStart) {
    const projectedMin = addIsoCalendarDays(explicitStart.iso, emailDelayMinDays);
    const projectedMax = addIsoCalendarDays(explicitStart.iso, emailDelayMaxDays);
    return {
      source: 'explicit_date',
      baselineDateIso: explicitStart.iso,
      baselineLabel: `Explicit reference date (${explicitStart.iso})`,
      delayMinDays: emailDelayMinDays,
      delayMaxDays: emailDelayMaxDays,
      projectedMinDateIso: projectedMin,
      projectedMaxDateIso: projectedMax,
      explanation: `Email explicitly states starting reference date "${explicitStart.rawMatch}" (${explicitStart.iso}). Projected delay window: ${projectedMin ?? '?'} to ${projectedMax ?? '?'}.`,
    };
  }

  // 2. Explicit reference to planned ex-factory / planned date (e.g. "10 days later than planned")
  if (
    /\b(?:later than planned|after planned|from planned|past planned|behind planned|vs\.?\s+planned)\b/i.test(
      bodyText,
    )
  ) {
    return {
      source: 'planned_ex_factory',
      baselineDateIso: null,
      baselineLabel: 'PO Planned Ex-Factory Date',
      delayMinDays: emailDelayMinDays,
      delayMaxDays: emailDelayMaxDays,
      projectedMinDateIso: null,
      projectedMaxDateIso: null,
      explanation:
        'Email references each PO\'s planned ex-factory date as the delay baseline; projected dates are calculated per matched PO line.',
    };
  }

  // 3. Explicit full date in reported_dates that is not the email sent date and not a response/approval deadline
  if (extraction.reported_dates) {
    for (const rawDate of extraction.reported_dates) {
      const iso = tryExtractIsoFromEmailDateText(rawDate);
      if (iso && iso !== emailSentIso && !isDeadlineMention(bodyText, rawDate)) {
        const projectedMin = addIsoCalendarDays(iso, emailDelayMinDays);
        const projectedMax = addIsoCalendarDays(iso, emailDelayMaxDays);
        return {
          source: 'explicit_date',
          baselineDateIso: iso,
          baselineLabel: `Explicit email date (${iso})`,
          delayMinDays: emailDelayMinDays,
          delayMaxDays: emailDelayMaxDays,
          projectedMinDateIso: projectedMin,
          projectedMaxDateIso: projectedMax,
          explanation: `Using explicit date stated in email (${iso}) as reference. Projected delay window: ${projectedMin ?? '?'} to ${projectedMax ?? '?'}.`,
        };
      }
    }
  }

  // 4. Fallback per workflow rule 10: use the email's sent date as the baseline reference date
  if (emailSentIso) {
    const projectedMin = addIsoCalendarDays(emailSentIso, emailDelayMinDays);
    const projectedMax = addIsoCalendarDays(emailSentIso, emailDelayMaxDays);
    const delayLabel =
      emailDelayMinDays === emailDelayMaxDays
        ? `${emailDelayMaxDays}d`
        : `${emailDelayMinDays}–${emailDelayMaxDays}d`;
    return {
      source: 'email_sent_date',
      baselineDateIso: emailSentIso,
      baselineLabel: `Email sent date (${emailSentIso})`,
      delayMinDays: emailDelayMinDays,
      delayMaxDays: emailDelayMaxDays,
      projectedMinDateIso: projectedMin,
      projectedMaxDateIso: projectedMax,
      explanation: `No specific date or starting reference date was explicitly stated for the delay. Using email sent date (${emailSentIso}) as baseline for +${delayLabel}: ${projectedMin ?? '?'} to ${projectedMax ?? '?'}.`,
    };
  }

  return {
    source: 'none',
    baselineDateIso: null,
    baselineLabel: 'Baseline date unavailable',
    delayMinDays: emailDelayMinDays,
    delayMaxDays: emailDelayMaxDays,
    projectedMinDateIso: null,
    projectedMaxDateIso: null,
    explanation:
      'No explicit reference date or parseable email sent date was available to calculate projected delay dates.',
  };
}

function evaluatePoGroup(params: {
  poDisplay: string;
  matchSource: 'Extracted PO Reference' | 'Open PO for Vendor (No PO Specified)';
  matchingRows: PoLineRecord[];
  emailRecord: VendorEmailRecord;
  extraction: EmailExtractionResult;
  emailDelayMinDays: number | null;
  emailDelayMaxDays: number | null;
  delayBaseline: DelayBaselineInfo;
  totalPoLinesCount: number;
}): PoReferenceReconciliation {
  const {
    poDisplay,
    matchSource,
    matchingRows,
    emailRecord,
    extraction,
    emailDelayMinDays,
    emailDelayMaxDays,
    delayBaseline,
    totalPoLinesCount,
  } = params;

  if (matchingRows.length === 0) {
    return {
      extractedPoNumber: poDisplay,
      matchSource,
      existsInTracker: false,
      matchedLines: [],
      overallVendorMatch: 'Not Applicable',
      riskLevel: 'Critical',
      contradictions: [
        `Referenced PO "${poDisplay}" does not exist in the loaded PO Lines worksheet.`,
      ],
      evidence: [
        `Email cites "${poDisplay}", which returned 0 matching rows across ${totalPoLinesCount} loaded PO Lines.`,
      ],
      recommendedAction:
        'Verify PO number with buyer and vendor; confirm whether the PO belongs to another season or contains a typo.',
    };
  }

  const matchedLineDetails: PoLineReconciliationDetail[] = [];
  const poContradictions: string[] = [];
  const poEvidence: string[] = [];
  let poRisk: SeverityLevel =
    matchSource === 'Open PO for Vendor (No PO Specified)' ? 'Warning' : 'Nominal';
  let overallVendorMatch: VendorMatchStatus = 'Missing';
  let hasAnyExactVendorMatch = false;
  let hasAnyPartialVendorMatch = false;
  let hasAnyMismatchVendor = false;

  for (const poLine of matchingRows) {
    const sheetVendorMatch = compareVendorIdentity(
      emailRecord.vendor.raw,
      poLine.vendor.raw,
    );
    const extractedVendorMatch = extraction.vendor
      ? compareVendorIdentity(extraction.vendor, poLine.vendor.raw)
      : 'Not Applicable';

    const effectiveVendorMatch: VendorMatchStatus =
      sheetVendorMatch === 'Mismatch' || extractedVendorMatch === 'Mismatch'
        ? 'Mismatch'
        : sheetVendorMatch === 'Partial Match' ||
            extractedVendorMatch === 'Partial Match'
          ? 'Partial Match'
          : sheetVendorMatch === 'Exact Match' ||
              extractedVendorMatch === 'Exact Match'
            ? 'Exact Match'
            : 'Missing';

    if (effectiveVendorMatch === 'Mismatch') {
      hasAnyMismatchVendor = true;
    } else if (effectiveVendorMatch === 'Partial Match') {
      hasAnyPartialVendorMatch = true;
    } else if (effectiveVendorMatch === 'Exact Match') {
      hasAnyExactVendorMatch = true;
    }

    const lineContradictions: string[] = [];
    const lineEvidence: string[] = [];

    const plannedIso = poLine.plannedExFactory.isoDate;
    const latestIso = poLine.latestVendorExFactory.isoDate;
    const actualIso = poLine.actualExFactory.isoDate;

    const trackerVarianceDays = diffIsoCalendarDays(plannedIso, latestIso);
    const actualVarianceDays = diffIsoCalendarDays(plannedIso, actualIso);

    lineEvidence.push(
      `Row ${poLine.rowIndex} (${poLine.style.raw ?? 'No Style'}): Status="${poLine.status.raw ?? 'Missing'}", Planned="${plannedIso ?? (poLine.plannedExFactory.formattedRaw || 'Missing')}", Latest Vendor="${latestIso ?? (poLine.latestVendorExFactory.formattedRaw || 'Missing')}", Actual="${actualIso ?? (poLine.actualExFactory.formattedRaw || 'None')}".`,
    );

    if (effectiveVendorMatch === 'Mismatch') {
      const mismatchDetails: string[] = [];
      if (sheetVendorMatch === 'Mismatch') {
        mismatchDetails.push(
          `email sheet vendor "${emailRecord.vendor.raw ?? 'Blank'}"`,
        );
      }
      if (extractedVendorMatch === 'Mismatch') {
        mismatchDetails.push(
          `email body vendor "${extraction.vendor ?? 'Blank'}"`,
        );
      }
      lineContradictions.push(
        `Vendor identity mismatch: ${mismatchDetails.join(' and ')} conflicts with PO Line vendor ("${poLine.vendor.raw ?? 'Blank'}").`,
      );
      poRisk = maxSeverity(poRisk, 'Critical');
    } else if (effectiveVendorMatch === 'Partial Match') {
      lineEvidence.push(
        `Vendor normalized match: email "${extraction.vendor ?? emailRecord.vendor.raw}" vs tracker "${poLine.vendor.raw}".`,
      );
    }

    if (
      poLine.plannedExFactory.isSuspicious ||
      poLine.latestVendorExFactory.isSuspicious ||
      poLine.actualExFactory.isSuspicious
    ) {
      lineContradictions.push(
        'Suspicious date value in PO tracker prevents reliable schedule variance calculation.',
      );
      poRisk = maxSeverity(poRisk, 'Critical');
    }

    const claimsDelay =
      (emailDelayMaxDays !== null && emailDelayMaxDays > 0) ||
      extraction.proposed_shipment_split !== null;

    const claimsOnTrack =
      !claimsDelay &&
      /\b(on track|on schedule|will ship as planned|ship as planned|shipping as planned|proceeding as planned|no material issues|no delays?)\b/i.test(
        `${extraction.vendor_statement ?? ''}\n${emailRecord.email.raw ?? ''}`,
      );

    if (
      (poLine.statusCategory === 'shipped' || actualIso !== null) &&
      claimsDelay
    ) {
      lineContradictions.push(
        `Status contradiction: PO Line is marked "${poLine.status.raw ?? 'Shipped'}"${actualIso ? ` (Actual Ex-Factory ${actualIso})` : ''}, yet the email reports a production delay or shipment split.`,
      );
      poRisk = maxSeverity(poRisk, 'Critical');
    }

    if (emailDelayMaxDays !== null && emailDelayMaxDays > 0) {
      if (trackerVarianceDays === null) {
        lineContradictions.push(
          `Email claims a ${emailDelayMinDays === emailDelayMaxDays ? `${emailDelayMaxDays}` : `${emailDelayMinDays}-${emailDelayMaxDays}`}-day delay, but tracker dates are incomplete to compute variance.`,
        );
        poRisk = maxSeverity(poRisk, 'Warning');
      } else if (trackerVarianceDays === 0) {
        lineContradictions.push(
          `Tracker lag: email claims +${emailDelayMaxDays}d delay, whereas PO tracker Latest Vendor Ex-Factory still equals Planned Ex-Factory (0d variance).`,
        );
        poRisk = maxSeverity(
          poRisk,
          emailDelayMaxDays >= 14 ? 'Critical' : 'Warning',
        );
      } else if (
        emailDelayMinDays !== null &&
        (trackerVarianceDays < emailDelayMinDays ||
          trackerVarianceDays > emailDelayMaxDays)
      ) {
        lineContradictions.push(
          `Schedule variance mismatch: email reports ${emailDelayMinDays === emailDelayMaxDays ? `${emailDelayMaxDays}d` : `${emailDelayMinDays}-${emailDelayMaxDays}d`} delay, while tracker shows ${trackerVarianceDays >= 0 ? '+' : ''}${trackerVarianceDays}d variance.`,
        );
        poRisk = maxSeverity(
          poRisk,
          Math.max(emailDelayMaxDays, trackerVarianceDays) >= 14
            ? 'Critical'
            : 'Warning',
        );
      } else {
        lineEvidence.push(
          `Tracker variance (${trackerVarianceDays >= 0 ? '+' : ''}${trackerVarianceDays}d) aligns with email delay claim (${emailDelayMinDays === emailDelayMaxDays ? `${emailDelayMaxDays}d` : `${emailDelayMinDays}-${emailDelayMaxDays}d`}).`,
        );
        poRisk = maxSeverity(
          poRisk,
          trackerVarianceDays >= 14 ? 'Critical' : 'Warning',
        );
      }
    } else if (trackerVarianceDays !== null && trackerVarianceDays > 0) {
      if (claimsOnTrack) {
        lineContradictions.push(
          `On-track contradiction: email states orders are on track / will ship as planned, while PO tracker shows Latest Vendor Ex-Factory (${latestIso}) is +${trackerVarianceDays}d later than Planned Ex-Factory (${plannedIso}).`,
        );
      } else {
        lineEvidence.push(
          `Tracker reflects +${trackerVarianceDays}d variance from Planned Ex-Factory.`,
        );
      }
      poRisk = maxSeverity(
        poRisk,
        trackerVarianceDays >= 14 ? 'Critical' : 'Warning',
      );
    }

    if (extraction.reported_dates && latestIso) {
      const emailSentIso = emailRecord.date.isoDate;
      for (const dText of extraction.reported_dates) {
        const emailDateIso = tryExtractIsoFromEmailDateText(dText);
        if (
          emailDateIso &&
          emailDateIso !== emailSentIso &&
          emailDateIso !== latestIso &&
          emailDateIso !== plannedIso
        ) {
          lineContradictions.push(
            `Date discrepancy: email cites ${emailDateIso}, while tracker Latest Vendor Ex-Factory is ${latestIso}.`,
          );
          poRisk = maxSeverity(poRisk, 'Warning');
        }
      }
    }

    if (extraction.proposed_shipment_split !== null) {
      const sp = extraction.proposed_shipment_split;
      lineEvidence.push(
        `Proposed shipment split claim: Lot 1 ${sp.first_shipment_percentage ?? '?'}% / Lot 2 ${sp.second_shipment_percentage ?? '?'}% (+${sp.second_shipment_delay_days ?? '?'}d on Lot 2).`,
      );
      poRisk = maxSeverity(poRisk, 'Warning');
    }

    if (extraction.uncertainty_notes) {
      poRisk = maxSeverity(poRisk, 'Warning');
    }

    const projectedMinDateIso =
      delayBaseline.source === 'planned_ex_factory'
        ? addIsoCalendarDays(plannedIso, emailDelayMinDays)
        : delayBaseline.projectedMinDateIso;
    const projectedMaxDateIso =
      delayBaseline.source === 'planned_ex_factory'
        ? addIsoCalendarDays(plannedIso, emailDelayMaxDays)
        : delayBaseline.projectedMaxDateIso;

    if (projectedMinDateIso || projectedMaxDateIso) {
      const rangeText =
        projectedMinDateIso === projectedMaxDateIso
          ? projectedMaxDateIso
          : `${projectedMinDateIso ?? '?'} to ${projectedMaxDateIso ?? '?'}`;
      lineEvidence.push(
        `Projected delay date (${delayBaseline.source === 'planned_ex_factory' ? `Planned ${plannedIso}` : delayBaseline.baselineLabel}): ${rangeText}.`,
      );
    }

    matchedLineDetails.push({
      poLine,
      sheetVendorMatch,
      extractedVendorMatch,
      plannedExFactory:
        plannedIso ?? (poLine.plannedExFactory.formattedRaw || null),
      latestVendorExFactory:
        latestIso ?? (poLine.latestVendorExFactory.formattedRaw || null),
      actualExFactory:
        actualIso ?? (poLine.actualExFactory.formattedRaw || null),
      statusRaw: poLine.status.raw,
      trackerVarianceDays,
      actualVarianceDays,
      projectedMinDateIso,
      projectedMaxDateIso,
      contradictions: lineContradictions,
      evidence: lineEvidence,
    });

    poContradictions.push(...lineContradictions);
    poEvidence.push(...lineEvidence);
  }

  const dedupContradictions = Array.from(new Set(poContradictions));
  const dedupEvidence = Array.from(new Set(poEvidence));

  let recommendedAction =
    matchSource === 'Open PO for Vendor (No PO Specified)'
      ? 'Confirm with vendor whether this Open PO is affected by the email before recording any tracker changes.'
      : 'No contradiction detected; monitor standard production milestones without modifying PO tracker.';

  if (poRisk === 'Critical') {
    recommendedAction = dedupContradictions.some((c) =>
      c.includes('Vendor identity mismatch'),
    )
      ? 'Hold tracker updates and request clarification from vendor/buyer to resolve vendor identity mismatch.'
      : dedupContradictions.some((c) => c.includes('Status contradiction'))
        ? 'Do not record delay; verify shipment manifest and warehouse receipt status against Shipped tracker record.'
        : dedupContradictions.some((c) => c.includes('On-track contradiction'))
          ? 'Challenge vendor on-track statement against delayed tracker dates and confirm revised ex-factory commitments before closing review.'
          : 'Escalate to category buyer and logistics planner: review critical delay exposure and confirm revised ex-factory commitment before updating tracker.';
  } else if (poRisk === 'Warning') {
    if (matchSource === 'Open PO for Vendor (No PO Specified)') {
      recommendedAction =
        'Email did not cite a PO number. Confirm with vendor if this Open PO is impacted before approving any schedule or split change.';
    } else if (extraction.proposed_shipment_split) {
      recommendedAction =
        'Evaluate proposed shipment split against DC inventory needs and freight budget before approving any PO tracker update.';
    } else {
      recommendedAction =
        'Confirm revised ex-factory date with vendor and decide whether to approve a tracker schedule update.';
    }
  }

  overallVendorMatch = hasAnyMismatchVendor
    ? 'Mismatch'
    : hasAnyPartialVendorMatch
      ? 'Partial Match'
      : hasAnyExactVendorMatch
        ? 'Exact Match'
        : 'Missing';

  return {
    extractedPoNumber: poDisplay,
    matchSource,
    existsInTracker: true,
    matchedLines: matchedLineDetails,
    overallVendorMatch,
    riskLevel: poRisk,
    contradictions: dedupContradictions,
    evidence: dedupEvidence,
    recommendedAction,
  };
}

export function reconcileEmailWithPoLines(
  emailRecord: VendorEmailRecord,
  extraction: EmailExtractionResult,
  poLines: PoLineRecord[],
): EmailReconciliationReport {
  const emailDelayMinDays = convertDelayToDays(
    extraction.reported_delay_min_days,
    extraction.reported_delay_unit,
  );
  const emailDelayMaxDays = convertDelayToDays(
    extraction.reported_delay_max_days,
    extraction.reported_delay_unit,
  );
  const delayBaseline = resolveDelayBaseline(
    emailRecord,
    extraction,
    emailDelayMinDays,
    emailDelayMaxDays,
  );

  const rawMentioned = extraction.mentioned_po_numbers ?? [];
  const uniqueMentionedPos: string[] = [];
  const seenKeys = new Set<string>();
  for (const rawPo of rawMentioned) {
    const key = normalizePoKey(rawPo);
    if (key && !seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueMentionedPos.push(rawPo.trim());
    }
  }

  const poReconciliations: PoReferenceReconciliation[] = [];
  let overallRisk: SeverityLevel = 'Nominal';
  const summaryEvidence: string[] = [];
  if (delayBaseline.source !== 'none') {
    summaryEvidence.push(`Delay timeline baseline: ${delayBaseline.explanation}`);
  }
  let unreferencedEmailNote: string | null = null;
  let candidateVendorPos: PoLineRecord[] = [];

  if (uniqueMentionedPos.length === 0) {
    // Requirement 9: If No PO references specified in the email, extract all Open PO with the vendor.
    const openVendorLines = poLines.filter((po) => {
      if (po.statusCategory !== 'open') return false;
      const m1 = compareVendorIdentity(emailRecord.vendor.raw, po.vendor.raw);
      const m2 = compareVendorIdentity(extraction.vendor, po.vendor.raw);
      return (
        m1 === 'Exact Match' ||
        m1 === 'Partial Match' ||
        m2 === 'Exact Match' ||
        m2 === 'Partial Match'
      );
    });

    candidateVendorPos = openVendorLines;
    const vendorLabel =
      extraction.vendor ?? emailRecord.vendor.raw ?? 'Unknown Vendor';

    if (openVendorLines.length === 0) {
      overallRisk = 'Warning';
      unreferencedEmailNote = `No PO references were specified in the email, and 0 Open POs matching vendor "${vendorLabel}" were found in the loaded PO Lines worksheet.`;
      summaryEvidence.push(unreferencedEmailNote);
      if (extraction.uncertainty_notes) {
        summaryEvidence.push(`Uncertainty note: ${extraction.uncertainty_notes}`);
      }
      return {
        overallRisk,
        delayBaseline,
        poReconciliations: [],
        unreferencedEmailNote,
        candidateVendorPos: [],
        recommendedNextAction:
          'Request clarification from vendor confirming the exact PO number(s) affected; do not update PO tracker records.',
        summaryEvidence,
      };
    }

    // Group Open PO lines by PO Number and run full reconciliation for every Open PO
    const groupedOpenPos = new Map<
      string,
      {poDisplay: string; rows: PoLineRecord[]}
    >();
    for (const po of openVendorLines) {
      const display = po.poNumber.raw ?? `Row ${po.rowIndex}`;
      const key = normalizePoKey(po.poNumber.normalized || display);
      const existing = groupedOpenPos.get(key);
      if (existing) {
        existing.rows.push(po);
      } else {
        groupedOpenPos.set(key, {poDisplay: display, rows: [po]});
      }
    }

    unreferencedEmailNote = `No PO references were specified in the email. Extracted all ${groupedOpenPos.size} Open PO(s) (${openVendorLines.length} line(s)) matching vendor "${vendorLabel}" for reconciliation.`;
    summaryEvidence.push(unreferencedEmailNote);

    for (const group of groupedOpenPos.values()) {
      const rec = evaluatePoGroup({
        poDisplay: group.poDisplay,
        matchSource: 'Open PO for Vendor (No PO Specified)',
        matchingRows: group.rows,
        emailRecord,
        extraction,
        emailDelayMinDays,
        emailDelayMaxDays,
        delayBaseline,
        totalPoLinesCount: poLines.length,
      });
      poReconciliations.push(rec);
      overallRisk = maxSeverity(overallRisk, rec.riskLevel);
      summaryEvidence.push(...rec.evidence);
    }
  } else {
    for (const extractedPo of uniqueMentionedPos) {
      const key = normalizePoKey(extractedPo);
      const matchingRows = poLines.filter(
        (po) => normalizePoKey(po.poNumber.normalized) === key,
      );
      const rec = evaluatePoGroup({
        poDisplay: extractedPo,
        matchSource: 'Extracted PO Reference',
        matchingRows,
        emailRecord,
        extraction,
        emailDelayMinDays,
        emailDelayMaxDays,
        delayBaseline,
        totalPoLinesCount: poLines.length,
      });
      poReconciliations.push(rec);
      overallRisk = maxSeverity(overallRisk, rec.riskLevel);
      summaryEvidence.push(...rec.evidence);
    }
  }

  let recommendedNextAction =
    'Review extracted claims alongside tracker evidence and record your buyer decision below.';
  if (uniqueMentionedPos.length === 0 && poReconciliations.length > 0) {
    recommendedNextAction =
      overallRisk === 'Critical'
        ? 'No PO was cited in the email and critical risk exists across open vendor POs. Request vendor clarification on exact affected PO numbers before updating any tracker record.'
        : 'No PO was cited in the email; review the extracted Open POs for this vendor and request confirmation of which PO number(s) are affected before recording updates.';
  } else if (overallRisk === 'Critical') {
    recommendedNextAction =
      'Critical discrepancies or high schedule risk detected. Review contradictions carefully before approving or requesting vendor clarification.';
  } else if (overallRisk === 'Warning') {
    recommendedNextAction =
      'Moderate schedule variance or unverified split/date claim requires buyer confirmation before any PO record update.';
  } else {
    recommendedNextAction =
      'Claims align with loaded PO tracker records. Approve to log review completion or leave unchanged.';
  }

  return {
    overallRisk,
    delayBaseline,
    poReconciliations,
    unreferencedEmailNote,
    candidateVendorPos,
    recommendedNextAction,
    summaryEvidence: Array.from(new Set(summaryEvidence)),
  };
}
