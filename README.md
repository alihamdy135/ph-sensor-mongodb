# PH Sensor

PH Sensor is a Raspberry Pi water-measurement prototype. It reads a pH interface and a 10 kΩ NTC temperature probe through an ADS1115, and reads a TCS3200-style optical color sensor through GPIO. The Pi agent sends timestamped readings to a Next.js API over HTTPS. The API stores history in MongoDB, and the website shows the live monitor and past readings.

## System flow

```mermaid
flowchart TD
  S["pH, NTC and color sensors"] --> P["Raspberry Pi 2B and sensor agent"]
  P --> Q["Local SQLite retry queue"]
  Q --> A["Next.js telemetry API"]
  A --> M["MongoDB reading history"]
  M --> W["Live dashboard and graphs"]
  T["Measured-data training notebook"] --> P
```

The ADS1115 is detected at I²C address `0x48`: pH board output goes to A0 through a safe divider, and the NTC divider midpoint goes to A1. The TCS3200-style module provides red, green and blue frequency readings on GPIO. Keep all Pi GPIO and ADC inputs within the 3.3 V supply rails; see the Pi setup guide before wiring.

The current hardware does not include an EC probe. Conductivity is therefore unavailable. The Pi dashboard can show raw inputs until the calibration profile is completed. Compound identification remains disabled until a model is trained and validated with labeled samples from this exact hardware setup. Simulated/manual predictions are not measured sensor results.

## Repository layout

| Folder | Purpose |
| --- | --- |
| [`model_training/`](model_training/README.md) | Main pH model notebook, freshwater benchmark notebook, and lab CSV template. |
| [`pi_scripts/`](pi_scripts/README.md) | Raspberry Pi agent, sensor driver, calibration/collection tools, installer, service unit and setup guide. |
| [`backend_frontend/`](backend_frontend/README.md) | Next.js frontend and telemetry API; MongoDB persistence is handled by the API. |

## Start the website locally

Use Node.js 22 or later and a MongoDB instance. From the repository root:

```bash
cd backend_frontend/dashboard
cp .env.example .env.local
# Set MONGODB_URI, MONGODB_DB, INGEST_TOKEN and VIEWER_TOKEN in .env.local.
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Keep real tokens and database credentials out of Git. Vercel is configured to build from `backend_frontend/dashboard`.

## Set up the Pi

Read [the automatic telemetry setup](pi_scripts/AUTO_TELEMETRY_SETUP.md). It covers ADS1115 safety, the pH divider, NTC wiring, the color board, calibration, automatic startup and troubleshooting. Only the Pi needs the ingest token. The live monitor is available at [ph-sensor-mongodb.vercel.app](https://ph-sensor-mongodb.vercel.app/).
