export type NavSection =
  | 'control-tower'
  | 'vendor-wip'
  | 'po-quality'
  | 'allocation-workbench'
  | 'policy-assistant';

export type SeverityLevel = 'Critical' | 'Warning' | 'Nominal';

export const REQUIRED_WORKSHEETS = [
  'PO Lines',
  'Vendor Master',
  'Vendor Emails',
] as const;

export const PO_LINES_COLUMNS = [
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
  'Latest Vendor Ex-Factory',
  'Actual Ex-Factory',
  'Status',
  'Quoted Lead Time (days)',
  'Ship Mode',
  'Air Freight Cost (USD)',
] as const;

export const VENDOR_MASTER_COLUMNS = [
  'Vendor',
  'Country',
  'Categories',
  'Monthly Capacity (units)',
  'Booked Load Next Season',
  'On-Time Rate, Last 12 Months',
  'Quality Score (1–5)',
  'Strategic Tier',
  'Capacity Last Updated',
] as const;

export const VENDOR_EMAILS_COLUMNS = [
  'Date',
  'Vendor',
  'Subject',
  'Email',
] as const;

export interface ParsedDateField {
  raw: string | number | null;
  formattedRaw: string;
  isoDate: string | null;
  isSuspicious: boolean;
  suspicionReason: string | null;
}

export interface ParsedNumericField {
  raw: string | number | null;
  formattedRaw: string;
  numericValue: number | null;
}

export interface ParsedTextField {
  raw: string | null;
  normalized: string;
}

export interface PoLineRecord {
  rowIndex: number; // 1-based Excel row number
  poNumber: ParsedTextField;
  brand: ParsedTextField;
  category: ParsedTextField;
  style: ParsedTextField;
  vendor: ParsedTextField;
  factoryCountry: ParsedTextField;
  destination: ParsedTextField;
  orderQty: ParsedNumericField;
  fobUsdUnit: ParsedNumericField;
  dutyRate: ParsedNumericField;
  poDate: ParsedDateField;
  plannedExFactory: ParsedDateField;
  latestVendorExFactory: ParsedDateField;
  actualExFactory: ParsedDateField;
  status: ParsedTextField;
  statusCategory: 'open' | 'shipped' | 'other' | 'missing';
  quotedLeadTimeDays: ParsedNumericField;
  shipMode: ParsedTextField;
  airFreightCostUsd: ParsedNumericField;
  missingFields: string[];
  originalValues: Record<string, string | number | boolean | null>;
}

export interface VendorMasterRecord {
  rowIndex: number;
  vendor: ParsedTextField;
  country: ParsedTextField;
  categories: ParsedTextField;
  monthlyCapacityUnits: ParsedNumericField;
  bookedLoadNextSeason: ParsedNumericField;
  onTimeRateLast12Months: ParsedNumericField;
  qualityScore: ParsedNumericField;
  strategicTier: ParsedTextField;
  capacityLastUpdated: ParsedDateField;
  missingFields: string[];
  originalValues: Record<string, string | number | boolean | null>;
}

export interface VendorEmailRecord {
  rowIndex: number;
  date: ParsedDateField;
  vendor: ParsedTextField;
  subject: ParsedTextField;
  email: ParsedTextField;
  missingFields: string[];
  originalValues: Record<string, string | number | boolean | null>;
}

export interface WorksheetLoadSummary {
  name: string;
  found: boolean;
  rowCount: number;
  headers: string[];
  missingColumns: string[];
}

export interface WorkbookValidationResult {
  isValid: boolean;
  missingSheets: string[];
  missingColumnsBySheet: Record<string, string[]>;
  warnings: string[];
}

export interface WorkbookSummaryMetrics {
  poRowCount: number;
  uniquePoCount: number;
  vendorCount: number;
  vendorEmailCount: number;
  openPoRowCount: number;
  openPoUniqueCount: number;
  shippedPoRowCount: number;
  shippedPoUniqueCount: number;
  rowsWithMissingValues: number;
}

export interface ParsedWorkbookData {
  fileName: string;
  isDemonstration: boolean;
  loadedAtIso: string;
  sheetSummaries: WorksheetLoadSummary[];
  validation: WorkbookValidationResult;
  poLines: PoLineRecord[];
  vendorMaster: VendorMasterRecord[];
  vendorEmails: VendorEmailRecord[];
  metrics: WorkbookSummaryMetrics;
}

export interface PlannedQualityRule {
  ruleId: string;
  category: string;
  severity: SeverityLevel;
  description: string;
  masterComparison: string;
}

export type FreeTierGeminiModel = 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';

export interface ProposedShipmentSplit {
  first_shipment_percentage: number | null;
  second_shipment_percentage: number | null;
  second_shipment_delay_days: number | null;
}

export interface EmailExtractionResult {
  vendor: string | null;
  mentioned_po_numbers: string[] | null;
  reported_delay_min_days: number | null;
  reported_delay_max_days: number | null;
  reported_delay_unit: string | null;
  reported_dates: string[] | null;
  reported_quantities: Array<string | number> | null;
  proposed_shipment_split: ProposedShipmentSplit | null;
  reason_for_delay: string | null;
  vendor_statement: string | null;
  uncertainty_notes: string | null;
}

export type VendorMatchStatus =
  | 'Exact Match'
  | 'Partial Match'
  | 'Mismatch'
  | 'Missing'
  | 'Not Applicable';

export type DelayBaselineSource =
  | 'explicit_date'
  | 'planned_ex_factory'
  | 'email_sent_date'
  | 'none';

export interface DelayBaselineInfo {
  source: DelayBaselineSource;
  baselineDateIso: string | null;
  baselineLabel: string;
  delayMinDays: number | null;
  delayMaxDays: number | null;
  projectedMinDateIso: string | null;
  projectedMaxDateIso: string | null;
  explanation: string;
}

export interface PoLineReconciliationDetail {
  poLine: PoLineRecord;
  sheetVendorMatch: VendorMatchStatus;
  extractedVendorMatch: VendorMatchStatus;
  plannedExFactory: string | null;
  latestVendorExFactory: string | null;
  actualExFactory: string | null;
  statusRaw: string | null;
  trackerVarianceDays: number | null;
  actualVarianceDays: number | null;
  projectedMinDateIso: string | null;
  projectedMaxDateIso: string | null;
  contradictions: string[];
  evidence: string[];
}

export interface PoReferenceReconciliation {
  extractedPoNumber: string;
  matchSource: 'Extracted PO Reference' | 'Open PO for Vendor (No PO Specified)';
  existsInTracker: boolean;
  matchedLines: PoLineReconciliationDetail[];
  overallVendorMatch: VendorMatchStatus;
  riskLevel: SeverityLevel;
  contradictions: string[];
  evidence: string[];
  recommendedAction: string;
}

export interface EmailReconciliationReport {
  overallRisk: SeverityLevel;
  delayBaseline: DelayBaselineInfo;
  poReconciliations: PoReferenceReconciliation[];
  unreferencedEmailNote: string | null;
  candidateVendorPos: PoLineRecord[];
  recommendedNextAction: string;
  summaryEvidence: string[];
}

export type HumanDecisionStatus =
  | 'Pending Review'
  | 'Approved'
  | 'Rejected'
  | 'Clarification Requested';

export interface EmailResponseTemplates {
  reject: string;
  requestClarification: string;
}

export interface HumanDecisionRecord {
  status: HumanDecisionStatus;
  note: string;
  emailResponse: string;
  decidedAtIso: string | null;
}

export interface EmailWipAnalysisState {
  emailRowIndex: number;
  isAnalyzing: boolean;
  error: {
    message: string;
    code?: string;
    modelAttempted: string;
    alternativeFreeTierModel?: FreeTierGeminiModel | null;
  } | null;
  modelUsed: FreeTierGeminiModel | null;
  analyzedAtIso: string | null;
  extraction: EmailExtractionResult | null;
  rawJsonText: string | null;
  responseTemplates: EmailResponseTemplates | null;
  reconciliation: EmailReconciliationReport | null;
  decision: HumanDecisionRecord;
}

export type DataQualityExceptionType =
  | 'Missing Required Field'
  | 'Invalid or Inconsistent Date'
  | 'Ex-Factory Before PO Date'
  | 'Compressed Lead Time'
  | 'Early Delay Risk'
  | 'Country-Name Inconsistency'
  | 'Suspicious Duty-Rate Scale'
  | 'Duplicate PO Number'
  | 'Exact Duplicate Row'
  | 'Vendor Not Found'
  | 'Stale Vendor Capacity'
  | 'Suspicious Numeric Value';

export type EarlyDelayHorizon = '14d' | '30d' | 'all';

export interface EarlyDelaySignal {
  code:
    | 'COMPRESSED_LEAD_TIME'
    | 'TRACKER_SLIP'
    | 'CAPACITY_SATURATION'
    | 'LOW_ON_TIME_RATE'
    | 'SILENT_VENDOR'
    | 'SIBLING_SLIPPAGE'
    | 'PRIOR_AIR_EXPEDITE'
    | 'MAIL_SYNC_RISK'
    | 'UNANALYSED_EMAIL'
    | 'IMMINENT_DUE'
    | 'OVERDUE';
  label: string;
  detail: string;
  points: number;
  severity: SeverityLevel;
}

export interface EarlyDelayRiskItem {
  poLine: PoLineRecord;
  daysUntilPlanned: number;
  plannedIso: string;
  plannedWindowDays: number | null;
  quotedLeadTimeDays: number | null;
  trackerSlipDays: number | null;
  vendorBookedLoad: number | null;
  vendorOnTimeRate: number | null;
  vendorEmailCount: number;
  vendorAnalyzedEmailCount: number;
  linkedEmailRowIndex: number | null;
  riskScore: number;
  riskLevel: SeverityLevel;
  signals: EarlyDelaySignal[];
}

export type ExceptionReviewStatus =
  | 'Pending'
  | 'Accepted'
  | 'Rejected'
  | 'Investigation Required';

export interface DataQualityException {
  id: string;
  sourceSheet: 'PO Lines' | 'Vendor Master';
  rowIndex: number;
  relatedRowIndices?: number[];
  poNumber: string | null;
  vendor: string | null;
  country: string | null;
  fieldName: string;
  originalValue: string;
  proposedNormalizedValue: string | null;
  exceptionType: DataQualityExceptionType;
  severity: 'Critical' | 'Warning';
  explanation: string;
  recommendedAction: string;
}

export interface ExceptionReviewDecision {
  status: ExceptionReviewStatus;
  note: string;
  updatedAtIso: string;
}

export interface DataQualitySummaryByType {
  exceptionType: DataQualityExceptionType;
  total: number;
  critical: number;
  warning: number;
}

export interface DataQualityReport {
  asOfDateIso: string;
  exceptions: DataQualityException[];
  totalCount: number;
  criticalCount: number;
  warningCount: number;
  byType: DataQualitySummaryByType[];
  uniqueVendors: string[];
  uniqueCountries: string[];
  repeatedStyleNote: {
    repeatedStyleCount: number;
    sampleStyles: string[];
  };
}

export type ActivityEventType =
  | 'Email analysed'
  | 'PO matched'
  | 'Discrepancy detected'
  | 'Exception created'
  | 'Human review completed';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestampIso: string;
  summary: string;
  detail: string;
  targetSection: NavSection;
  targetEmailRowIndex?: number;
  targetExceptionKey?: string;
}
