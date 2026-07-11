import { GoogleGenerativeAI, Schema, SchemaType } from '@google/generative-ai';
import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn("WARNING: GEMINI_API_KEY is not defined in the environment.");
}

const genAI = new GoogleGenerativeAI(apiKey || "");

// ─── Schema for one CRM record ───────────────────────────────────────────────
const crmRecordSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    created_at: {
      type: SchemaType.STRING,
      description:
        "Lead creation timestamp. Format: YYYY-MM-DD HH:mm:ss. Must be parsable by JavaScript new Date(). " +
        "If the source column is a date, normalize it to this format. " +
        "If missing or unparseable, use today's date in the same format."
    },
    name: {
      type: SchemaType.STRING,
      description:
        "Full name of the lead. Combine first and last name columns if necessary. " +
        "Look for columns like: name, full_name, first_name+last_name, contact_name, person_name, client_name."
    },
    email: {
      type: SchemaType.STRING,
      description:
        "Primary email address. If multiple emails exist, place the FIRST one here and append the rest to crm_note. " +
        "Look for columns like: email, email_address, e-mail, primary_email, work_email, contact_email."
    },
    country_code: {
      type: SchemaType.STRING,
      description:
        "International dial code extracted from a phone number (e.g. +91, +1, +44). " +
        "If the phone includes a country code prefix, extract it here. " +
        "Look for columns like: country_code, dial_code, phone_prefix."
    },
    mobile_without_country_code: {
      type: SchemaType.STRING,
      description:
        "Mobile/phone number digits ONLY, without country code or formatting symbols. " +
        "Strip +91, spaces, dashes, parentheses. Keep only digits. " +
        "If multiple phone numbers exist, use the FIRST mobile; append the rest to crm_note. " +
        "Look for columns like: mobile, phone, phone_number, cell, contact_number, telephone, whatsapp."
    },
    company: {
      type: SchemaType.STRING,
      description:
        "Company or organization name. " +
        "Look for: company, company_name, organization, employer, firm, business_name, agency."
    },
    city: {
      type: SchemaType.STRING,
      description:
        "City of the lead. Extract from location/address fields if not standalone. " +
        "Look for: city, town, locality, municipality."
    },
    state: {
      type: SchemaType.STRING,
      description:
        "State or province of the lead. " +
        "Look for: state, province, region, state_name."
    },
    country: {
      type: SchemaType.STRING,
      description:
        "Country of the lead. " +
        "Look for: country, country_name, nation."
    },
    lead_owner: {
      type: SchemaType.STRING,
      description:
        "The person responsible for this lead (email or name). " +
        "Look for: lead_owner, owner, assigned_to, sales_rep, agent, responsible_person."
    },
    crm_status: {
      type: SchemaType.STRING,
      description:
        "CRM lead status. MUST be EXACTLY one of these four values (case-sensitive): " +
        "GOOD_LEAD_FOLLOW_UP, DID_NOT_CONNECT, BAD_LEAD, SALE_DONE. " +
        "Map based on meaning: " +
        "'interested', 'warm', 'follow up', 'callback', 'hot' → GOOD_LEAD_FOLLOW_UP; " +
        "'no answer', 'busy', 'not reachable', 'call later', 'voicemail', 'switched off' → DID_NOT_CONNECT; " +
        "'not interested', 'cold', 'spam', 'junk', 'do not contact', 'invalid' → BAD_LEAD; " +
        "'closed', 'won', 'deal done', 'converted', 'purchased', 'sale', 'sold' → SALE_DONE. " +
        "Default: GOOD_LEAD_FOLLOW_UP if unclear."
    },
    crm_note: {
      type: SchemaType.STRING,
      description:
        "Combined remarks, notes, and overflow data. Include: " +
        "1. Any remarks, comments, follow-up notes, or additional context from the record. " +
        "2. Extra email addresses (2nd email onwards). " +
        "3. Extra phone numbers (2nd phone onwards). " +
        "4. Any relevant information that doesn't fit other fields. " +
        "Format overflow data clearly, e.g.: 'Extra email: x@y.com | Extra phone: 9876543210 | Note: Interested in premium plan'."
    },
    data_source: {
      type: SchemaType.STRING,
      description:
        "Lead acquisition source. MUST be EXACTLY one of these (case-sensitive): " +
        "leads_on_demand, meridian_tower, eden_park, varah_swamy, sarjapur_plots. " +
        "Match intelligently: 'Meridian Tower', 'meridian-tower', 'Meridian' → meridian_tower; " +
        "'Eden Park', 'eden-park' → eden_park; " +
        "'Varah Swamy', 'varah_swamy' → varah_swamy; " +
        "'Sarjapur Plots', 'sarjapur', 'Sarjapur Road' → sarjapur_plots; " +
        "'leads on demand', 'LOD' → leads_on_demand. " +
        "Leave EMPTY string if none match confidently."
    },
    possession_time: {
      type: SchemaType.STRING,
      description:
        "Property possession timeframe or preferred move-in period. " +
        "Look for: possession_time, possession, move_in, move_in_date, handover_date, ready_by."
    },
    description: {
      type: SchemaType.STRING,
      description:
        "Additional description, property requirements, or buyer preferences. " +
        "Look for: description, requirements, notes, property_type, budget, preferences, comments, requirement_details."
    }
  },
  required: []
};

const responseSchema: Schema = {
  type: SchemaType.OBJECT,
  properties: {
    records: {
      type: SchemaType.ARRAY,
      description:
        "Array of mapped CRM lead records. Must contain EXACTLY as many items as there are input rows (one-to-one mapping).",
      items: crmRecordSchema
    }
  },
  required: ["records"]
};

// ─── CRMLead Interface ────────────────────────────────────────────────────────
export interface CRMLead {
  created_at?: string;
  name?: string;
  email?: string;
  country_code?: string;
  mobile_without_country_code?: string;
  company?: string;
  city?: string;
  state?: string;
  country?: string;
  lead_owner?: string;
  crm_status?: 'GOOD_LEAD_FOLLOW_UP' | 'DID_NOT_CONNECT' | 'BAD_LEAD' | 'SALE_DONE';
  crm_note?: string;
  data_source?: 'leads_on_demand' | 'meridian_tower' | 'eden_park' | 'varah_swamy' | 'sarjapur_plots' | '';
  possession_time?: string;
  description?: string;
}

export interface MappingResult {
  records: CRMLead[];
}

// ─── System Instruction ───────────────────────────────────────────────────────
const SYSTEM_INSTRUCTION = `You are an expert CRM data normalization agent for GrowEasy, a real estate CRM platform.

Your job is to receive raw CSV row data that may come from any source — Facebook Lead Ads, Google Ads, real estate portals, sales teams, Excel exports, or manual entry — and convert each row into a structured GrowEasy CRM lead record.

Core Principles:
- Column names vary wildly between sources. You must infer column meaning from context, not just literal names.
- You must return EXACTLY one output record for EVERY input row, preserving order.
- Be aggressive in extracting any useful information. Do not leave fields empty if the data is clearly present.
- All string values must be clean — trimmed, no extra whitespace, no line breaks (use \\n if needed in crm_note).
- Phone numbers: strip country code (+91, +1 etc.) into country_code field; keep only digits in mobile_without_country_code.
- If a record has multiple emails: first email → email field; rest → crm_note.
- If a record has multiple phones: first phone → mobile_without_country_code; rest → crm_note.
- crm_status MUST be one of the exact allowed values. Never invent other statuses.
- data_source MUST be one of the exact allowed values, or empty string.
- created_at must be in YYYY-MM-DD HH:mm:ss format and parseable by JavaScript new Date().`;

/**
 * Maps a batch of raw CSV rows to GrowEasy CRM leads using Gemini AI.
 * Uses structured JSON output mode for deterministic, schema-compliant responses.
 */
export async function mapBatchToCRM(rows: any[], headers: string[]): Promise<CRMLead[]> {
  if (rows.length === 0) return [];

  const model = genAI.getGenerativeModel({
    model: "gemini-1.5-flash",
    systemInstruction: SYSTEM_INSTRUCTION,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: responseSchema,
      temperature: 0.05, // Near-zero temperature for maximum consistency and accuracy
      topP: 0.9,
    }
  });

  const prompt = buildPrompt(rows, headers);

  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text();
    const parsed: MappingResult = JSON.parse(text);
    const records = parsed.records || [];

    // Safety: If AI returned fewer records than input rows, pad with empty records
    while (records.length < rows.length) {
      records.push({});
    }
    // Trim to exact count in case AI returned extras
    return records.slice(0, rows.length);
  } catch (error) {
    console.error("Error in Gemini batch mapping:", error);
    throw error;
  }
}

function buildPrompt(rows: any[], headers: string[]): string {
  const today = new Date().toISOString().replace('T', ' ').substring(0, 19);

  return `
## Task
Map each of the ${rows.length} raw CSV row(s) into GrowEasy CRM format.
Return EXACTLY ${rows.length} record(s) in the "records" array, in the same order as the input.

## CSV Metadata
- Source Headers: ${JSON.stringify(headers)}
- Today's Date (use as fallback for created_at): ${today}
- Number of rows to process: ${rows.length}

## Raw Input Rows
${JSON.stringify(rows, null, 2)}

## Critical Reminders
1. crm_status must be one of: GOOD_LEAD_FOLLOW_UP | DID_NOT_CONNECT | BAD_LEAD | SALE_DONE
2. data_source must be one of: leads_on_demand | meridian_tower | eden_park | varah_swamy | sarjapur_plots | (empty)
3. mobile_without_country_code: digits only (no +, spaces, dashes, parentheses)
4. created_at format: YYYY-MM-DD HH:mm:ss
5. Multiple emails/phones: first goes in main field, extras appended to crm_note
6. Return EXACTLY ${rows.length} records — one per input row.
`.trim();
}
