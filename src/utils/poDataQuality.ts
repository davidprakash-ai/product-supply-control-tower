import {
  PO_LINES_COLUMNS,
  type DataQualityException,
  type DataQualityExceptionType,
  type DataQualityReport,
  type DataQualitySummaryByType,
  type ParsedWorkbookData,
  type PoLineRecord,
  type VendorEmailRecord,
  type VendorMasterRecord,
} from '../types/supply';
import {
  assessOpenPoEarlyDelayRisks,
  buildVendorEarlyProfiles,
} from './earlyDelayRisk';
import {compareVendorIdentity, diffIsoCalendarDays} from './wipReconciliation';
import {isAirShipMode} from './workbookParser';

export const ALL_EXCEPTION_TYPES: readonly DataQualityExceptionType[] = [
  'Missing Required Field',
  'Invalid or Inconsistent Date',
  'Ex-Factory Before PO Date',
  'Compressed Lead Time',
  'Early Delay Risk',
  'Country-Name Inconsistency',
  'Suspicious Duty-Rate Scale',
  'Duplicate PO Number',
  'Exact Duplicate Row',
  'Vendor Not Found',
  'Stale Vendor Capacity',
  'Suspicious Numeric Value',
] as const;

export const COUNTRY_ALIAS_MAP: Record<string, string> = {
  vn: 'Vietnam',
  vnm: 'Vietnam',
  'viet nam': 'Vietnam',
  vietnam: 'Vietnam',
  'viet-nam': 'Vietnam',
  cn: 'China',
  chn: 'China',
  prc: 'China',
  china: 'China',
  "people's republic of china": 'China',
  'p.r.c.': 'China',
  id: 'Indonesia',
  idn: 'Indonesia',
  indo: 'Indonesia',
  indonesia: 'Indonesia',
  kh: 'Cambodia',
  khm: 'Cambodia',
  cambodia: 'Cambodia',
  bd: 'Bangladesh',
  bgd: 'Bangladesh',
  bangaldesh: 'Bangladesh',
  bangladesh: 'Bangladesh',
  in: 'India',
  ind: 'India',
  india: 'India',
  tw: 'Taiwan',
  twn: 'Taiwan',
  taiwan: 'Taiwan',
  it: 'Italy',
  ita: 'Italy',
  italy: 'Italy',
  us: 'United States',
  usa: 'United States',
  'u.s.': 'United States',
  'u.s.a.': 'United States',
  'united states': 'United States',
  'united states of america': 'United States',
  de: 'Germany',
  deu: 'Germany',
  germany: 'Germany',
  uk: 'United Kingdom',
  gbr: 'United Kingdom',
  gb: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  ca: 'Canada',
  can: 'Canada',
  canada: 'Canada',
  jp: 'Japan',
  jpn: 'Japan',
  japan: 'Japan',
  th: 'Thailand',
  tha: 'Thailand',
  thailand: 'Thailand',
  pt: 'Portugal',
  prt: 'Portugal',
  portugal: 'Portugal',
  tr: 'Turkey',
  tur: 'Turkey',
  turkey: 'Turkey',
  'türkiye': 'Turkey',
  turkiye: 'Turkey',
  mx: 'Mexico',
  mex: 'Mexico',
  mexico: 'Mexico',
  my: 'Malaysia',
  mys: 'Malaysia',
  malaysia: 'Malaysia',
  pk: 'Pakistan',
  pak: 'Pakistan',
  pakistan: 'Pakistan',
  lk: 'Sri Lanka',
  lka: 'Sri Lanka',
  'sri lanka': 'Sri Lanka',
  ph: 'Philippines',
  phl: 'Philippines',
  philippines: 'Philippines',
  kr: 'South Korea',
  kor: 'South Korea',
  'south korea': 'South Korea',
  'republic of korea': 'South Korea',
  mm: 'Myanmar',
  mmr: 'Myanmar',
  myanmar: 'Myanmar',
  et: 'Ethiopia',
  eth: 'Ethiopia',
  ethiopia: 'Ethiopia',
};

const STALE_CAPACITY_WARNING_DAYS = 90;
const STALE_CAPACITY_CRITICAL_DAYS = 180;

export function getExceptionStableKey(ex: DataQualityException): string {
  return `${ex.sourceSheet}|${ex.rowIndex}|${ex.exceptionType}|${ex.fieldName}`;
}

export const DEFAULT_DEMO_AS_OF_DATE_ISO = '2026-11-30';

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeCountryAlias(raw: string | null): {
  canonical: string;
  isAliasOrVariant: boolean;
} {
  if (!raw) return {canonical: '', isAliasOrVariant: false};
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed) return {canonical: '', isAliasOrVariant: false};
  const key = trimmed.toLowerCase();
  const canonical = COUNTRY_ALIAS_MAP[key];
  if (!canonical) {
    return {canonical: trimmed, isAliasOrVariant: false};
  }
  // Exact match to canonical spelling and casing is clean; anything else is an alias/variant.
  return {
    canonical,
    isAliasOrVariant: trimmed !== canonical || raw !== canonical,
  };
}

function formatRaw(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return '(blank)';
  const str = String(val);
  return str.trim() === '' ? '(blank)' : str;
}

type DraftException = Omit<DataQualityException, 'id'>;

function buildPoRowFingerprint(row: PoLineRecord): string {
  return PO_LINES_COLUMNS.map((col) => {
    const val = row.originalValues[col];
    if (val === null || val === undefined) return '';
    return String(val).replace(/\s+/g, ' ').trim().toLowerCase();
  }).join('\u001f');
}

function normalizePoKey(po: string): string {
  return po.replace(/\s+/g, '').trim().toUpperCase();
}

function findBestVendorMasterMatch(
  vendorRaw: string,
  vendorMaster: VendorMasterRecord[],
): {match: VendorMasterRecord | null; status: 'exact' | 'partial' | 'none'} {
  let partial: VendorMasterRecord | null = null;
  for (const vm of vendorMaster) {
    if (!vm.vendor.raw) continue;
    const status = compareVendorIdentity(vendorRaw, vm.vendor.raw);
    if (status === 'Exact Match') {
      return {match: vm, status: 'exact'};
    }
    if (status === 'Partial Match' && !partial) {
      partial = vm;
    }
  }
  return partial ? {match: partial, status: 'partial'} : {match: null, status: 'none'};
}

// 1. Missing required fields
export function validateMissingRequiredFields(
  poLines: PoLineRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  const requiredCriticalFields: ReadonlySet<string> = new Set([
    'PO Number',
    'Vendor',
    'Order Qty',
    'Planned Ex-Factory',
    'Status',
  ]);

  const alwaysRequiredFields: readonly string[] = [
    'PO Number',
    'Brand',
    'Category',
    'Style',
    'Vendor',
    'Factory Country',
    'Destination',
    'Order Qty',
    'FOB (USD/unit)',
    'Duty Rate',
    'PO Date',
    'Planned Ex-Factory',
    'Status',
    'Quoted Lead Time (days)',
    'Ship Mode',
  ];

  for (const row of poLines) {
    for (const field of alwaysRequiredFields) {
      if (!row.missingFields.includes(field)) continue;
      // Missing PO Date & Planned Ex-Factory are also captured clearly under Date Validation?
      // Report here as Missing Required Field so every missing required field is explicitly queued.
      const isCritical = requiredCriticalFields.has(field);
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: field,
        originalValue: '(blank)',
        proposedNormalizedValue: null,
        exceptionType: 'Missing Required Field',
        severity: isCritical ? 'Critical' : 'Warning',
        explanation: `Required field "${field}" is blank on PO Lines row ${row.rowIndex}. The row was retained for review rather than discarded.`,
        recommendedAction: `Obtain the missing "${field}" value from the buyer or ERP source and update the master workbook.`,
      });
    }

    // Conditionally required: Air Freight Cost (USD) is only required when Ship Mode is "Air"
    const isAirFreightMissing =
      row.airFreightCostUsd.raw === null ||
      row.airFreightCostUsd.formattedRaw === '';
    if (isAirShipMode(row.shipMode.normalized) && isAirFreightMissing) {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'Air Freight Cost (USD)',
        originalValue: '(blank)',
        proposedNormalizedValue: null,
        exceptionType: 'Missing Required Field',
        severity: 'Warning',
        explanation: `Ship Mode is "${row.shipMode.raw}", so "Air Freight Cost (USD)" is required, but the cell is blank.`,
        recommendedAction:
          'Confirm quoted or actual air freight cost with logistics and record it in the workbook.',
      });
    }
  }

  return results;
}

// 2. Invalid or inconsistent dates
export function validateDates(
  poLines: PoLineRecord[],
  asOfDateIso: string,
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const dateFields: Array<{
      name: string;
      parsed: PoLineRecord['poDate'];
    }> = [
      {name: 'PO Date', parsed: row.poDate},
      {name: 'Planned Ex-Factory', parsed: row.plannedExFactory},
      {name: 'Latest Vendor Ex-Factory', parsed: row.latestVendorExFactory},
      {name: 'Actual Ex-Factory', parsed: row.actualExFactory},
    ];

    // Suspicious / invalid / unparseable dates
    for (const df of dateFields) {
      if (df.parsed.isSuspicious && df.parsed.suspicionReason) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: df.name,
          originalValue: formatRaw(df.parsed.formattedRaw || df.parsed.raw),
          proposedNormalizedValue: null,
          exceptionType: 'Invalid or Inconsistent Date',
          severity: 'Critical',
          explanation: `${df.name}: ${df.parsed.suspicionReason}`,
          recommendedAction: `Verify the true "${df.name}" value in the source PO record; original value is preserved untouched.`,
        });
      }
    }

    // Per ingestion rule: if Status is not "Shipped", do not flag missing Actual Ex-Factory.
    // Flag when Status is "Shipped" and Actual Ex-Factory is blank.
    if (
      row.statusCategory === 'shipped' &&
      (row.actualExFactory.raw === null || row.actualExFactory.formattedRaw === '')
    ) {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'Actual Ex-Factory',
        originalValue: '(blank)',
        proposedNormalizedValue: null,
        exceptionType: 'Missing Required Field',
        severity: 'Warning',
        explanation: `PO status is "${row.status.raw}", so "Actual Ex-Factory" is expected, but the cell is blank.`,
        recommendedAction:
          'Confirm the actual handover/ex-factory date from the forwarder bill of lading or factory dispatch notice.',
      });
    }

    const poIso = !row.poDate.isSuspicious ? row.poDate.isoDate : null;
    const plannedIso = !row.plannedExFactory.isSuspicious
      ? row.plannedExFactory.isoDate
      : null;
    const latestIso = !row.latestVendorExFactory.isSuspicious
      ? row.latestVendorExFactory.isoDate
      : null;
    const actualIso = !row.actualExFactory.isSuspicious
      ? row.actualExFactory.isoDate
      : null;

    // Open orders whose Planned Ex-Factory date has passed
    if (row.statusCategory === 'open' && plannedIso) {
      const daysPast = diffIsoCalendarDays(plannedIso, asOfDateIso);
      if (daysPast !== null && daysPast > 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Planned Ex-Factory',
          originalValue: plannedIso,
          proposedNormalizedValue: null,
          exceptionType: 'Invalid or Inconsistent Date',
          severity: daysPast >= 14 ? 'Critical' : 'Warning',
          explanation: `Order status is "${row.status.raw}" (Open), and Planned Ex-Factory (${plannedIso}) is ${daysPast} day(s) past the reference date (${asOfDateIso}).`,
          recommendedAction:
            'Verify whether the order has shipped without a status update or requires an escalated recovery plan.',
        });
      }
    }

    // Latest Vendor Ex-Factory later than Planned Ex-Factory
    // Explicitly note this does NOT automatically mean the PO is already overdue.
    if (plannedIso && latestIso) {
      const varianceDays = diffIsoCalendarDays(plannedIso, latestIso);
      if (varianceDays !== null && varianceDays > 0) {
        const plannedInFuture =
          (diffIsoCalendarDays(asOfDateIso, plannedIso) ?? 0) > 0;
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Latest Vendor Ex-Factory',
          originalValue: `${latestIso} (Planned: ${plannedIso})`,
          proposedNormalizedValue: null,
          exceptionType: 'Invalid or Inconsistent Date',
          severity: 'Warning',
          explanation: `Latest Vendor Ex-Factory (${latestIso}) is +${varianceDays} day(s) later than Planned Ex-Factory (${plannedIso}).${
            plannedInFuture
              ? ` Note: Planned Ex-Factory is still in the future as of ${asOfDateIso}, so this projected slip does not mean the PO is already overdue.`
              : ' Note: A later vendor estimate alone does not establish whether the PO is already overdue; verify PO status and actual dispatch.'
          }`,
          recommendedAction:
            'Cross-check with Mail Sync emails and confirm revised ex-factory commitment before updating the baseline plan.',
        });
      }
    }
  }

  return results;
}

// 3. Ex-Factory dates earlier than PO Date (Planned, Latest Vendor, Actual)
export function validateExFactoryBeforePoDate(
  poLines: PoLineRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const poIso = row.poDate.isoDate;
    if (!poIso) continue;

    const exFactoryFields: Array<{
      name:
        | 'Planned Ex-Factory'
        | 'Latest Vendor Ex-Factory'
        | 'Actual Ex-Factory';
      isoDate: string | null;
    }> = [
      {name: 'Planned Ex-Factory', isoDate: row.plannedExFactory.isoDate},
      {
        name: 'Latest Vendor Ex-Factory',
        isoDate: row.latestVendorExFactory.isoDate,
      },
      {name: 'Actual Ex-Factory', isoDate: row.actualExFactory.isoDate},
    ];

    for (const field of exFactoryFields) {
      if (!field.isoDate) continue;
      const diff = diffIsoCalendarDays(poIso, field.isoDate);
      if (diff !== null && diff < 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: field.name,
          originalValue: `${field.isoDate} (PO Date: ${poIso})`,
          proposedNormalizedValue: null,
          exceptionType: 'Ex-Factory Before PO Date',
          severity: 'Critical',
          explanation: `${field.name} (${field.isoDate}) is ${Math.abs(diff)} day(s) earlier than PO Date (${poIso}), which is chronologically impossible.`,
          recommendedAction: `Verify "${field.name}" and "PO Date" in the source ERP record for year/month transposition or day/month swap.`,
        });
      }
    }
  }

  return results;
}

// 4. Country-name inconsistencies (PO Lines + Vendor Master + cross-sheet mismatch)
export function validateCountryConsistency(
  poLines: PoLineRecord[],
  vendorMaster: VendorMasterRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const rawCountry = row.factoryCountry.raw;
    if (rawCountry && rawCountry.trim()) {
      const {canonical, isAliasOrVariant} = normalizeCountryAlias(rawCountry);
      if (isAliasOrVariant && canonical) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: rawCountry,
          fieldName: 'Factory Country',
          originalValue: rawCountry,
          proposedNormalizedValue: canonical,
          exceptionType: 'Country-Name Inconsistency',
          severity: 'Warning',
          explanation: `Factory Country "${rawCountry}" is a non-standard alias, abbreviation, or spelling variant of canonical country name "${canonical}".`,
          recommendedAction: `Review and accept proposed normalisation to "${canonical}" (original value "${rawCountry}" will remain preserved).`,
        });
      }

      // Cross-check PO Factory Country vs Vendor Master Country
      if (row.vendor.raw) {
        const {match} = findBestVendorMasterMatch(row.vendor.raw, vendorMaster);
        if (match?.country.raw) {
          const masterNorm = normalizeCountryAlias(match.country.raw).canonical;
          if (
            canonical &&
            masterNorm &&
            canonical.toLowerCase() !== masterNorm.toLowerCase()
          ) {
            results.push({
              sourceSheet: 'PO Lines',
              rowIndex: row.rowIndex,
              poNumber: row.poNumber.raw,
              vendor: row.vendor.raw,
              country: rawCountry,
              fieldName: 'Factory Country',
              originalValue: `${rawCountry} (Vendor Master: ${match.country.raw})`,
              proposedNormalizedValue: masterNorm,
              exceptionType: 'Country-Name Inconsistency',
              severity: 'Critical',
              explanation: `PO Factory Country "${rawCountry}" (${canonical}) does not match Vendor Master Country "${match.country.raw}" (${masterNorm}) for "${match.vendor.raw}".`,
              recommendedAction:
                'Confirm whether this vendor manufactures in multiple countries or if the wrong country code was recorded on the PO.',
            });
          }
        }
      }
    }
  }

  for (const vm of vendorMaster) {
    const rawCountry = vm.country.raw;
    if (rawCountry && rawCountry.trim()) {
      const {canonical, isAliasOrVariant} = normalizeCountryAlias(rawCountry);
      if (isAliasOrVariant && canonical) {
        results.push({
          sourceSheet: 'Vendor Master',
          rowIndex: vm.rowIndex,
          poNumber: null,
          vendor: vm.vendor.raw,
          country: rawCountry,
          fieldName: 'Country',
          originalValue: rawCountry,
          proposedNormalizedValue: canonical,
          exceptionType: 'Country-Name Inconsistency',
          severity: 'Warning',
          explanation: `Vendor Master Country "${rawCountry}" is a non-standard alias, abbreviation, or spelling variant of "${canonical}".`,
          recommendedAction: `Standardise Vendor Master Country to "${canonical}" while retaining the original record.`,
        });
      }
    }
  }

  return results;
}

// 5. Suspicious duty-rate scales
// Workbook defines Duty Rate as a share of FOB. Flag values > 1.0 as potential % vs fraction errors.
// Do NOT automatically divide by 100 or propose a corrected value.
export function validateDutyRateScales(
  poLines: PoLineRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const {raw, formattedRaw, numericValue} = row.dutyRate;
    if (raw === null || formattedRaw === '') continue;
    if (numericValue === null) continue; // Handled as non-numeric in Suspicious Numeric Value

    const isTextPercent = typeof raw === 'string' && raw.includes('%');
    const impliedFraction = isTextPercent ? numericValue / 100 : numericValue;

    if (impliedFraction > 1.0) {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'Duty Rate',
        originalValue: formattedRaw || String(raw),
        proposedNormalizedValue: null, // Explicitly NO auto-division / no authoritative tariff ref
        exceptionType: 'Suspicious Duty-Rate Scale',
        severity: 'Critical',
        explanation: `Duty Rate "${formattedRaw || String(raw)}" exceeds 1.0 as a share of FOB. This is a potential percentage-versus-fraction scale error. No automatic correction is proposed because no authoritative tariff reference is supplied.`,
        recommendedAction:
          'Verify the applicable HTS tariff rate with import compliance before correcting this value in the source workbook.',
      });
    } else if (isTextPercent) {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'Duty Rate',
        originalValue: formattedRaw || String(raw),
        proposedNormalizedValue: null,
        exceptionType: 'Suspicious Duty-Rate Scale',
        severity: 'Warning',
        explanation: `Duty Rate "${formattedRaw || String(raw)}" is stored as a text string with a "%" symbol instead of a numeric share of FOB. Value is preserved verbatim without automatic conversion.`,
        recommendedAction:
          'Verify with import compliance and store as a consistent numeric decimal fraction (with optional % display formatting).',
      });
    }
  }

  return results;
}

// 6. Duplicate PO numbers (explicitly NOT classifying repeated Style as duplicate PO)
export function validateDuplicatePoNumbers(
  poLines: PoLineRecord[],
): {
  exceptions: DraftException[];
  repeatedStyleNote: {repeatedStyleCount: number; sampleStyles: string[]};
} {
  const results: DraftException[] = [];
  const byPo = new Map<string, PoLineRecord[]>();
  const styleToDistinctPos = new Map<string, Set<string>>();

  for (const row of poLines) {
    const poNorm = row.poNumber.normalized;
    if (poNorm) {
      const key = normalizePoKey(poNorm);
      const list = byPo.get(key);
      if (list) list.push(row);
      else byPo.set(key, [row]);
    }

    const styleNorm = row.style.normalized.toUpperCase();
    if (styleNorm && poNorm) {
      const pos = styleToDistinctPos.get(styleNorm) ?? new Set<string>();
      pos.add(normalizePoKey(poNorm));
      styleToDistinctPos.set(styleNorm, pos);
    }
  }

  const repeatedStyles: string[] = [];
  for (const [style, pos] of styleToDistinctPos.entries()) {
    if (pos.size > 1) {
      repeatedStyles.push(style);
    }
  }

  for (const [, group] of byPo.entries()) {
    if (group.length <= 1) continue;

    // Check if rows are exact duplicates (handled separately by rule 7, still note duplicate PO)
    const fingerprints = new Set(group.map(buildPoRowFingerprint));
    const distinctVendors = new Set(
      group.map((r) => r.vendor.normalized.toLowerCase()).filter(Boolean),
    );
    const distinctDestinations = new Set(
      group.map((r) => r.destination.normalized.toLowerCase()).filter(Boolean),
    );
    const distinctBrands = new Set(
      group.map((r) => r.brand.normalized.toLowerCase()).filter(Boolean),
    );
    const hasKeyConflict =
      distinctVendors.size > 1 ||
      distinctDestinations.size > 1 ||
      distinctBrands.size > 1;

    const allRowNumbers = group.map((r) => r.rowIndex);

    for (const row of group) {
      const otherRows = allRowNumbers.filter((idx) => idx !== row.rowIndex);
      const isExactGroup = fingerprints.size === 1;
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        relatedRowIndices: otherRows,
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'PO Number',
        originalValue: `${row.poNumber.raw ?? ''} (${group.length} occurrences)`,
        proposedNormalizedValue: null,
        exceptionType: 'Duplicate PO Number',
        severity: isExactGroup || hasKeyConflict ? 'Critical' : 'Warning',
        explanation: isExactGroup
          ? `PO Number "${row.poNumber.raw}" appears ${group.length} times (rows ${allRowNumbers.join(', ')}) with identical row values.`
          : hasKeyConflict
            ? `PO Number "${row.poNumber.raw}" appears ${group.length} times (rows ${allRowNumbers.join(', ')}) with conflicting header attributes (${[
                distinctVendors.size > 1 ? 'Vendor' : null,
                distinctBrands.size > 1 ? 'Brand' : null,
                distinctDestinations.size > 1 ? 'Destination' : null,
              ]
                .filter(Boolean)
                .join(', ')}).`
            : `PO Number "${row.poNumber.raw}" appears ${group.length} times (rows ${allRowNumbers.join(', ')}) with matching header attributes (possible multi-line PO or split).`,
        recommendedAction: isExactGroup
          ? 'Remove redundant duplicate entry after confirming with procurement.'
          : hasKeyConflict
            ? 'Investigate business-key conflict immediately; confirm whether one row has a mistyped PO Number.'
            : 'Confirm whether this represents a legitimate multi-line PO or an accidental duplicate entry.',
      });
    }
  }

  return {
    exceptions: results,
    repeatedStyleNote: {
      repeatedStyleCount: repeatedStyles.length,
      sampleStyles: repeatedStyles.slice(0, 5),
    },
  };
}

// 7. Exact duplicate rows
export function validateExactDuplicateRows(
  poLines: PoLineRecord[],
): DraftException[] {
  const results: DraftException[] = [];
  const byFingerprint = new Map<string, PoLineRecord[]>();

  for (const row of poLines) {
    const fp = buildPoRowFingerprint(row);
    const list = byFingerprint.get(fp);
    if (list) list.push(row);
    else byFingerprint.set(fp, [row]);
  }

  for (const group of byFingerprint.values()) {
    if (group.length <= 1) continue;
    const allRows = group.map((r) => r.rowIndex);
    // Flag every redundant copy after the first occurrence
    for (let i = 1; i < group.length; i += 1) {
      const row = group[i];
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        relatedRowIndices: allRows.filter((idx) => idx !== row.rowIndex),
        poNumber: row.poNumber.raw,
        vendor: row.vendor.raw,
        country: row.factoryCountry.raw,
        fieldName: 'Entire Row',
        originalValue: `Identical to Row ${group[0].rowIndex}`,
        proposedNormalizedValue: null,
        exceptionType: 'Exact Duplicate Row',
        severity: 'Critical',
        explanation: `Row ${row.rowIndex} is an exact duplicate across all 18 PO Lines columns of Row ${group[0].rowIndex}.`,
        recommendedAction:
          'Verify export source and remove the redundant row in the master workbook to avoid double-counting order quantity and spend.',
      });
    }
  }

  return results;
}

// 8. Vendor names not found in Vendor Master
export function validateVendorsAgainstMaster(
  poLines: PoLineRecord[],
  vendorMaster: VendorMasterRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const rawVendor = row.vendor.raw;
    if (!rawVendor || !rawVendor.trim()) continue; // Covered by Missing Required Field

    const {match, status} = findBestVendorMasterMatch(rawVendor, vendorMaster);
    if (status === 'exact') continue;

    if (status === 'partial' && match?.vendor.raw) {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: rawVendor,
        country: row.factoryCountry.raw,
        fieldName: 'Vendor',
        originalValue: rawVendor,
        proposedNormalizedValue: match.vendor.raw,
        exceptionType: 'Vendor Not Found',
        severity: 'Warning',
        explanation: `Vendor "${rawVendor}" does not match Vendor Master verbatim, but resembles "${match.vendor.raw}" after stripping legal suffixes/punctuation.`,
        recommendedAction: `Confirm whether "${rawVendor}" is the same legal entity as "${match.vendor.raw}" and accept standardisation if verified.`,
      });
    } else {
      results.push({
        sourceSheet: 'PO Lines',
        rowIndex: row.rowIndex,
        poNumber: row.poNumber.raw,
        vendor: rawVendor,
        country: row.factoryCountry.raw,
        fieldName: 'Vendor',
        originalValue: rawVendor,
        proposedNormalizedValue: null,
        exceptionType: 'Vendor Not Found',
        severity: 'Critical',
        explanation: `Vendor "${rawVendor}" was not found in the Vendor Master worksheet (${vendorMaster.length} registered vendors checked).`,
        recommendedAction:
          'Check for a misspelling or request onboarding/addition of this supplier in Vendor Master.',
      });
    }
  }

  return results;
}

// 9. Stale Vendor Master capacity information
export function validateStaleVendorCapacity(
  vendorMaster: VendorMasterRecord[],
  asOfDateIso: string,
): DraftException[] {
  const results: DraftException[] = [];

  for (const vm of vendorMaster) {
    const updated = vm.capacityLastUpdated;
    if (!updated.raw) {
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'Capacity Last Updated',
        originalValue: '(blank)',
        proposedNormalizedValue: null,
        exceptionType: 'Stale Vendor Capacity',
        severity: 'Warning',
        explanation: `Vendor "${vm.vendor.raw ?? `Row ${vm.rowIndex}`}" is missing a "Capacity Last Updated" date in Vendor Master.`,
        recommendedAction:
          'Request refreshed monthly capacity and booked-load confirmation from the supplier.',
      });
      continue;
    }

    if (updated.isSuspicious || !updated.isoDate) {
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'Capacity Last Updated',
        originalValue: formatRaw(updated.formattedRaw || updated.raw),
        proposedNormalizedValue: null,
        exceptionType: 'Stale Vendor Capacity',
        severity: 'Critical',
        explanation: `Capacity Last Updated date "${formatRaw(updated.formattedRaw || updated.raw)}" is invalid or suspicious (${updated.suspicionReason ?? 'unrecognized'}).`,
        recommendedAction:
          'Verify the true last-updated timestamp with sourcing operations.',
      });
      continue;
    }

    const ageDays = diffIsoCalendarDays(updated.isoDate, asOfDateIso);
    if (ageDays !== null && ageDays > STALE_CAPACITY_WARNING_DAYS) {
      const isCritical = ageDays > STALE_CAPACITY_CRITICAL_DAYS;
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'Capacity Last Updated',
        originalValue: updated.isoDate,
        proposedNormalizedValue: null,
        exceptionType: 'Stale Vendor Capacity',
        severity: isCritical ? 'Critical' : 'Warning',
        explanation: `Capacity information for "${vm.vendor.raw ?? `Row ${vm.rowIndex}`}" was last updated on ${updated.isoDate} (${ageDays} days before ${asOfDateIso}; threshold is ${STALE_CAPACITY_WARNING_DAYS} days).`,
        recommendedAction: isCritical
          ? 'Escalate capacity refresh immediately before allocating next-season PO volume.'
          : 'Schedule a capacity and booked-load check-in with the vendor.',
      });
    } else if (ageDays !== null && ageDays < 0) {
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'Capacity Last Updated',
        originalValue: updated.isoDate,
        proposedNormalizedValue: null,
        exceptionType: 'Stale Vendor Capacity',
        severity: 'Warning',
        explanation: `Capacity Last Updated (${updated.isoDate}) is ${Math.abs(ageDays)} day(s) in the future relative to reference date ${asOfDateIso}.`,
        recommendedAction:
          'Confirm the reference date or verify whether the update timestamp was misentered.',
      });
    }
  }

  return results;
}

// 10. Suspicious numeric values
export function validateSuspiciousNumericValues(
  poLines: PoLineRecord[],
  vendorMaster: VendorMasterRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    // Order Qty
    if (row.orderQty.raw !== null && row.orderQty.formattedRaw !== '') {
      const n = row.orderQty.numericValue;
      if (n === null) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Order Qty',
          originalValue: row.orderQty.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Critical',
          explanation: `Order Qty "${row.orderQty.formattedRaw}" cannot be parsed as a valid number.`,
          recommendedAction: 'Correct Order Qty to a positive whole unit count.',
        });
      } else if (n <= 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Order Qty',
          originalValue: row.orderQty.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Critical',
          explanation: `Order Qty (${n}) must be greater than zero.`,
          recommendedAction:
            'Confirm whether this line was cancelled or has a missing/negative quantity error.',
        });
      } else if (!Number.isInteger(n)) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Order Qty',
          originalValue: row.orderQty.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `Order Qty (${n}) is not a whole integer unit count.`,
          recommendedAction: 'Confirm unit of measure and verify exact piece count.',
        });
      }
    }

    // FOB (USD/unit)
    if (row.fobUsdUnit.raw !== null && row.fobUsdUnit.formattedRaw !== '') {
      const n = row.fobUsdUnit.numericValue;
      if (n === null || n <= 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'FOB (USD/unit)',
          originalValue: row.fobUsdUnit.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Critical',
          explanation: `FOB (USD/unit) "${row.fobUsdUnit.formattedRaw}" is invalid or non-positive.`,
          recommendedAction: 'Verify contracted FOB unit price against PO cost sheet.',
        });
      } else if (n > 1000) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'FOB (USD/unit)',
          originalValue: row.fobUsdUnit.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `FOB (USD/unit) (${n}) exceeds $1,000/unit — verify that total extended PO value was not entered in the per-unit field.`,
          recommendedAction: 'Confirm unit FOB vs extended line total.',
        });
      }
    }

    // Duty Rate non-numeric or negative
    if (row.dutyRate.raw !== null && row.dutyRate.formattedRaw !== '') {
      const n = row.dutyRate.numericValue;
      if (n === null || n < 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Duty Rate',
          originalValue: row.dutyRate.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Critical',
          explanation: `Duty Rate "${row.dutyRate.formattedRaw}" is ${n === null ? 'non-numeric' : 'negative'}.`,
          recommendedAction:
            'Verify duty rate entry with import compliance.',
        });
      }
    }

    // Quoted Lead Time (days)
    if (
      row.quotedLeadTimeDays.raw !== null &&
      row.quotedLeadTimeDays.formattedRaw !== ''
    ) {
      const n = row.quotedLeadTimeDays.numericValue;
      if (n === null || n <= 0 || n > 365) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Quoted Lead Time (days)',
          originalValue: row.quotedLeadTimeDays.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: n === null || n <= 0 ? 'Critical' : 'Warning',
          explanation: `Quoted Lead Time "${row.quotedLeadTimeDays.formattedRaw}" is ${
            n === null
              ? 'non-numeric'
              : n <= 0
                ? 'non-positive'
                : `unusually high (${n} days > 365)`
          }.`,
          recommendedAction: 'Confirm production lead time days with vendor.',
        });
      }
    }

    // Air Freight Cost (USD)
    if (
      row.airFreightCostUsd.raw !== null &&
      row.airFreightCostUsd.formattedRaw !== ''
    ) {
      const n = row.airFreightCostUsd.numericValue;
      if (n === null || n < 0) {
        results.push({
          sourceSheet: 'PO Lines',
          rowIndex: row.rowIndex,
          poNumber: row.poNumber.raw,
          vendor: row.vendor.raw,
          country: row.factoryCountry.raw,
          fieldName: 'Air Freight Cost (USD)',
          originalValue: row.airFreightCostUsd.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Critical',
          explanation: `Air Freight Cost (USD) "${row.airFreightCostUsd.formattedRaw}" is ${n === null ? 'non-numeric' : 'negative'}.`,
          recommendedAction: 'Verify air freight quote or invoice amount with logistics.',
        });
      }
    }
  }

  for (const vm of vendorMaster) {
    // Monthly Capacity (units)
    if (
      vm.monthlyCapacityUnits.raw !== null &&
      vm.monthlyCapacityUnits.formattedRaw !== ''
    ) {
      const n = vm.monthlyCapacityUnits.numericValue;
      if (n === null || n <= 0) {
        results.push({
          sourceSheet: 'Vendor Master',
          rowIndex: vm.rowIndex,
          poNumber: null,
          vendor: vm.vendor.raw,
          country: vm.country.raw,
          fieldName: 'Monthly Capacity (units)',
          originalValue: vm.monthlyCapacityUnits.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `Monthly Capacity "${vm.monthlyCapacityUnits.formattedRaw}" is invalid or non-positive.`,
          recommendedAction: 'Confirm monthly unit capacity with the vendor.',
        });
      }
    }

    // Booked Load Next Season
    if (
      vm.bookedLoadNextSeason.raw !== null &&
      vm.bookedLoadNextSeason.formattedRaw !== ''
    ) {
      const n = vm.bookedLoadNextSeason.numericValue;
      const isTextPct =
        typeof vm.bookedLoadNextSeason.raw === 'string' &&
        vm.bookedLoadNextSeason.raw.includes('%');
      const normalizedFrac = n !== null && isTextPct ? n / 100 : n;
      if (normalizedFrac === null || normalizedFrac < 0 || normalizedFrac > 1.5) {
        results.push({
          sourceSheet: 'Vendor Master',
          rowIndex: vm.rowIndex,
          poNumber: null,
          vendor: vm.vendor.raw,
          country: vm.country.raw,
          fieldName: 'Booked Load Next Season',
          originalValue: vm.bookedLoadNextSeason.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `Booked Load Next Season "${vm.bookedLoadNextSeason.formattedRaw}" is outside the expected 0–1.5 share range (potential percentage-vs-fraction or overbooking anomaly).`,
          recommendedAction:
            'Confirm whether Booked Load is expressed as a percentage or decimal fraction.',
        });
      }
    }

    // On-Time Rate, Last 12 Months
    if (
      vm.onTimeRateLast12Months.raw !== null &&
      vm.onTimeRateLast12Months.formattedRaw !== ''
    ) {
      const n = vm.onTimeRateLast12Months.numericValue;
      const isTextPct =
        typeof vm.onTimeRateLast12Months.raw === 'string' &&
        vm.onTimeRateLast12Months.raw.includes('%');
      const normalizedFrac = n !== null && isTextPct ? n / 100 : n;
      if (normalizedFrac === null || normalizedFrac < 0 || normalizedFrac > 1.0) {
        results.push({
          sourceSheet: 'Vendor Master',
          rowIndex: vm.rowIndex,
          poNumber: null,
          vendor: vm.vendor.raw,
          country: vm.country.raw,
          fieldName: 'On-Time Rate, Last 12 Months',
          originalValue: vm.onTimeRateLast12Months.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `On-Time Rate "${vm.onTimeRateLast12Months.formattedRaw}" exceeds 1.0 (or is negative/non-numeric); verify fraction vs percentage scale.`,
          recommendedAction: 'Confirm scale in Vendor Master without auto-converting.',
        });
      }
    }

    // Quality Score (1–5)
    if (
      vm.qualityScore.raw !== null &&
      vm.qualityScore.formattedRaw !== ''
    ) {
      const n = vm.qualityScore.numericValue;
      if (n === null || n < 1 || n > 5) {
        results.push({
          sourceSheet: 'Vendor Master',
          rowIndex: vm.rowIndex,
          poNumber: null,
          vendor: vm.vendor.raw,
          country: vm.country.raw,
          fieldName: 'Quality Score (1–5)',
          originalValue: vm.qualityScore.formattedRaw,
          proposedNormalizedValue: null,
          exceptionType: 'Suspicious Numeric Value',
          severity: 'Warning',
          explanation: `Quality Score "${vm.qualityScore.formattedRaw}" is outside the declared 1–5 scale.`,
          recommendedAction: 'Verify the vendor quality score rubric and entry.',
        });
      }
    }
  }

  return results;
}

// 11. Lead-time compression: (Planned Ex-Factory - PO Date) < Quoted Lead Time (days)
export function validateCompressedLeadTimes(
  poLines: PoLineRecord[],
): DraftException[] {
  const results: DraftException[] = [];

  for (const row of poLines) {
    const poIso = !row.poDate.isSuspicious ? row.poDate.isoDate : null;
    const plannedIso = !row.plannedExFactory.isSuspicious
      ? row.plannedExFactory.isoDate
      : null;
    const quotedDays = row.quotedLeadTimeDays.numericValue;
    if (!poIso || !plannedIso || quotedDays === null || quotedDays <= 0) {
      continue;
    }

    const windowDays = diffIsoCalendarDays(poIso, plannedIso);
    if (windowDays === null || windowDays < 0 || windowDays >= quotedDays) {
      continue;
    }

    const shortfall = Math.round(quotedDays - windowDays);
    results.push({
      sourceSheet: 'PO Lines',
      rowIndex: row.rowIndex,
      poNumber: row.poNumber.raw,
      vendor: row.vendor.raw,
      country: row.factoryCountry.raw,
      fieldName: 'Quoted Lead Time (days)',
      originalValue: `${windowDays}d planned vs ${quotedDays}d quoted`,
      proposedNormalizedValue: null,
      exceptionType: 'Compressed Lead Time',
      severity: shortfall >= 14 ? 'Critical' : 'Warning',
      explanation: `Planned window between PO Date (${poIso}) and Planned Ex-Factory (${plannedIso}) is ${windowDays} day(s), which is ${shortfall} day(s) shorter than Quoted Lead Time (${quotedDays} days).`,
      recommendedAction:
        'Confirm factory overtime/expedite feasibility with vendor or adjust Planned Ex-Factory baseline.',
    });
  }

  return results;
}

// 12. Leading early-delay risks across Vendor Master capacity/OTD & approaching Open POs
export function validateEarlyDelayRisks(
  workbookData: ParsedWorkbookData,
  asOfDateIso: string,
): DraftException[] {
  const results: DraftException[] = [];
  const {poLines, vendorMaster, vendorEmails} = workbookData;

  const profiles = buildVendorEarlyProfiles(
    poLines,
    vendorMaster,
    vendorEmails,
    {},
    asOfDateIso,
  );

  // Vendor Master capacity saturation & reliability warnings
  for (const vm of vendorMaster) {
    const profile = profiles.get(
      (vm.vendor.raw ?? '').replace(/\s+/g, ' ').trim().toLowerCase(),
    );
    const hasOpenPos = (profile?.openQtyByMonth.size ?? 0) > 0;
    if (!hasOpenPos) continue;

    const load = profile?.bookedLoadFraction ?? null;
    if (load !== null && load >= 0.9) {
      const pct = Math.round(load * 100);
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'Booked Load Next Season',
        originalValue: vm.bookedLoadNextSeason.formattedRaw,
        proposedNormalizedValue: null,
        exceptionType: 'Early Delay Risk',
        severity: load >= 0.95 ? 'Critical' : 'Warning',
        explanation: `Vendor capacity booked load is ${pct}% (${load >= 0.95 ? 'critical >=95%' : 'elevated >=90%'}) while open POs remain active, leaving minimal buffer for fabric or line delays.`,
        recommendedAction:
          'Lock production line slots early and verify backup capacity or split-shipment contingency.',
      });
    }

    const monthlyCap = profile?.monthlyCapacityUnits ?? null;
    if (monthlyCap !== null && monthlyCap > 0 && profile) {
      for (const [month, openQty] of profile.openQtyByMonth.entries()) {
        if (openQty >= monthlyCap) {
          results.push({
            sourceSheet: 'Vendor Master',
            rowIndex: vm.rowIndex,
            poNumber: null,
            vendor: vm.vendor.raw,
            country: vm.country.raw,
            fieldName: 'Monthly Capacity (units)',
            originalValue: `${openQty.toLocaleString('en-US')} open in ${month} (Cap: ${monthlyCap.toLocaleString('en-US')})`,
            proposedNormalizedValue: null,
            exceptionType: 'Early Delay Risk',
            severity: 'Critical',
            explanation: `Open PO volume in ${month} (${openQty.toLocaleString('en-US')} units) meets or exceeds Monthly Capacity (${monthlyCap.toLocaleString('en-US')} units).`,
            recommendedAction:
              'Rebalance delivery schedule across months or reallocate volume to alternate vendors.',
          });
        }
      }
    }

    const otr = profile?.onTimeRateFraction ?? null;
    if (otr !== null && otr < 0.8) {
      const otrPct = Math.round(otr * 100);
      results.push({
        sourceSheet: 'Vendor Master',
        rowIndex: vm.rowIndex,
        poNumber: null,
        vendor: vm.vendor.raw,
        country: vm.country.raw,
        fieldName: 'On-Time Rate, Last 12 Months',
        originalValue: vm.onTimeRateLast12Months.formattedRaw,
        proposedNormalizedValue: null,
        exceptionType: 'Early Delay Risk',
        severity: otr < 0.75 ? 'Critical' : 'Warning',
        explanation: `Vendor historical On-Time Rate is ${otrPct}% (below 80% reliability threshold) with active open POs in flight.`,
        recommendedAction:
          'Require weekly WIP milestone check-ins prior to Planned Ex-Factory for upcoming POs.',
      });
    }
  }

  // Open POs approaching Planned Ex-Factory (0-30d) with compounding or silent leading risk
  const openRisks = assessOpenPoEarlyDelayRisks(
    workbookData,
    asOfDateIso,
    {},
    '30d',
  );
  for (const item of openRisks) {
    const hasSilent = item.signals.some((s) => s.code === 'SILENT_VENDOR');
    const hasSiblingOrAir = item.signals.some(
      (s) => s.code === 'SIBLING_SLIPPAGE' || s.code === 'PRIOR_AIR_EXPEDITE',
    );
    const hasNoTrackerSlip =
      item.trackerSlipDays === null || item.trackerSlipDays <= 0;
    const isImminentWithRisk =
      item.daysUntilPlanned <= 14 && (item.riskScore >= 40 || hasSilent);
    const isHiddenRiskNoTrackerSlip =
      hasNoTrackerSlip && (hasSiblingOrAir || item.riskScore >= 30);

    if (!isImminentWithRisk && !isHiddenRiskNoTrackerSlip) {
      continue;
    }

    const signalSummary = item.signals
      .filter((s) => s.code !== 'IMMINENT_DUE' && s.code !== 'UNANALYSED_EMAIL')
      .map((s) => s.label)
      .join(' · ');

    results.push({
      sourceSheet: 'PO Lines',
      rowIndex: item.poLine.rowIndex,
      poNumber: item.poLine.poNumber.raw,
      vendor: item.poLine.vendor.raw,
      country: item.poLine.factoryCountry.raw,
      fieldName: 'Planned Ex-Factory',
      originalValue: `${item.plannedIso} (in ${item.daysUntilPlanned}d)`,
      proposedNormalizedValue: null,
      exceptionType: 'Early Delay Risk',
      severity:
        item.riskScore >= 50 || (item.daysUntilPlanned <= 7 && hasSilent)
          ? 'Critical'
          : 'Warning',
      explanation: `Open PO is due in ${item.daysUntilPlanned} day(s) (${item.plannedIso}) with early-warning risk score ${item.riskScore}/100: ${signalSummary}.`,
      recommendedAction: hasSilent
        ? 'Vendor has no update in Vendor Emails—request immediate production status before ex-factory passes.'
        : 'Confirm pre-shipment inspection and readiness with vendor before Planned Ex-Factory passes.',
    });
  }

  return results;
}

export function runPoDataQualityChecks(
  workbookData: ParsedWorkbookData,
  asOfDateIso: string = DEFAULT_DEMO_AS_OF_DATE_ISO,
): DataQualityReport {
  const {poLines, vendorMaster} = workbookData;

  const missing = validateMissingRequiredFields(poLines);
  const dates = validateDates(poLines, asOfDateIso);
  const exFactoryBeforePo = validateExFactoryBeforePoDate(poLines);
  const compressedLead = validateCompressedLeadTimes(poLines);
  const earlyDelayRisks = validateEarlyDelayRisks(workbookData, asOfDateIso);
  const countries = validateCountryConsistency(poLines, vendorMaster);
  const dutyRates = validateDutyRateScales(poLines);
  const {exceptions: dupPos, repeatedStyleNote} =
    validateDuplicatePoNumbers(poLines);
  const exactDups = validateExactDuplicateRows(poLines);
  const vendors = validateVendorsAgainstMaster(poLines, vendorMaster);
  const staleCap = validateStaleVendorCapacity(vendorMaster, asOfDateIso);
  const numerics = validateSuspiciousNumericValues(poLines, vendorMaster);

  const drafts: DraftException[] = [
    ...missing,
    ...dates,
    ...exFactoryBeforePo,
    ...compressedLead,
    ...earlyDelayRisks,
    ...countries,
    ...dutyRates,
    ...dupPos,
    ...exactDups,
    ...vendors,
    ...staleCap,
    ...numerics,
  ];

  // Sort deterministically: Critical first, then by sourceSheet, rowIndex, exceptionType
  drafts.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'Critical' ? -1 : 1;
    }
    if (a.sourceSheet !== b.sourceSheet) {
      return a.sourceSheet.localeCompare(b.sourceSheet);
    }
    if (a.rowIndex !== b.rowIndex) {
      return a.rowIndex - b.rowIndex;
    }
    return a.exceptionType.localeCompare(b.exceptionType);
  });

  const exceptions: DataQualityException[] = drafts.map((d, idx) => ({
    ...d,
    id: `EX-${String(idx + 1).padStart(4, '0')}`,
  }));

  const summaryMap = new Map<DataQualityExceptionType, DataQualitySummaryByType>();
  for (const t of ALL_EXCEPTION_TYPES) {
    summaryMap.set(t, {exceptionType: t, total: 0, critical: 0, warning: 0});
  }

  let criticalCount = 0;
  let warningCount = 0;
  const vendorSet = new Set<string>();
  const countrySet = new Set<string>();

  for (const ex of exceptions) {
    if (ex.severity === 'Critical') criticalCount += 1;
    else warningCount += 1;

    const bucket = summaryMap.get(ex.exceptionType);
    if (bucket) {
      bucket.total += 1;
      if (ex.severity === 'Critical') bucket.critical += 1;
      else bucket.warning += 1;
    }

    if (ex.vendor && ex.vendor.trim()) vendorSet.add(ex.vendor.trim());
    if (ex.country && ex.country.trim()) countrySet.add(ex.country.trim());
  }

  return {
    asOfDateIso,
    exceptions,
    totalCount: exceptions.length,
    criticalCount,
    warningCount,
    byType: ALL_EXCEPTION_TYPES.map((t) => summaryMap.get(t)!),
    uniqueVendors: Array.from(vendorSet).sort((a, b) => a.localeCompare(b)),
    uniqueCountries: Array.from(countrySet).sort((a, b) => a.localeCompare(b)),
    repeatedStyleNote,
  };
}
