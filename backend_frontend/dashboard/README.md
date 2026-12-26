# PH Sensor dashboard

The Next.js app contains the frontend and the `/api/readings` telemetry API. The Pi posts bearer-authenticated measurements; MongoDB stores readings for the live page and history charts.

## Local development

1. Use Node.js 22 or later and start MongoDB or use MongoDB Atlas.
2. Copy `.env.example` to `.env.local` and set `MONGODB_URI`, `MONGODB_DB`, `INGEST_TOKEN`, and `VIEWER_TOKEN`. Use separate long random tokens for ingestion and viewing.
3. Run `npm ci`, then `npm run dev`.

The dashboard serves from this directory. Vercel should use `backend_frontend/dashboard` as the root directory. The live page automatically shows an experimental color-derived pH estimate in the pH card. It uses the blue-dominant CuSO₄ history reading labeled pH 4.5 plus historical Pi pH/RGB pairs as reference data; new pH estimates are calculated from TCS3200 RGB frequency patterns. Historical Pi values are uncalibrated labels, so this estimate needs validation against known buffer solutions and should not be treated as laboratory-grade pH. Keep the same indicator chemistry, lighting and sensor position. Keep actual secrets only in Vercel Environment Variables or the Pi's protected agent environment file; never commit them.
