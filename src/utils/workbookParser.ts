import * as XLSX from 'xlsx';
import {
  PO_LINES_COLUMNS,
  REQUIRED_WORKSHEETS,
  VENDOR_EMAILS_COLUMNS,
  VENDOR_MASTER_COLUMNS,
  type ParsedDateField,
  type ParsedNumericField,
  type ParsedTextField,
  type ParsedWorkbookData,
  type PoLineRecord,
  type VendorEmailRecord,
  type VendorMasterRecord,
  type WorkbookSummaryMetrics,
  type WorkbookValidationResult,
  type WorksheetLoadSummary,
} from '../types/supply';

const COUNTRY_SYNONYMS: Record<string, string> = {
  vn: 'Vietnam',
  vnm: 'Vietnam',
  'viet nam': 'Vietnam',
  vietnam: 'Vietnam',
  'viet-nam': 'Vietnam',
  cn: 'China',
  chn: 'China',
  prc: 'China',
  china: 'China',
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
  'united states': 'United States',
  de: 'Germany',
  deu: 'Germany',
  germany: 'Germany',
  uk: 'United Kingdom',
  gbr: 'United Kingdom',
  'united kingdom': 'United Kingdom',
  ca: 'Canada',
  can: 'Canada',
  canada: 'Canada',
  jp: 'Japan',
  jpn: 'Japan',
  japan: 'Japan',
};

const COLUMN_HEADER_ALIASES: Record<string, readonly string[]> = {
  'On-Time Rate, Last 12 Months': ['On-Time Rate', 'On Time Rate', 'On-Time Rate (%)'],
  'Quality Score (1–5)': ['Quality Score', 'Quality Score (1-5)', 'Quality Score (1 to 5)'],
};

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeCountry(raw: string | null): string {
  if (!raw) return '';
  const cleaned = normalizeWhitespace(raw);
  return COUNTRY_SYNONYMS[cleaned.toLowerCase()] ?? cleaned;
}

function getCell(
  sheet: XLSX.WorkSheet,
  rowIndex0: number,
  colIndex0: number,
): XLSX.CellObject | undefined {
  const addr = XLSX.utils.encode_cell({r: rowIndex0, c: colIndex0});
  return sheet[addr] as XLSX.CellObject | undefined;
}

function isCellEmpty(cell: XLSX.CellObject | undefined): boolean {
  if (!cell) return true;
  if (cell.v === undefined || cell.v === null) return true;
  if (typeof cell.v === 'string' && cell.v.trim() === '') return true;
  return false;
}

function getCellPrimitive(
  cell: XLSX.CellObject | undefined,
): string | number | boolean | null {
  if (!cell || cell.v === undefined || cell.v === null) return null;
  if (cell.v instanceof Date) {
    return cell.w ? cell.w.trim() : cell.v.toISOString();
  }
  if (typeof cell.v === 'string' || typeof cell.v === 'number' || typeof cell.v === 'boolean') {
    return cell.v;
  }
  return String(cell.v);
}

function parseTextCell(
  cell: XLSX.CellObject | undefined,
  normalizer?: (raw: string | null) => string,
): ParsedTextField {
  if (isCellEmpty(cell)) {
    return {raw: null, normalized: ''};
  }
  const rawStr =
    cell?.w !== undefined && typeof cell.v !== 'string'
      ? String(cell.w)
      : String(cell!.v);
  return {
    raw: rawStr,
    normalized: normalizer ? normalizer(rawStr) : normalizeWhitespace(rawStr),
  };
}

function parseNumericCell(cell: XLSX.CellObject | undefined): ParsedNumericField {
  if (isCellEmpty(cell)) {
    return {raw: null, formattedRaw: '', numericValue: null};
  }
  const v = cell!.v;
  const formattedRaw =
    cell?.w !== undefined ? String(cell.w).trim() : String(v).trim();

  if (typeof v === 'number' && Number.isFinite(v)) {
    return {raw: v, formattedRaw, numericValue: v};
  }

  const rawStr = String(v);
  // Keep raw/formattedRaw untouched; derive numericValue without auto-converting scale.
  const stripped = rawStr.replace(/[$,%\s,]/g, '');
  const parsed = stripped.length > 0 ? Number(stripped) : Number.NaN;
  return {
    raw: rawStr,
    formattedRaw,
    numericValue: Number.isFinite(parsed) ? parsed : null,
  };
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function formatIsoYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDateCell(cell: XLSX.CellObject | undefined): ParsedDateField {
  if (isCellEmpty(cell)) {
    return {
      raw: null,
      formattedRaw: '',
      isoDate: null,
      isSuspicious: false,
      suspicionReason: null,
    };
  }

  const v = cell!.v;
  const formattedRaw =
    cell?.w !== undefined ? String(cell.w).trim() : String(v).trim();

  if (typeof v === 'number' && Number.isFinite(v)) {
    if (v <= 0 || v >= 2958466) {
      return {
        raw: v,
        formattedRaw,
        isoDate: null,
        isSuspicious: true,
        suspicionReason: `Numeric serial ${v} is outside valid Excel calendar range.`,
      };
    }
    const dc = XLSX.SSF.parse_date_code(v);
    if (!dc || !isValidCalendarDate(dc.y, dc.m, dc.d)) {
      return {
        raw: v,
        formattedRaw,
        isoDate: null,
        isSuspicious: true,
        suspicionReason: `Could not resolve Excel serial ${v} to a valid calendar date.`,
      };
    }
    const isoDate = formatIsoYmd(dc.y, dc.m, dc.d);
    const suspiciousYear = dc.y < 2018 || dc.y > 2032;
    return {
      raw: v,
      formattedRaw,
      isoDate,
      isSuspicious: suspiciousYear,
      suspicionReason: suspiciousYear
        ? `Unusual date year (${dc.y}) preserved as ${isoDate}.`
        : null,
    };
  }

  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getUTCFullYear();
    const m = v.getUTCMonth() + 1;
    const d = v.getUTCDate();
    const isoDate = formatIsoYmd(y, m, d);
    const suspiciousYear = y < 2018 || y > 2032;
    return {
      raw: formattedRaw,
      formattedRaw,
      isoDate,
      isSuspicious: suspiciousYear,
      suspicionReason: suspiciousYear ? `Unusual date year (${y}).` : null,
    };
  }

  const str = String(v).trim();

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return {
        raw: str,
        formattedRaw,
        isoDate: null,
        isSuspicious: true,
        suspicionReason: `Invalid calendar date "${str}".`,
      };
    }
    const isoDate = formatIsoYmd(y, m, d);
    const suspiciousYear = y < 2018 || y > 2032;
    return {
      raw: str,
      formattedRaw,
      isoDate,
      isSuspicious: suspiciousYear,
      suspicionReason: suspiciousYear ? `Suspicious year (${y}) in "${str}".` : null,
    };
  }

  const slashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(str);
  if (slashMatch) {
    const part1 = Number(slashMatch[1]);
    const part2 = Number(slashMatch[2]);
    let y = Number(slashMatch[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    let m = part1;
    let d = part2;
    if (part1 > 12 && part2 <= 12) {
      d = part1;
      m = part2;
    }
    if (!isValidCalendarDate(y, m, d)) {
      return {
        raw: str,
        formattedRaw,
        isoDate: null,
        isSuspicious: true,
        suspicionReason: `Invalid calendar date "${str}".`,
      };
    }
    const isoDate = formatIsoYmd(y, m, d);
    const suspiciousYear = y < 2018 || y > 2032;
    return {
      raw: str,
      formattedRaw,
      isoDate,
      isSuspicious: suspiciousYear,
      suspicionReason: suspiciousYear ? `Suspicious year (${y}) in "${str}".` : null,
    };
  }

  const monthNames: Record<string, number> = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  };

  const dmyText = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,](\d{2,4})$/.exec(str);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const m = monthNames[dmyText[2].slice(0, 3).toLowerCase()];
    let y = Number(dmyText[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (m && isValidCalendarDate(y, m, d)) {
      const isoDate = formatIsoYmd(y, m, d);
      const suspiciousYear = y < 2018 || y > 2032;
      return {
        raw: str,
        formattedRaw,
        isoDate,
        isSuspicious: suspiciousYear,
        suspicionReason: suspiciousYear ? `Suspicious year (${y}) in "${str}".` : null,
      };
    }
  }

  const mdyText = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(str);
  if (mdyText) {
    const m = monthNames[mdyText[1].slice(0, 3).toLowerCase()];
    const d = Number(mdyText[2]);
    const y = Number(mdyText[3]);
    if (m && isValidCalendarDate(y, m, d)) {
      const isoDate = formatIsoYmd(y, m, d);
      const suspiciousYear = y < 2018 || y > 2032;
      return {
        raw: str,
        formattedRaw,
        isoDate,
        isSuspicious: suspiciousYear,
        suspicionReason: suspiciousYear ? `Suspicious year (${y}) in "${str}".` : null,
      };
    }
  }

  return {
    raw: str,
    formattedRaw,
    isoDate: null,
    isSuspicious: true,
    suspicionReason: `Unrecognized date format "${str}".`,
  };
}

function classifyPoStatus(
  statusNormalized: string,
): 'open' | 'shipped' | 'other' | 'missing' {
  const s = statusNormalized.toLowerCase();
  if (!s) return 'missing';
  if (
    s === 'shipped' ||
    s.startsWith('shipped') ||
    s === 'delivered' ||
    s === 'closed' ||
    s === 'completed'
  ) {
    return 'shipped';
  }
  if (
    s === 'open' ||
    s.includes('open') ||
    s === 'in production' ||
    s === 'in-production' ||
    s === 'booked' ||
    s === 'confirmed' ||
    s === 'delayed' ||
    s === 'in transit' ||
    s === 'pending' ||
    s === 'partial'
  ) {
    return 'open';
  }
  return 'other';
}

export function isAirShipMode(shipModeValue: string | null | undefined): boolean {
  if (!shipModeValue) return false;
  const s = normalizeWhitespace(shipModeValue).toLowerCase();
  if (!s) return false;
  return (
    s === 'air' ||
    s === 'air freight' ||
    s === 'express air' ||
    s === 'by air'
  );
}

function normalizeHeaderKey(name: string): string {
  return normalizeWhitespace(name)
    .replace(/[\u2012\u2013\u2014\u2015]/g, '-')
    .toLowerCase();
}

function getSheetHeaderMap(sheet: XLSX.WorkSheet): {
  range: XLSX.Range | null;
  headers: string[];
  colIndexByHeader: Map<string, number>;
} {
  const ref = sheet['!ref'];
  if (!ref) {
    return {range: null, headers: [], colIndexByHeader: new Map()};
  }
  const range = XLSX.utils.decode_range(ref);
  const headers: string[] = [];
  const colIndexByHeader = new Map<string, number>();

  for (let c = range.s.c; c <= range.e.c; c += 1) {
    const cell = getCell(sheet, range.s.r, c);
    const headerText =
      cell && cell.v !== undefined && cell.v !== null
        ? normalizeWhitespace(String(cell.v))
        : '';
    if (headerText) {
      headers.push(headerText);
      if (!colIndexByHeader.has(headerText)) {
        colIndexByHeader.set(headerText, c);
      }
      const lower = headerText.toLowerCase();
      if (!colIndexByHeader.has(lower)) {
        colIndexByHeader.set(lower, c);
      }
      const dashKey = normalizeHeaderKey(headerText);
      if (!colIndexByHeader.has(dashKey)) {
        colIndexByHeader.set(dashKey, c);
      }
    }
  }

  return {range, headers, colIndexByHeader};
}

function resolveColIndex(
  colIndexByHeader: Map<string, number>,
  columnName: string,
): number | undefined {
  const candidates = [
    columnName,
    ...(COLUMN_HEADER_ALIASES[columnName] ?? []),
  ];
  for (const candidate of candidates) {
    const found =
      colIndexByHeader.get(candidate) ??
      colIndexByHeader.get(candidate.toLowerCase()) ??
      colIndexByHeader.get(normalizeHeaderKey(candidate));
    if (found !== undefined) return found;
  }
  return undefined;
}

function isEntireRowEmpty(
  sheet: XLSX.WorkSheet,
  rowIndex0: number,
  startCol: number,
  endCol: number,
): boolean {
  for (let c = startCol; c <= endCol; c += 1) {
    if (!isCellEmpty(getCell(sheet, rowIndex0, c))) {
      return false;
    }
  }
  return true;
}

export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  isDemonstration = false,
): ParsedWorkbookData {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: false,
    cellNF: true,
    cellText: true,
  });

  const missingSheets: string[] = [];
  const missingColumnsBySheet: Record<string, string[]> = {};
  const warnings: string[] = [];
  const sheetSummaries: WorksheetLoadSummary[] = [];

  const getSheetByName = (target: string): XLSX.WorkSheet | undefined => {
    if (workbook.Sheets[target]) return workbook.Sheets[target];
    const matchedName = workbook.SheetNames.find(
      (n) => normalizeWhitespace(n).toLowerCase() === target.toLowerCase(),
    );
    return matchedName ? workbook.Sheets[matchedName] : undefined;
  };

  // 1. PO Lines
  const poSheet = getSheetByName('PO Lines');
  const poLines: PoLineRecord[] = [];
  if (!poSheet) {
    missingSheets.push('PO Lines');
    sheetSummaries.push({
      name: 'PO Lines',
      found: false,
      rowCount: 0,
      headers: [],
      missingColumns: [...PO_LINES_COLUMNS],
    });
  } else {
    const {range, headers, colIndexByHeader} = getSheetHeaderMap(poSheet);
    const missingCols = PO_LINES_COLUMNS.filter(
      (col) => resolveColIndex(colIndexByHeader, col) === undefined,
    );
    if (missingCols.length > 0) {
      missingColumnsBySheet['PO Lines'] = [...missingCols];
    }

    if (range) {
      for (let r = range.s.r + 1; r <= range.e.r; r += 1) {
        if (isEntireRowEmpty(poSheet, r, range.s.c, range.e.c)) continue;

        const cellFor = (col: string) => {
          const idx = resolveColIndex(colIndexByHeader, col);
          return idx !== undefined ? getCell(poSheet, r, idx) : undefined;
        };

        const originalValues: Record<string, string | number | boolean | null> = {};
        for (const col of PO_LINES_COLUMNS) {
          originalValues[col] = getCellPrimitive(cellFor(col));
        }

        const poNumber = parseTextCell(cellFor('PO Number'));
        const brand = parseTextCell(cellFor('Brand'));
        const category = parseTextCell(cellFor('Category'));
        const style = parseTextCell(cellFor('Style'));
        const vendor = parseTextCell(cellFor('Vendor'));
        const factoryCountry = parseTextCell(
          cellFor('Factory Country'),
          normalizeCountry,
        );
        const destination = parseTextCell(cellFor('Destination'));
        const orderQty = parseNumericCell(cellFor('Order Qty'));
        const fobUsdUnit = parseNumericCell(cellFor('FOB (USD/unit)'));
        const dutyRate = parseNumericCell(cellFor('Duty Rate'));
        const poDate = parseDateCell(cellFor('PO Date'));
        const plannedExFactory = parseDateCell(cellFor('Planned Ex-Factory'));
        const latestVendorExFactory = parseDateCell(
          cellFor('Latest Vendor Ex-Factory'),
        );
        const actualExFactory = parseDateCell(cellFor('Actual Ex-Factory'));
        const status = parseTextCell(cellFor('Status'));
        const quotedLeadTimeDays = parseNumericCell(
          cellFor('Quoted Lead Time (days)'),
        );
        const shipMode = parseTextCell(cellFor('Ship Mode'));
        const airFreightCostUsd = parseNumericCell(
          cellFor('Air Freight Cost (USD)'),
        );

        const statusCategory = classifyPoStatus(status.normalized);
        const isShippedStatus = statusCategory === 'shipped';
        const requiresAirFreightCost = isAirShipMode(shipMode.normalized);

        const missingFields: string[] = [];
        for (const col of PO_LINES_COLUMNS) {
          // Rule 1: If Status is not "Shipped", do not flag missing Actual Ex-Factory.
          if (col === 'Actual Ex-Factory' && !isShippedStatus) {
            continue;
          }
          // Rule 2: If Ship Mode is not "Air", do not flag missing Air Freight Cost (USD).
          if (col === 'Air Freight Cost (USD)' && !requiresAirFreightCost) {
            continue;
          }
          const idx = resolveColIndex(colIndexByHeader, col);
          if (idx !== undefined && isCellEmpty(getCell(poSheet, r, idx))) {
            missingFields.push(col);
          }
        }

        poLines.push({
          rowIndex: r + 1,
          poNumber,
          brand,
          category,
          style,
          vendor,
          factoryCountry,
          destination,
          orderQty,
          fobUsdUnit,
          dutyRate,
          poDate,
          plannedExFactory,
          latestVendorExFactory,
          actualExFactory,
          status,
          statusCategory,
          quotedLeadTimeDays,
          shipMode,
          airFreightCostUsd,
          missingFields,
          originalValues,
        });
      }
    }

    sheetSummaries.push({
      name: 'PO Lines',
      found: true,
      rowCount: poLines.length,
      headers,
      missingColumns: [...missingCols],
    });
  }

  // 2. Vendor Master
  const vendorSheet = getSheetByName('Vendor Master');
  const vendorMaster: VendorMasterRecord[] = [];
  if (!vendorSheet) {
    missingSheets.push('Vendor Master');
    sheetSummaries.push({
      name: 'Vendor Master',
      found: false,
      rowCount: 0,
      headers: [],
      missingColumns: [...VENDOR_MASTER_COLUMNS],
    });
  } else {
    const {range, headers, colIndexByHeader} = getSheetHeaderMap(vendorSheet);
    const missingCols = VENDOR_MASTER_COLUMNS.filter(
      (col) => resolveColIndex(colIndexByHeader, col) === undefined,
    );
    if (missingCols.length > 0) {
      missingColumnsBySheet['Vendor Master'] = [...missingCols];
    }

    if (range) {
      for (let r = range.s.r + 1; r <= range.e.r; r += 1) {
        if (isEntireRowEmpty(vendorSheet, r, range.s.c, range.e.c)) continue;

        const cellFor = (col: string) => {
          const idx = resolveColIndex(colIndexByHeader, col);
          return idx !== undefined ? getCell(vendorSheet, r, idx) : undefined;
        };

        const originalValues: Record<string, string | number | boolean | null> = {};
        for (const col of VENDOR_MASTER_COLUMNS) {
          originalValues[col] = getCellPrimitive(cellFor(col));
        }

        const missingFields: string[] = [];
        for (const col of VENDOR_MASTER_COLUMNS) {
          const idx = resolveColIndex(colIndexByHeader, col);
          if (idx !== undefined && isCellEmpty(getCell(vendorSheet, r, idx))) {
            missingFields.push(col);
          }
        }

        vendorMaster.push({
          rowIndex: r + 1,
          vendor: parseTextCell(cellFor('Vendor')),
          country: parseTextCell(cellFor('Country'), normalizeCountry),
          categories: parseTextCell(cellFor('Categories')),
          monthlyCapacityUnits: parseNumericCell(
            cellFor('Monthly Capacity (units)'),
          ),
          bookedLoadNextSeason: parseNumericCell(
            cellFor('Booked Load Next Season'),
          ),
          onTimeRateLast12Months: parseNumericCell(
            cellFor('On-Time Rate, Last 12 Months'),
          ),
          qualityScore: parseNumericCell(cellFor('Quality Score (1–5)')),
          strategicTier: parseTextCell(cellFor('Strategic Tier')),
          capacityLastUpdated: parseDateCell(cellFor('Capacity Last Updated')),
          missingFields,
          originalValues,
        });
      }
    }

    sheetSummaries.push({
      name: 'Vendor Master',
      found: true,
      rowCount: vendorMaster.length,
      headers,
      missingColumns: [...missingCols],
    });
  }

  // 3. Vendor Emails
  const emailSheet = getSheetByName('Vendor Emails');
  const vendorEmails: VendorEmailRecord[] = [];
  if (!emailSheet) {
    missingSheets.push('Vendor Emails');
    sheetSummaries.push({
      name: 'Vendor Emails',
      found: false,
      rowCount: 0,
      headers: [],
      missingColumns: [...VENDOR_EMAILS_COLUMNS],
    });
  } else {
    const {range, headers, colIndexByHeader} = getSheetHeaderMap(emailSheet);
    const missingCols = VENDOR_EMAILS_COLUMNS.filter(
      (col) => resolveColIndex(colIndexByHeader, col) === undefined,
    );
    if (missingCols.length > 0) {
      missingColumnsBySheet['Vendor Emails'] = [...missingCols];
    }

    if (range) {
      for (let r = range.s.r + 1; r <= range.e.r; r += 1) {
        if (isEntireRowEmpty(emailSheet, r, range.s.c, range.e.c)) continue;

        const cellFor = (col: string) => {
          const idx = resolveColIndex(colIndexByHeader, col);
          return idx !== undefined ? getCell(emailSheet, r, idx) : undefined;
        };

        const originalValues: Record<string, string | number | boolean | null> = {};
        for (const col of VENDOR_EMAILS_COLUMNS) {
          originalValues[col] = getCellPrimitive(cellFor(col));
        }

        const missingFields: string[] = [];
        for (const col of VENDOR_EMAILS_COLUMNS) {
          const idx = resolveColIndex(colIndexByHeader, col);
          if (idx !== undefined && isCellEmpty(getCell(emailSheet, r, idx))) {
            missingFields.push(col);
          }
        }

        vendorEmails.push({
          rowIndex: r + 1,
          date: parseDateCell(cellFor('Date')),
          vendor: parseTextCell(cellFor('Vendor')),
          subject: parseTextCell(cellFor('Subject')),
          email: parseTextCell(cellFor('Email')),
          missingFields,
          originalValues,
        });
      }
    }

    sheetSummaries.push({
      name: 'Vendor Emails',
      found: true,
      rowCount: vendorEmails.length,
      headers,
      missingColumns: [...missingCols],
    });
  }

  const uniquePoSet = new Set<string>();
  const openPoSet = new Set<string>();
  const shippedPoSet = new Set<string>();
  let openPoRowCount = 0;
  let shippedPoRowCount = 0;
  let rowsWithMissingValues = 0;

  for (const row of poLines) {
    const poKey = row.poNumber.normalized || `ROW-${row.rowIndex}`;
    if (row.poNumber.normalized) {
      uniquePoSet.add(row.poNumber.normalized);
    }
    if (row.statusCategory === 'open') {
      openPoRowCount += 1;
      openPoSet.add(poKey);
    } else if (row.statusCategory === 'shipped') {
      shippedPoRowCount += 1;
      shippedPoSet.add(poKey);
    }
    if (row.missingFields.length > 0) {
      rowsWithMissingValues += 1;
    }
  }

  if (rowsWithMissingValues > 0) {
    warnings.push(
      `${rowsWithMissingValues} PO line row(s) contain blank cells and were retained with missing-field flags. Filter PO Status by "Missing Fields" below to inspect them.`,
    );
  }

  const missingColCount = Object.values(missingColumnsBySheet).reduce(
    (sum, cols) => sum + cols.length,
    0,
  );
  const validation: WorkbookValidationResult = {
    isValid: missingSheets.length === 0 && missingColCount === 0,
    missingSheets,
    missingColumnsBySheet,
    warnings,
  };

  const metrics: WorkbookSummaryMetrics = {
    poRowCount: poLines.length,
    uniquePoCount: uniquePoSet.size,
    vendorCount: vendorMaster.length,
    vendorEmailCount: vendorEmails.length,
    openPoRowCount,
    openPoUniqueCount: openPoSet.size,
    shippedPoRowCount,
    shippedPoUniqueCount: shippedPoSet.size,
    rowsWithMissingValues,
  };

  const orderedSummaries = REQUIRED_WORKSHEETS.map(
    (name) =>
      sheetSummaries.find((s) => s.name === name) ?? {
        name,
        found: false,
        rowCount: 0,
        headers: [],
        missingColumns: [],
      },
  );

  return {
    fileName,
    isDemonstration,
    loadedAtIso: new Date().toISOString(),
    sheetSummaries: orderedSummaries,
    validation,
    poLines,
    vendorMaster,
    vendorEmails,
    metrics,
  };
}
