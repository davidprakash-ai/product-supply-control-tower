# Summit Outdoor Group – Product Supply Control Tower

A prototype supply chain control tower for outdoor apparel, footwear and equipment purchasing. It flags purchase order (PO) data problems, tracks vendor delay risk and checks vendor emails against PO records.

**Live prototype:** https://product-supply-control-tower.onrender.com/

## Try it

1. Download [`test/Summit Outdoor Group Data Pack.xlsx`](test/Summit%20Outdoor%20Group%20Data%20Pack.xlsx).
2. Open the live prototype and upload the workbook.
3. Explore **Snapshot**, **PO Fix** and **Mail Sync**.

The as-of date defaults to 30 November 2026 to match the demo data. You can change it.

## Features

| Area | What it does |
| --- | --- |
| **Snapshot** | KPIs, alerts, an early delay watchlist, filters, search, a worksheet explorer and PO CSV export |
| **PO Fix** | 12 rule-based data quality checks, a human review queue, exceptions CSV export and an early vendor deliveries panel |
| **Mail Sync** | Extracts claims from vendor emails with Gemini (single or batch), compares them with PO lines and drafts replies |
| **Allocation Workbench** | Future preview, not functional |
| **Sourcing Policy Assistant** | Future preview, not functional |

### PO Fix checks

Missing required fields, invalid or inconsistent dates, ex-factory before PO date, compressed lead time, early delay risk, country name inconsistency, suspicious duty rate scale, duplicate PO number, exact duplicate row, vendor not found, stale vendor capacity and suspicious numeric values.

## Workbook format

Upload an `.xlsx` file with these sheets. The required columns are listed in [`src/types/supply.ts`](src/types/supply.ts).

- `PO Lines`
- `Vendor Master`
- `Vendor Emails`

## Data handling and safeguards

- The workbook is parsed in the browser and held in memory. Refreshing the page clears it, along with review decisions and drafts.
- Mail Sync sends the selected email (date, vendor, subject and body) to the server, which passes it to the Gemini API.
- Vendor emails are treated as unverified claims.
- The app does not update PO records, send emails or write to external systems.

## Tech stack

React 19, TypeScript, Vite, Tailwind CSS, Express, SheetJS (`xlsx`) and the Google Gen AI SDK.

## Run locally

**Prerequisites:** Node.js 22.18 or later, and a Gemini API key for Mail Sync email analysis.

```bash
git clone https://github.com/davidprakash-ai/product-supply-control-tower.git
cd product-supply-control-tower
npm install --legacy-peer-deps
```

`--legacy-peer-deps` works around a version conflict between Vite and esbuild.

Create a `.env` file in the project root (do not commit it):

```
GEMINI_API_KEY=your_key_here
```

Start the development server, then open http://localhost:3000:

```bash
npm run dev
```

### Production

```bash
npm install --legacy-peer-deps --include=dev
npm run build
NODE_ENV=production npm start
```

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Required for email analysis |
| `NODE_ENV` | Set to `production` to serve the built app |
| `PORT` | Server port (default `3000`) |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Service status and whether a Gemini key is configured |
| `POST /api/wip/analyze-email` | Analyses one vendor email |

The server accepts only `gemini-3.5-flash-lite` (default) and `gemini-4-hydrogen`.

## More

- [Workflow diagram](summit-control-tower-workflow.svg)
- [Original AI Studio app](https://ai.studio/apps/64fa4ae8-c969-4bf7-927d-4862ab3a16f0)
