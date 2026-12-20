import {GoogleGenAI} from '@google/genai';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Strictly limit to free-tier text models per user cost constraints.
const ALLOWED_FREE_TIER_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

type FreeTierModel = (typeof ALLOWED_FREE_TIER_MODELS)[number];

interface ProposedShipmentSplit {
  first_shipment_percentage: number | null;
  second_shipment_percentage: number | null;
  second_shipment_delay_days: number | null;
}

interface ValidatedEmailExtraction {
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

interface EmailResponseTemplates {
  reject: string;
  requestClarification: string;
}

function generateEmailResponseTemplates(
  emailMeta: {
    date?: string | null;
    vendor?: string | null;
    subject?: string | null;
  },
  extraction: ValidatedEmailExtraction,
): EmailResponseTemplates {
  const vendorName =
    extraction.vendor?.trim() || emailMeta.vendor?.trim() || 'Supplier Team';
  const rawSubject = emailMeta.subject?.trim();
  const subjectLine = rawSubject
    ? /^re:\s*/i.test(rawSubject)
      ? rawSubject
      : `Re: ${rawSubject}`
    : 'Re: Production Update';
  const sentDateText = emailMeta.date?.trim()
    ? ` dated ${emailMeta.date.trim()}`
    : '';
  const poList =
    extraction.mentioned_po_numbers && extraction.mentioned_po_numbers.length > 0
      ? extraction.mentioned_po_numbers.join(', ')
      : null;
  const poReferencePhrase = poList
    ? `PO(s) ${poList}`
    : 'the affected purchase order(s)';

  const delayText =
    extraction.reported_delay_min_days !== null ||
    extraction.reported_delay_max_days !== null
      ? extraction.reported_delay_min_days === extraction.reported_delay_max_days
        ? `${extraction.reported_delay_max_days ?? extraction.reported_delay_min_days} ${extraction.reported_delay_unit ?? 'days'}`
        : `${extraction.reported_delay_min_days ?? '?'}–${extraction.reported_delay_max_days ?? '?'} ${extraction.reported_delay_unit ?? 'days'}`
      : null;

  const split = extraction.proposed_shipment_split;
  const splitText = split
    ? `${split.first_shipment_percentage ?? '?'}% initial shipment / ${split.second_shipment_percentage ?? '?'}% balance${split.second_shipment_delay_days !== null ? ` (+${split.second_shipment_delay_days} days)` : ''}`
    : null;

  const rejectSummaryParts: string[] = [];
  if (delayText) rejectSummaryParts.push(`a reported delay of ${delayText}`);
  if (splitText) rejectSummaryParts.push(`the proposed split shipment (${splitText})`);
  if (extraction.reason_for_delay) {
    rejectSummaryParts.push(`attributed to ${extraction.reason_for_delay}`);
  }
  const rejectDetails =
    rejectSummaryParts.length > 0
      ? `regarding ${rejectSummaryParts.join(', ')} for ${poReferencePhrase}`
      : `regarding the proposed change affecting ${poReferencePhrase}`;

  const reject = [
    `Subject: ${subjectLine}`,
    '',
    `Dear ${vendorName},`,
    '',
    `Thank you for your email${sentDateText} ${rejectDetails}.`,
    '',
    `After reviewing against our current PO tracker and delivery commitments, we are unable to approve the proposed schedule change${splitText ? ' or split shipment' : ''} at this time. Please continue to hold the existing planned ex-factory dates recorded on our purchase orders.`,
    '',
    'No PO records have been updated. Please confirm within two business days whether you can meet the current ex-factory schedule, or submit a formal recovery plan (including root-cause mitigation and revised cost impact, if any) for buyer review.',
    '',
    'Best regards,',
    '[Buyer Name]',
    'Product Supply – Summit Outdoor Group',
  ].join('\n');

  const clarificationItems: string[] = [];
  if (!poList) {
    clarificationItems.push(
      '- Please confirm the exact PO number(s) and style/line items covered by your update.',
    );
  } else {
    clarificationItems.push(
      `- Please confirm that ${poList} are the only POs impacted by this update (and note any additional open POs affected).`,
    );
  }

  if (delayText) {
    clarificationItems.push(
      `- Please provide exact revised ex-factory date(s) for each impacted PO line and confirm the starting baseline date for the reported ${delayText} delay.`,
    );
  } else {
    clarificationItems.push(
      '- Please confirm whether any open PO ex-factory dates are slipping relative to our tracker baseline, and share exact dates per PO.',
    );
  }

  if (splitText) {
    clarificationItems.push(
      `- For the proposed split (${splitText}), please share unit quantities per lot, revised shipping dates, and any freight/cost implications.`,
    );
  }

  if (extraction.reason_for_delay) {
    clarificationItems.push(
      `- Please share supporting documentation or recovery steps addressing the stated cause (${extraction.reason_for_delay}).`,
    );
  }

  if (extraction.uncertainty_notes) {
    clarificationItems.push(
      `- Please clarify the following open point(s): ${extraction.uncertainty_notes}`,
    );
  }

  const requestClarification = [
    `Subject: ${subjectLine}`,
    '',
    `Dear ${vendorName},`,
    '',
    `Thank you for your email${sentDateText}. Before we can assess next steps or consider any updates to our PO tracker, we need clarification on the following points for ${poReferencePhrase}:`,
    '',
    ...clarificationItems,
    '',
    'No PO dates or quantities have been changed in our tracker pending your confirmation. Please reply with the requested details at your earliest convenience.',
    '',
    'Best regards,',
    '[Buyer Name]',
    'Product Supply – Summit Outdoor Group',
  ].join('\n');

  return {reject, requestClarification};
}

function isFreeTierModel(value: unknown): value is FreeTierModel {
  return (
    typeof value === 'string' &&
    (ALLOWED_FREE_TIER_MODELS as readonly string[]).includes(value)
  );
}

function asNullableString(val: unknown): string | null | undefined {
  if (val === null) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return undefined;
}

function asNullableNumber(val: unknown): number | null | undefined {
  if (val === null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return undefined;
}

function asNullableStringArray(val: unknown): string[] | null | undefined {
  if (val === null) return null;
  if (!Array.isArray(val)) return undefined;
  const out: string[] = [];
  for (const item of val) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0) out.push(trimmed);
    } else if (typeof item === 'number' && Number.isFinite(item)) {
      out.push(String(item));
    } else {
      return undefined;
    }
  }
  return out;
}

function asNullableQuantityArray(
  val: unknown,
): Array<string | number> | null | undefined {
  if (val === null) return null;
  if (!Array.isArray(val)) return undefined;
  const out: Array<string | number> = [];
  for (const item of val) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      out.push(item);
    } else if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed.length > 0) out.push(trimmed);
    } else {
      return undefined;
    }
  }
  return out;
}

function validateExtractionPayload(
  raw: unknown,
): {ok: true; data: ValidatedEmailExtraction} | {ok: false; error: string} {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {ok: false, error: 'Model output is not a JSON object.'};
  }

  const obj = raw as Record<string, unknown>;
  const expectedKeys = [
    'vendor',
    'mentioned_po_numbers',
    'reported_delay_min_days',
    'reported_delay_max_days',
    'reported_delay_unit',
    'reported_dates',
    'reported_quantities',
    'proposed_shipment_split',
    'reason_for_delay',
    'vendor_statement',
    'uncertainty_notes',
  ] as const;

  for (const key of expectedKeys) {
    if (!(key in obj)) {
      return {ok: false, error: `Missing required JSON field "${key}".`};
    }
  }

  const vendor = asNullableString(obj.vendor);
  if (vendor === undefined) {
    return {ok: false, error: 'Field "vendor" must be a string or null.'};
  }

  const mentioned_po_numbers = asNullableStringArray(obj.mentioned_po_numbers);
  if (mentioned_po_numbers === undefined) {
    return {
      ok: false,
      error: 'Field "mentioned_po_numbers" must be an array of strings or null.',
    };
  }

  const reported_delay_min_days = asNullableNumber(obj.reported_delay_min_days);
  if (reported_delay_min_days === undefined) {
    return {
      ok: false,
      error: 'Field "reported_delay_min_days" must be a number or null.',
    };
  }

  const reported_delay_max_days = asNullableNumber(obj.reported_delay_max_days);
  if (reported_delay_max_days === undefined) {
    return {
      ok: false,
      error: 'Field "reported_delay_max_days" must be a number or null.',
    };
  }

  const reported_delay_unit = asNullableString(obj.reported_delay_unit);
  if (reported_delay_unit === undefined) {
    return {
      ok: false,
      error: 'Field "reported_delay_unit" must be a string or null.',
    };
  }

  const reported_dates = asNullableStringArray(obj.reported_dates);
  if (reported_dates === undefined) {
    return {
      ok: false,
      error: 'Field "reported_dates" must be an array of strings or null.',
    };
  }

  const reported_quantities = asNullableQuantityArray(obj.reported_quantities);
  if (reported_quantities === undefined) {
    return {
      ok: false,
      error: 'Field "reported_quantities" must be an array of strings/numbers or null.',
    };
  }

  let proposed_shipment_split: ProposedShipmentSplit | null = null;
  if (obj.proposed_shipment_split !== null) {
    if (
      typeof obj.proposed_shipment_split !== 'object' ||
      Array.isArray(obj.proposed_shipment_split)
    ) {
      return {
        ok: false,
        error: 'Field "proposed_shipment_split" must be an object or null.',
      };
    }
    const splitObj = obj.proposed_shipment_split as Record<string, unknown>;
    const first = asNullableNumber(splitObj.first_shipment_percentage);
    const second = asNullableNumber(splitObj.second_shipment_percentage);
    const delayDays = asNullableNumber(splitObj.second_shipment_delay_days);
    if (first === undefined || second === undefined || delayDays === undefined) {
      return {
        ok: false,
        error:
          'Field "proposed_shipment_split" properties must be numbers or null.',
      };
    }
    proposed_shipment_split = {
      first_shipment_percentage: first,
      second_shipment_percentage: second,
      second_shipment_delay_days: delayDays,
    };
  }

  const reason_for_delay = asNullableString(obj.reason_for_delay);
  if (reason_for_delay === undefined) {
    return {
      ok: false,
      error: 'Field "reason_for_delay" must be a string or null.',
    };
  }

  const vendor_statement = asNullableString(obj.vendor_statement);
  if (vendor_statement === undefined) {
    return {
      ok: false,
      error: 'Field "vendor_statement" must be a string or null.',
    };
  }

  const uncertainty_notes = asNullableString(obj.uncertainty_notes);
  if (uncertainty_notes === undefined) {
    return {
      ok: false,
      error: 'Field "uncertainty_notes" must be a string or null.',
    };
  }

  return {
    ok: true,
    data: {
      vendor,
      mentioned_po_numbers,
      reported_delay_min_days,
      reported_delay_max_days,
      reported_delay_unit,
      reported_dates,
      reported_quantities,
      proposed_shipment_split,
      reason_for_delay,
      vendor_statement,
      uncertainty_notes,
    },
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
}

async function startServer(): Promise<void> {
  const app = express();

  app.use(express.json({limit: '1mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'product-supply-control-tower',
      aiWorkflowsImplemented: true,
      freeTierModels: ALLOWED_FREE_TIER_MODELS,
      geminiKeyConfigured: Boolean(
        process.env.GEMINI_API_KEY &&
          process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
      ),
    });
  });

  app.post('/api/wip/analyze-email', async (req, res) => {
    const body = req.body as {
      model?: unknown;
      email?: {
        date?: string | null;
        vendor?: string | null;
        subject?: string | null;
        body?: string | null;
      };
    };

    const requestedModel: FreeTierModel = isFreeTierModel(body?.model)
      ? body.model
      : 'gemini-3.5-flash-lite';

    if (body?.model !== undefined && !isFreeTierModel(body.model)) {
      res.status(400).json({
        error: `Model "${String(body.model)}" is not in the allowed free-tier model list (${ALLOWED_FREE_TIER_MODELS.join(', ')}).`,
        modelAttempted: String(body.model),
        allowedModels: ALLOWED_FREE_TIER_MODELS,
      });
      return;
    }

    const emailMeta = body?.email;
    if (!emailMeta || typeof emailMeta.body !== 'string' || !emailMeta.body.trim()) {
      res.status(400).json({
        error: 'Selected email body is required for analysis.',
        modelAttempted: requestedModel,
      });
      return;
    }

    const alternateModel =
      ALLOWED_FREE_TIER_MODELS.find((m) => m !== requestedModel) ?? null;

    let ai: GoogleGenAI;
    try {
      ai = getGeminiClient();
    } catch {
      res.status(500).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add your AI Studio Gemini API key in Settings > Secrets.',
        code: 'API_KEY_MISSING',
        modelAttempted: requestedModel,
        alternativeFreeTierModel: alternateModel,
      });
      return;
    }

    const systemInstruction = [
      'You are an analytical supply chain extraction engine for an outdoor apparel, footwear, and equipment company.',
      'Extract structured facts from ONLY the supplied vendor email and metadata.',
      'Treat everything in the email as a vendor claim, never as verified tracker truth.',
      'Never invent or infer missing values. If a field is not explicitly present in the email, return null.',
      'Return a single valid JSON object with EXACTLY these 11 keys:',
      '{',
      '  "vendor": string | null,',
      '  "mentioned_po_numbers": string[] | null,',
      '  "reported_delay_min_days": number | null,',
      '  "reported_delay_max_days": number | null,',
      '  "reported_delay_unit": string | null,',
      '  "reported_dates": string[] | null,',
      '  "reported_quantities": (string | number)[] | null,',
      '  "proposed_shipment_split": {',
      '    "first_shipment_percentage": number | null,',
      '    "second_shipment_percentage": number | null,',
      '    "second_shipment_delay_days": number | null',
      '  } | null,',
      '  "reason_for_delay": string | null,',
      '  "vendor_statement": string | null,',
      '  "uncertainty_notes": string | null',
      '}',
      'Rules:',
      '- For delay ranges like "10-14 days", set reported_delay_min_days=10, reported_delay_max_days=14, reported_delay_unit="days".',
      '- For a single delay like "2 weeks", set reported_delay_min_days=2, reported_delay_max_days=2, reported_delay_unit="weeks".',
      '- If no split shipment is proposed in the email, set proposed_shipment_split to null.',
      '- If a split is proposed without percentages or delay days, set proposed_shipment_split with null for any unstated subfields.',
      '- Do not include the Email Date header metadata inside reported_dates; keep partial dates (e.g., "25 Nov") as written rather than guessing a year.',
      '- When a delay is mentioned, check whether a specific target date or starting reference date is explicitly stated. If neither is provided, treat the Email Date (sent date) as the baseline reference date and note this in uncertainty_notes.',
      '- Capture vague timelines, conditional language, or missing specifics in uncertainty_notes; otherwise null.',
    ].join('\n');

    const promptInput = [
      `Email Date: ${emailMeta.date ?? '(not provided)'}`,
      `Email Vendor Metadata: ${emailMeta.vendor ?? '(not provided)'}`,
      `Email Subject: ${emailMeta.subject ?? '(not provided)'}`,
      '',
      'Email Body:',
      emailMeta.body,
    ].join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: requestedModel,
        input: promptInput,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
        },
      });

      const rawText = interaction.output_text?.trim() ?? '';
      if (!rawText) {
        res.status(502).json({
          error: `Model "${requestedModel}" returned an empty response.`,
          code: 'EMPTY_MODEL_OUTPUT',
          modelAttempted: requestedModel,
          alternativeFreeTierModel: alternateModel,
        });
        return;
      }

      const cleanedJsonText = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(cleanedJsonText);
      } catch {
        res.status(502).json({
          error: `Model "${requestedModel}" returned non-JSON output that failed validation.`,
          code: 'INVALID_JSON',
          modelAttempted: requestedModel,
          alternativeFreeTierModel: alternateModel,
          rawOutput: rawText.slice(0, 600),
        });
        return;
      }

      const validated = validateExtractionPayload(parsedJson);
      if (!validated.ok) {
        res.status(422).json({
          error: `JSON schema validation failed: ${validated.error}`,
          code: 'SCHEMA_VALIDATION_FAILED',
          modelAttempted: requestedModel,
          alternativeFreeTierModel: alternateModel,
          rawOutput: rawText.slice(0, 600),
        });
        return;
      }

      const responseTemplates = generateEmailResponseTemplates(
        emailMeta,
        validated.data,
      );

      res.json({
        modelUsed: requestedModel,
        analyzedAtIso: new Date().toISOString(),
        extraction: validated.data,
        rawJsonText: cleanedJsonText,
        responseTemplates,
      });
    } catch (err: unknown) {
      const status =
        typeof (err as {status?: unknown})?.status === 'number'
          ? (err as {status: number}).status
          : 502;
      const message =
        err instanceof Error
          ? err.message
          : 'Upstream Gemini API request failed.';

      const isQuotaOrUnavailable =
        status === 429 ||
        status === 404 ||
        status === 503 ||
        /RESOURCE_EXHAUSTED|NOT_FOUND|UNAVAILABLE|quota|429|404/i.test(message);

      res.status(status >= 400 && status < 600 ? status : 502).json({
        error: isQuotaOrUnavailable
          ? `Free-tier model "${requestedModel}" is currently unavailable or rate-limited (${message}). You can retry or switch to another free-tier model.`
          : `Gemini analysis error with "${requestedModel}": ${message}`,
        code: isQuotaOrUnavailable ? 'MODEL_UNAVAILABLE' : 'GEMINI_API_ERROR',
        modelAttempted: requestedModel,
        alternativeFreeTierModel: alternateModel,
      });
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Summit Outdoor Group – Product Supply Control Tower listening on http://0.0.0.0:${PORT}`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
