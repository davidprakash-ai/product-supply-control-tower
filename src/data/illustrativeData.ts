import type {PlannedQualityRule} from '../types/supply';

export const COMPANY_NAME = 'Summit Outdoor Group';

export const PLANNED_QUALITY_RULES: PlannedQualityRule[] = [
  {
    ruleId: 'DQ-01',
    category: 'Suspicious Date Values',
    severity: 'Critical',
    description:
      'Flags sentinel dates (e.g. 1900-01-01), out-of-range years, or unparseable date strings without altering the original cell value.',
    masterComparison: 'Cross-checked against PO Date and Vendor Master Quoted Lead Time.',
  },
  {
    ruleId: 'DQ-02',
    category: 'Country Name Normalization',
    severity: 'Warning',
    description:
      'Detects non-standard abbreviations, spacing variants, and misspellings while keeping the original Factory Country value separate.',
    masterComparison: 'Validated against Vendor Master Country.',
  },
  {
    ruleId: 'DQ-03',
    category: 'Duty-Rate Scale Anomalies',
    severity: 'Critical',
    description:
      'Identifies potential decimal vs. percentage scale differences (e.g. 0.20 vs 20%) without automatically converting or overwriting the value.',
    masterComparison: 'Checked against division HTS tariff reference range.',
  },
  {
    ruleId: 'DQ-04',
    category: 'Missing Required Fields',
    severity: 'Warning',
    description:
      'Retains PO rows with missing values (such as blank Duty Rate, Planned Ex-Factory, or Status) and flags every missing column.',
    masterComparison: 'Schema completeness audit across all 18 PO Lines columns.',
  },
  {
    ruleId: 'DQ-05',
    category: 'Duplicate PO Number Audit',
    severity: 'Critical',
    description:
      'Inspects repeated PO Numbers for conflicting metadata while explicitly allowing multiple lines to share the same Style value.',
    masterComparison: 'Primary-key & multi-line integrity check across PO Lines.',
  },
  {
    ruleId: 'DQ-06',
    category: 'Vendor Master Mismatch',
    severity: 'Warning',
    description:
      'Compares PO Lines Vendor names and Factory Country values against the Vendor Master table.',
    masterComparison: 'Exact and normalized lookup against Vendor Master.',
  },
];
