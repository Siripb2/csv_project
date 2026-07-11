import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import multer from 'multer';
import csv from 'csv-parser';
import { Readable } from 'stream';
import dotenv from 'dotenv';
import { mapBatchToCRM, CRMLead } from './services/geminiService';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ─── File Upload Config ───────────────────────────────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'text/csv' || file.originalname.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV files are accepted.'));
    }
  },
});

// ─── Validation Constants ─────────────────────────────────────────────────────
const ALLOWED_STATUSES = new Set(['GOOD_LEAD_FOLLOW_UP', 'DID_NOT_CONNECT', 'BAD_LEAD', 'SALE_DONE']);
const ALLOWED_SOURCES  = new Set(['leads_on_demand', 'meridian_tower', 'eden_park', 'varah_swamy', 'sarjapur_plots']);

// ─── Helper: Validate & Sanitize CRM Leads ───────────────────────────────────
function validateAndClean(
  leads: CRMLead[],
  originalRows: Record<string, string>[]
): { imported: CRMLead[]; skipped: Array<{ row: any; reason: string; partiallyMapped: any }> } {
  const imported: CRMLead[] = [];
  const skipped: Array<{ row: any; reason: string; partiallyMapped: any }> = [];

  leads.forEach((lead, index) => {
    const original = originalRows[index] || {};

    // Rule: must have email OR mobile
    const email  = lead.email?.trim() || '';
    const mobile = lead.mobile_without_country_code?.trim() || '';

    if (!email && !mobile) {
      skipped.push({ row: original, reason: 'Missing both email and mobile number', partiallyMapped: lead });
      return;
    }

    // Normalize created_at
    let createdAt = lead.created_at?.trim() || '';
    if (!createdAt || isNaN(new Date(createdAt).getTime())) {
      createdAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
    }

    // Enforce CRM status
    const status: any = ALLOWED_STATUSES.has(lead.crm_status || '')
      ? lead.crm_status
      : 'GOOD_LEAD_FOLLOW_UP';

    // Enforce data source
    const source: any = ALLOWED_SOURCES.has(lead.data_source || '')
      ? lead.data_source
      : '';

    imported.push({
      created_at:                    createdAt,
      name:                          lead.name?.trim()                          || 'Unknown',
      email,
      country_code:                  lead.country_code?.trim()                  || '',
      mobile_without_country_code:   mobile,
      company:                       lead.company?.trim()                       || '',
      city:                          lead.city?.trim()                          || '',
      state:                         lead.state?.trim()                         || '',
      country:                       lead.country?.trim()                       || '',
      lead_owner:                    lead.lead_owner?.trim()                    || '',
      crm_status:                    status,
      crm_note:                      lead.crm_note?.trim()                      || '',
      data_source:                   source,
      possession_time:               lead.possession_time?.trim()               || '',
      description:                   lead.description?.trim()                   || '',
    });
  });

  return { imported, skipped };
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// Health check
app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/**
 * POST /api/upload
 * Accepts a CSV file, parses it, and returns headers + rows.
 * No AI processing at this stage.
 */
app.post(
  '/api/upload',
  upload.single('file'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }

      const results: Record<string, string>[] = [];
      let headers: string[] = [];

      const readable = Readable.from(req.file.buffer);

      await new Promise<void>((resolve, reject) => {
        readable
          .pipe(csv())
          .on('headers', (detectedHeaders: string[]) => {
            headers = detectedHeaders.map((h: string) => h.trim());
          })
          .on('data', (row: Record<string, string>) => {
            const clean: Record<string, string> = {};
            for (const key in row) {
              clean[key.trim()] = (row[key] || '').trim();
            }
            results.push(clean);
          })
          .on('end', resolve)
          .on('error', reject);
      });

      res.json({ headers, rows: results, totalRows: results.length });
    } catch (err: any) {
      console.error('[/api/upload] Error:', err.message);
      res.status(500).json({ error: err.message || 'Failed to parse CSV file.' });
    }
  }
);

/**
 * POST /api/import-batch
 * Accepts a batch of rows + headers, calls AI to map them to CRM format.
 * Used by the frontend for incremental (streaming) processing.
 */
app.post('/api/import-batch', async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows, headers } = req.body;

    if (!Array.isArray(rows))    { res.status(400).json({ error: 'rows must be an array.'    }); return; }
    if (!Array.isArray(headers)) { res.status(400).json({ error: 'headers must be an array.' }); return; }
    if (rows.length === 0)       { res.json({ imported: [], skipped: [] }); return; }

    const mapped = await mapBatchToCRM(rows, headers);
    const { imported, skipped } = validateAndClean(mapped, rows);

    res.json({ imported, skipped });
  } catch (err: any) {
    console.error('[/api/import-batch] Error:', err.message);
    res.status(500).json({ error: err.message || 'AI batch processing failed.' });
  }
});

/**
 * POST /api/import
 * Accepts all rows at once, splits into batches internally, processes sequentially.
 * Alternative single-call API for non-streaming usage.
 */
app.post('/api/import', async (req: Request, res: Response): Promise<void> => {
  try {
    const { rows, headers } = req.body;

    if (!Array.isArray(rows))    { res.status(400).json({ error: 'rows must be an array.'    }); return; }
    if (!Array.isArray(headers)) { res.status(400).json({ error: 'headers must be an array.' }); return; }

    const BATCH_SIZE = 15;
    const allImported: CRMLead[] = [];
    const allSkipped: any[]      = [];

    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const batch = rows.slice(i, i + BATCH_SIZE);
      try {
        const mapped = await mapBatchToCRM(batch, headers);
        const { imported, skipped } = validateAndClean(mapped, batch);
        allImported.push(...imported);
        allSkipped.push(...skipped);
      } catch (err: any) {
        console.error(`[/api/import] Batch ${i}–${i + BATCH_SIZE - 1} failed:`, err.message);
        batch.forEach(row => allSkipped.push({
          row,
          reason: `AI processing error: ${err.message || 'unknown'}`,
          partiallyMapped: null,
        }));
      }
    }

    res.json({
      imported:       allImported,
      skipped:        allSkipped,
      totalImported:  allImported.length,
      totalSkipped:   allSkipped.length,
      totalProcessed: rows.length,
    });
  } catch (err: any) {
    console.error('[/api/import] Error:', err.message);
    res.status(500).json({ error: err.message || 'Import failed.' });
  }
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[Global Error]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error.' });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
  console.log(`   Gemini Key: ${process.env.GEMINI_API_KEY ? '✓ Set' : '✗ Missing!'}`);
});
