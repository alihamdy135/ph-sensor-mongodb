# Backend and frontend

This folder contains the Next.js dashboard and API in `dashboard/`. The browser UI shows live pH, temperature and color readings, history and charts. The API authenticates Pi telemetry and stores readings in MongoDB. There is no separate Python web server; Python runs on the Raspberry Pi.

See [dashboard setup](dashboard/README.md) for local development. The Vercel project root directory is `backend_frontend/dashboard`.
