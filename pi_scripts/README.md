# Raspberry Pi scripts

The Pi folder contains the sensor agent and its support files:

- `agent.py` — samples the sensors and queues/sends HTTPS telemetry.
- `sensors.py` — ADS1115 voltage and TCS3200-style color-frequency drivers.
- `calibrate.py` and `collect.py` — calibration and labeled sample collection tools.
- `install_pi_agent.sh` and `ph-sensor-agent.service` — installation and automatic startup.
- `calibration.example.json` and `agent.env.example` — safe templates with no live credentials.
- `AUTO_TELEMETRY_SETUP.md` — complete wiring, calibration and troubleshooting guide.

The service stores pending telemetry in SQLite and retries uploads after the network returns. Set the real ingest token only on the Pi in `/etc/ph-sensor/agent.env`. Never commit it.
