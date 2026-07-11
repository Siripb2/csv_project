'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import styles from './page.module.css';

// ─── Types ────────────────────────────────────────────────────────────────────
type Step = 'upload' | 'preview' | 'importing' | 'results';

interface CRMLead {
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
  crm_status?: string;
  crm_note?: string;
  data_source?: string;
  possession_time?: string;
  description?: string;
}

interface SkippedLead {
  row: Record<string, string>;
  reason: string;
  partiallyMapped: CRMLead | null;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const BATCH_SIZE = 15;
const PREVIEW_PAGE_SIZE = 10;

const CRM_STATUS_CHIPS: Record<string, string> = {
  GOOD_LEAD_FOLLOW_UP: styles.chipGoodLead,
  DID_NOT_CONNECT:     styles.chipDidNotConnect,
  BAD_LEAD:            styles.chipBadLead,
  SALE_DONE:           styles.chipSaleDone,
};

const CRM_STATUS_LABELS: Record<string, string> = {
  GOOD_LEAD_FOLLOW_UP: '✅ Follow Up',
  DID_NOT_CONNECT:     '📵 Did Not Connect',
  BAD_LEAD:            '❌ Bad Lead',
  SALE_DONE:           '🏆 Sale Done',
};

// ─── Helper Components ────────────────────────────────────────────────────────
function StatusChip({ status }: { status?: string }) {
  if (!status) return <span className={styles.chipBase} style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <span className={`${styles.chipBase} ${CRM_STATUS_CHIPS[status] || ''}`}>
      {CRM_STATUS_LABELS[status] || status}
    </span>
  );
}

function SourceChip({ source }: { source?: string }) {
  if (!source) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <span className={`${styles.chipBase} ${styles.chipSource}`}>
      {source.replace(/_/g, ' ')}
    </span>
  );
}

function LocationCell({ city, state, country }: { city?: string; state?: string; country?: string }) {
  const parts = [city, state, country].filter(Boolean);
  if (parts.length === 0) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
  return <span>{parts.join(', ')}</span>;
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function Home() {
  const [step, setStep] = useState<Step>('upload');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // CSV data
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState<string>('');

  // Preview pagination
  const [previewPage, setPreviewPage] = useState(1);

  // Results
  const [importedLeads, setImportedLeads] = useState<CRMLead[]>([]);
  const [skippedLeads, setSkippedLeads] = useState<SkippedLead[]>([]);
  const [activeTab, setActiveTab] = useState<'imported' | 'skipped'>('imported');

  // UI state
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Progress
  const [processedCount, setProcessedCount] = useState(0);
  const [progressText, setProgressText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync theme
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // ── Drag & Drop ────────────────────────────────
  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(e.type === 'dragenter' || e.type === 'dragover');
  }, []);

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.name.endsWith('.csv')) {
      setError('Please drop a valid .csv file.');
      return;
    }
    await uploadAndParse(file);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleFileInput = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) await uploadAndParse(file);
    // Reset input so same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Upload & Parse ─────────────────────────────
  const uploadAndParse = async (file: File) => {
    setError(null);
    setUploading(true);
    setFileName(file.name);

    const form = new FormData();
    form.append('file', file);

    try {
      const res = await fetch(`${BACKEND_URL}/api/upload`, { method: 'POST', body: form });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Upload failed (HTTP ${res.status})`);
      }
      const data = await res.json();
      setHeaders(data.headers);
      setRows(data.rows);
      setPreviewPage(1);
      setStep('preview');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown upload error.';
      setError(msg);
      setFileName('');
    } finally {
      setUploading(false);
    }
  };

  // ── AI Import (incremental batching with retry) ─
  const handleConfirmImport = async () => {
    setStep('importing');
    setProcessedCount(0);
    setError(null);
    setImportedLeads([]);
    setSkippedLeads([]);

    const total = rows.length;
    const accImported: CRMLead[] = [];
    const accSkipped: SkippedLead[] = [];

    const fetchBatchWithRetry = async (chunk: Record<string, string>[], attempt = 1): Promise<{ imported: CRMLead[]; skipped: SkippedLead[] }> => {
      try {
        const res = await fetch(`${BACKEND_URL}/api/import-batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: chunk, headers }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } catch (err) {
        if (attempt < 3) {
          setProgressText(`⚡ Retry attempt ${attempt}/3 for current batch…`);
          await new Promise(r => setTimeout(r, attempt * 1500));
          return fetchBatchWithRetry(chunk, attempt + 1);
        }
        throw err;
      }
    };

    for (let i = 0; i < total; i += BATCH_SIZE) {
      const chunk = rows.slice(i, i + BATCH_SIZE);
      const batchEnd = Math.min(i + BATCH_SIZE, total);
      setProgressText(`🤖 AI mapping rows ${i + 1}–${batchEnd} of ${total}…`);

      try {
        const result = await fetchBatchWithRetry(chunk);
        accImported.push(...result.imported);
        accSkipped.push(...result.skipped);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'unknown';
        chunk.forEach(row => accSkipped.push({
          row,
          reason: `AI batch failed after 3 retries: ${msg}`,
          partiallyMapped: null,
        }));
      }

      setProcessedCount(batchEnd);
      setImportedLeads([...accImported]);
      setSkippedLeads([...accSkipped]);
    }

    setProgressText('✅ Import complete!');
    setStep('results');
    setActiveTab(accImported.length > 0 ? 'imported' : 'skipped');
  };

  // ── Reset ──────────────────────────────────────
  const handleReset = () => {
    setStep('upload');
    setHeaders([]);
    setRows([]);
    setImportedLeads([]);
    setSkippedLeads([]);
    setError(null);
    setFileName('');
    setProcessedCount(0);
  };

  // ── Preview pagination ─────────────────────────
  const totalPreviewPages = Math.max(1, Math.ceil(rows.length / PREVIEW_PAGE_SIZE));
  const previewRows = rows.slice((previewPage - 1) * PREVIEW_PAGE_SIZE, previewPage * PREVIEW_PAGE_SIZE);

  const progressPct = rows.length > 0 ? Math.round((processedCount / rows.length) * 100) : 0;

  // ── Step helpers ───────────────────────────────
  const isFinished = (s: Step) => {
    const order: Step[] = ['upload', 'preview', 'importing', 'results'];
    return order.indexOf(s) < order.indexOf(step);
  };

  return (
    <div className={styles.container}>
      {/* ── Header ── */}
      <header className={styles.header}>
        <div className={styles.brand}>
          <div className={styles.brandLogo}>🌱</div>
          <div className={styles.brandText}>
            <h1>GrowEasy</h1>
            <p>AI-Powered CRM Lead Importer</p>
          </div>
        </div>
        <div className={styles.headerActions}>
          <button
            id="theme-toggle-btn"
            className={styles.themeToggle}
            onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? '☀️ Light' : '🌙 Dark'}
          </button>
        </div>
      </header>

      {/* ── Stepper ── */}
      <nav className={styles.stepper} aria-label="Import steps">
        {(['upload', 'preview', 'importing', 'results'] as Step[]).map((s, i) => {
          const labels = ['Upload CSV', 'Preview Data', 'AI Extraction', 'View Results'];
          const isActive = step === s;
          const isDone = isFinished(s);
          return (
            <div
              key={s}
              className={`${styles.step} ${isActive ? styles.stepActive : ''} ${isDone ? styles.stepFinished : ''}`}
            >
              <div className={styles.stepBubble}>
                {isDone ? '✓' : i + 1}
              </div>
              <span className={styles.stepLabel}>{labels[i]}</span>
            </div>
          );
        })}
      </nav>

      {/* ── Error Banner ── */}
      {error && (
        <div className={styles.errorAlert} role="alert">
          <span className={styles.errorIcon}>⚠️</span>
          <span>{error}</span>
        </div>
      )}

      {/* ════════════════════════════════════════════════
          STEP 1 — UPLOAD
      ════════════════════════════════════════════════ */}
      {step === 'upload' && (
        <div className={styles.card}>
          <div
            id="upload-drop-zone"
            className={`${styles.uploadZone} ${dragActive ? styles.uploadZoneDragging : ''}`}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            aria-label="Upload CSV file"
            onKeyDown={e => e.key === 'Enter' && fileInputRef.current?.click()}
          >
            {/* Animated upload icon */}
            <svg
              className={styles.uploadIcon}
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
            >
              <rect x="8" y="8" width="48" height="48" rx="10" fill="url(#grad)" fillOpacity="0.15"/>
              <path d="M32 42V22M32 22L24 30M32 22L40 30" stroke="url(#grad)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M20 44H44" stroke="url(#grad)" strokeWidth="3" strokeLinecap="round" opacity="0.5"/>
              <defs>
                <linearGradient id="grad" x1="0" y1="0" x2="64" y2="64">
                  <stop offset="0%" stopColor="#6366f1"/>
                  <stop offset="100%" stopColor="#ec4899"/>
                </linearGradient>
              </defs>
            </svg>

            <div className={styles.uploadContent}>
              <p className={styles.uploadTitle}>Drop your CSV here</p>
              <p className={styles.uploadSubtext}>
                Works with any CSV format — Facebook Ads, Google Ads, Excel exports, real estate CRMs, sales reports & more
              </p>
              <div className={styles.uploadFormats}>
                {['Facebook Leads', 'Google Ads', 'Excel CSV', 'Real Estate', 'Sales Reports', 'Manual CSV'].map(f => (
                  <span key={f} className={styles.formatTag}>{f}</span>
                ))}
              </div>
            </div>

            <div className={styles.uploadDivider}><span>or</span></div>

            <button
              id="browse-files-btn"
              className={styles.uploadBtn}
              onClick={e => { e.stopPropagation(); fileInputRef.current?.click(); }}
              type="button"
            >
              Browse Files
            </button>

            <input
              ref={fileInputRef}
              id="csv-file-input"
              type="file"
              accept=".csv"
              className={styles.hiddenInput}
              onChange={handleFileInput}
              aria-label="Choose CSV file"
            />
          </div>

          {uploading && (
            <div className={styles.uploadingOverlay}>
              <div className={styles.spinner} aria-label="Loading" />
              <p className={styles.uploadingText}>Parsing <strong>{fileName}</strong>…</p>
            </div>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════════
          STEP 2 — PREVIEW
      ════════════════════════════════════════════════ */}
      {step === 'preview' && (
        <div className={styles.card}>
          <div className={styles.sectionHeader}>
            <div className={styles.sectionTitle}>
              <h2>
                CSV Preview
                <span className={styles.badge} style={{ marginLeft: '0.75rem' }}>
                  {rows.length.toLocaleString()} rows
                </span>
              </h2>
              <p>
                📄 <strong>{fileName}</strong> — {headers.length} columns detected. No AI has run yet.
              </p>
            </div>
            <div className={styles.btnGroup}>
              <button
                id="upload-different-btn"
                className={`${styles.btn} ${styles.btnSecondary}`}
                onClick={handleReset}
              >
                ↑ Upload Different
              </button>
              <button
                id="confirm-import-btn"
                className={`${styles.btn} ${styles.btnPrimary}`}
                onClick={handleConfirmImport}
              >
                ✨ Confirm &amp; AI Import
              </button>
            </div>
          </div>

          <div className={styles.tableWrapper} role="region" aria-label="CSV preview">
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>#</th>
                  {headers.map((h, i) => <th key={i}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, ri) => (
                  <tr key={ri}>
                    <td style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                      {(previewPage - 1) * PREVIEW_PAGE_SIZE + ri + 1}
                    </td>
                    {headers.map((h, ci) => (
                      <td key={ci} title={row[h] || ''}>{row[h] || ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.pagination}>
            <span className={styles.paginationInfo}>
              Showing {(previewPage - 1) * PREVIEW_PAGE_SIZE + 1}–
              {Math.min(previewPage * PREVIEW_PAGE_SIZE, rows.length)} of {rows.length.toLocaleString()} rows
            </span>
            <div className={styles.paginationControls}>
              <button
                id="preview-prev-btn"
                className={styles.pageBtn}
                onClick={() => setPreviewPage(p => Math.max(1, p - 1))}
                disabled={previewPage === 1}
                aria-label="Previous page"
              >‹</button>
              <span className={styles.pageCurrent}>
                Page {previewPage} / {totalPreviewPages}
              </span>
              <button
                id="preview-next-btn"
                className={styles.pageBtn}
                onClick={() => setPreviewPage(p => Math.min(totalPreviewPages, p + 1))}
                disabled={previewPage === totalPreviewPages}
                aria-label="Next page"
              >›</button>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════
          STEP 3 — IMPORTING (AI PROCESSING)
      ════════════════════════════════════════════════ */}
      {step === 'importing' && (
        <div className={styles.card}>
          <div className={styles.importScreen}>
            {/* Dual-ring spinner */}
            <div className={styles.spinnerWrap} aria-label="Processing" role="status">
              <div className={styles.spinner} />
              <div className={styles.spinnerInner} />
            </div>

            <h2 className={styles.importHeading}>AI Extraction in Progress</h2>
            <p className={styles.importSubheading}>
              Gemini AI is intelligently mapping your CSV columns to GrowEasy CRM fields.
              Results stream in as each batch completes.
            </p>

            <p className={styles.progressText}>{progressText || 'Initializing…'}</p>

            <div className={styles.progressContainer}>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${progressPct}%` }}
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
              <div className={styles.progressMeta}>
                <span>{processedCount.toLocaleString()} / {rows.length.toLocaleString()} rows</span>
                <span className={styles.progressPercent}>{progressPct}%</span>
              </div>
            </div>

            {/* Live counter cards */}
            <div className={styles.livePreview}>
              <div className={styles.livePreviewLabel}>
                <span className={styles.liveDot} />
                Live Results
              </div>
              <div className={styles.liveCards}>
                <div className={styles.liveCard}>
                  <span className={styles.liveCardLabel}>Imported</span>
                  <span className={`${styles.liveCardValue} ${styles.liveCardImported}`}>
                    {importedLeads.length}
                  </span>
                </div>
                <div className={styles.liveCard}>
                  <span className={styles.liveCardLabel}>Skipped</span>
                  <span className={`${styles.liveCardValue} ${styles.liveCardSkipped}`}>
                    {skippedLeads.length}
                  </span>
                </div>
                <div className={styles.liveCard}>
                  <span className={styles.liveCardLabel}>Remaining</span>
                  <span className={`${styles.liveCardValue} ${styles.liveCardTotal}`}>
                    {rows.length - processedCount}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════
          STEP 4 — RESULTS
      ════════════════════════════════════════════════ */}
      {step === 'results' && (
        <div className={styles.card}>
          {/* Header */}
          <div className={styles.sectionHeader}>
            <div className={styles.sectionTitle}>
              <h2>Import Results</h2>
              <p>
                AI processed <strong>{rows.length.toLocaleString()}</strong> rows from <strong>{fileName}</strong>
              </p>
            </div>
            <button
              id="upload-another-btn"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={handleReset}
            >
              ↑ Import Another CSV
            </button>
          </div>

          {/* Summary cards */}
          <div className={styles.summaryGrid}>
            <div className={styles.summaryCard}>
              <span className={styles.summaryLabel}>Total Imported</span>
              <span className={`${styles.summaryValue} ${styles.summaryValueSuccess}`}>
                {importedLeads.length.toLocaleString()}
              </span>
              <span className={styles.summaryDesc}>Successfully mapped to CRM</span>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.summaryLabel}>Skipped</span>
              <span className={`${styles.summaryValue} ${styles.summaryValueWarning}`}>
                {skippedLeads.length.toLocaleString()}
              </span>
              <span className={styles.summaryDesc}>No email or mobile found</span>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.summaryLabel}>Total Rows</span>
              <span className={`${styles.summaryValue} ${styles.summaryValueDefault}`}>
                {rows.length.toLocaleString()}
              </span>
              <span className={styles.summaryDesc}>Records processed</span>
            </div>
            <div className={styles.summaryCard}>
              <span className={styles.summaryLabel}>Success Rate</span>
              <span className={`${styles.summaryValue} ${styles.summaryValueSuccess}`}>
                {rows.length > 0 ? Math.round((importedLeads.length / rows.length) * 100) : 0}%
              </span>
              <span className={styles.summaryDesc}>Of valid records extracted</span>
            </div>
          </div>

          {/* Tabs */}
          <div className={styles.tabs} role="tablist">
            <button
              id="tab-imported"
              role="tab"
              aria-selected={activeTab === 'imported'}
              className={`${styles.tab} ${activeTab === 'imported' ? styles.tabActive : ''}`}
              onClick={() => setActiveTab('imported')}
            >
              ✅ Imported ({importedLeads.length.toLocaleString()})
            </button>
            <button
              id="tab-skipped"
              role="tab"
              aria-selected={activeTab === 'skipped'}
              className={`${styles.tab} ${activeTab === 'skipped' ? styles.tabActive : ''}`}
              onClick={() => setActiveTab('skipped')}
            >
              ⚠️ Skipped ({skippedLeads.length.toLocaleString()})
            </button>
          </div>

          {/* Imported Leads Table */}
          {activeTab === 'imported' && (
            importedLeads.length === 0
              ? <p className={styles.tableEmpty}>No records were successfully imported.</p>
              : (
                <div className={styles.tableWrapper} role="region" aria-label="Imported leads">
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Created At</th>
                        <th>Name</th>
                        <th>Email</th>
                        <th>Phone</th>
                        <th>Company</th>
                        <th>Location</th>
                        <th>Status</th>
                        <th>Source</th>
                        <th>Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {importedLeads.map((lead, i) => (
                        <tr key={i}>
                          <td style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{i + 1}</td>
                          <td>{lead.created_at || '—'}</td>
                          <td className={styles.nameCell}>{lead.name || '—'}</td>
                          <td>
                            {lead.email
                              ? <span className={styles.chipEmail}>{lead.email}</span>
                              : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                          </td>
                          <td>
                            {lead.mobile_without_country_code
                              ? <span className={styles.chipPhone}>
                                  {lead.country_code && `${lead.country_code} `}
                                  {lead.mobile_without_country_code}
                                </span>
                              : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                          </td>
                          <td>{lead.company || '—'}</td>
                          <td><LocationCell city={lead.city} state={lead.state} country={lead.country} /></td>
                          <td><StatusChip status={lead.crm_status} /></td>
                          <td><SourceChip source={lead.data_source} /></td>
                          <td title={lead.crm_note} style={{ maxWidth: '220px' }}>
                            {lead.crm_note
                              ? <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{lead.crm_note}</span>
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
          )}

          {/* Skipped Leads Table */}
          {activeTab === 'skipped' && (
            skippedLeads.length === 0
              ? <p className={styles.tableEmpty}>No rows were skipped. 🎉</p>
              : (
                <div className={styles.tableWrapper} role="region" aria-label="Skipped rows">
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Reason</th>
                        <th>Raw Row Data</th>
                      </tr>
                    </thead>
                    <tbody>
                      {skippedLeads.map((s, i) => (
                        <tr key={i}>
                          <td style={{ color: 'var(--text-muted)', fontWeight: 600 }}>{i + 1}</td>
                          <td><span className={styles.reasonChip}>{s.reason}</span></td>
                          <td className={styles.rawDataCell} title={JSON.stringify(s.row)}>
                            {JSON.stringify(s.row)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
          )}
        </div>
      )}
    </div>
  );
}
