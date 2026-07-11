# 🌱 GrowEasy — AI-Powered CSV CRM Lead Importer

> Upload any CSV. AI maps it. Your CRM gets clean leads.

An intelligent lead import tool built for GrowEasy CRM. Upload a CSV from any source — Facebook Lead Ads, Google Ads, Excel sheets, real estate CRM exports, sales reports — and Gemini AI automatically maps the columns into the standard GrowEasy CRM format.

**Position Applied: Full-Time**

---

## ✨ Features

| Feature | Status |
|---|---|
| Drag & drop CSV upload | ✅ |
| File picker fallback | ✅ |
| Instant CSV preview table | ✅ |
| Paginated preview (10 rows/page) | ✅ |
| Sticky headers + scroll | ✅ |
| Confirm before AI processing | ✅ |
| Incremental batch processing | ✅ |
| Live streaming results | ✅ |
| Retry mechanism (3 attempts) | ✅ |
| Progress indicator with % | ✅ |
| Dual-ring AI spinner | ✅ |
| Imported leads results table | ✅ |
| Skipped rows with reason | ✅ |
| Summary metrics (success rate) | ✅ |
| Dark / Light mode toggle | ✅ |
| Fully responsive design | ✅ |
| Docker setup | ✅ |

---

## 🏗 Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16, React 19, TypeScript, CSS Modules |
| **Backend** | Node.js, Express, TypeScript |
| **AI** | Google Gemini 1.5 Flash |
| **CSV Parsing** | csv-parser |
| **File Upload** | multer (memory storage) |
| **Containerization** | Docker + Docker Compose |

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- Node.js 18+
- A [Gemini API Key](https://aistudio.google.com/app/apikey)

### 1. Clone & Install

```bash
git clone <repo-url>
cd csv-importer

# Install backend dependencies
cd backend && npm install

# Install frontend dependencies
cd ../frontend && npm install
```

### 2. Configure Environment

In `backend/.env`:
```env
PORT=5000
GEMINI_API_KEY=your_gemini_api_key_here
```

In `frontend/.env.local` (create if not present):
```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 3. Run Servers

Open **two terminals**:

**Terminal 1 — Backend:**
```bash
cd backend
npm run dev
# Server running on http://localhost:5000
```

**Terminal 2 — Frontend:**
```bash
cd frontend
npm run dev
# App running on http://localhost:3000
```

Open **http://localhost:3000** in your browser.

---

## 🐳 Docker Setup

```bash
# From the project root
docker compose up --build
```

- Frontend → http://localhost:3000
- Backend  → http://localhost:5000
- Health   → http://localhost:5000/health

> ⚠️ **Important:** Set your `GEMINI_API_KEY` in `docker-compose.yml` before running.

---

## 📡 API Endpoints

### `POST /api/upload`
Accepts a CSV file, parses it, returns headers and rows. No AI involved.

| | |
|---|---|
| **Body** | `multipart/form-data` with `file` field (CSV) |
| **Returns** | `{ headers: string[], rows: object[], totalRows: number }` |

---

### `POST /api/import-batch`
Accepts a batch of rows + headers, calls Gemini AI to map to CRM format. Used by frontend for incremental streaming.

| | |
|---|---|
| **Body** | `{ rows: object[], headers: string[] }` |
| **Returns** | `{ imported: CRMLead[], skipped: SkippedRecord[] }` |

---

### `POST /api/import`
Full import in one call — batches internally, processes sequentially.

| | |
|---|---|
| **Body** | `{ rows: object[], headers: string[] }` |
| **Returns** | `{ imported, skipped, totalImported, totalSkipped, totalProcessed }` |

---

### `GET /health`
Health check endpoint.

---

## 🤖 AI Field Mapping

The AI (Gemini 1.5 Flash) uses a schema-constrained prompt to map arbitrary CSV columns to the GrowEasy CRM schema:

| CRM Field | What AI looks for |
|---|---|
| `name` | `name`, `full_name`, `first_name+last_name`, `contact_name` |
| `email` | `email`, `email_address`, `e-mail`, `primary_email` |
| `mobile_without_country_code` | `mobile`, `phone`, `cell`, `contact_number`, `whatsapp` |
| `crm_status` | Maps keywords like "interested" → `GOOD_LEAD_FOLLOW_UP`, "no answer" → `DID_NOT_CONNECT` |
| `data_source` | Maps "Eden Park", "eden-park" → `eden_park`, etc. |
| `crm_note` | Overflow: extra emails, extra phones, remarks, comments |

### Allowed `crm_status` values
`GOOD_LEAD_FOLLOW_UP` · `DID_NOT_CONNECT` · `BAD_LEAD` · `SALE_DONE`

### Allowed `data_source` values
`leads_on_demand` · `meridian_tower` · `eden_park` · `varah_swamy` · `sarjapur_plots`

---

## 📁 Project Structure

```
csv-importer/
├── backend/
│   ├── src/
│   │   ├── server.ts          # Express API server
│   │   └── services/
│   │       └── geminiService.ts  # Gemini AI integration & prompting
│   ├── .env
│   ├── package.json
│   ├── tsconfig.json
│   └── Dockerfile
├── frontend/
│   ├── src/app/
│   │   ├── page.tsx           # Main UI (multi-step wizard)
│   │   ├── page.module.css    # Component styles
│   │   ├── globals.css        # Design tokens & global styles
│   │   └── layout.tsx         # Root layout + metadata
│   ├── package.json
│   ├── tsconfig.json
│   └── Dockerfile
└── docker-compose.yml
```

---

## 🧪 Testing with Sample CSVs

The AI handles messy column names. Try these formats:

**Standard GrowEasy format:**
```csv
created_at,name,email,mobile,company,city,state,country,status
2026-01-10,John Doe,john@example.com,9876543210,Acme Corp,Mumbai,Maharashtra,India,Follow Up
```

**Facebook Lead Ads export:**
```csv
created_time,full_name,email_address,phone_number,platform
2026-01-10 10:30:00,Jane Smith,jane@example.com,+919876543211,Facebook
```

**Google Ads export:**
```csv
Date,Contact Name,Email,Phone,Campaign
1/10/2026,Raj Patel,raj@example.com,9123456789,Real Estate Q1
```

---

## 🙋 Position Applied

**Full-Time** — varun@groweasy.ai

---

## 📄 License

MIT
