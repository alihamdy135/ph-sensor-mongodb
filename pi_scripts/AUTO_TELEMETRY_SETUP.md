# Automatic Raspberry Pi telemetry

The Pi reads ADS1115 A0 (pH board analog output through a safe divider), ADS1115 A1 (10 kΩ NTC divider), and the photographed TCS3200-style color board. It posts HTTPS events to the Next.js API every five seconds. MongoDB stores the readings and the site monitor refreshes every five seconds.

The Pi buffers events in SQLite when Wi-Fi or the website is unavailable. Once connected again, queued events are uploaded. Keep the ingest token on the Pi only; never commit it or send it in a chat.

## Hardware and safety

Power down the Pi before changing wires. ADS1115 must use 3.3 V logic: VDD to Pi physical pin 1, GND to pin 6, SDA to pin 3 / GPIO2, and SCL to pin 5 / GPIO3. The detected I²C address was 0x48.

The previously reported pH A0 value was 3.845 V. If that is the voltage reaching ADS1115 A0 while its VDD is 3.3 V, do not power that connection: it exceeds the input absolute maximum. ADS1115 inputs must stay within the supply rails (approximately 0 to 3.3 V here). Add a resistor divider between the pH board analog output (PO) and A0: 10 kΩ in series from PO to the A0 node, and 20 kΩ from that node to GND; connect A0 to that node. This gives about 0.667 of PO and turns a 3.845 V input into about 2.56 V. Share signal ground. Confirm the pH board's supply pin and voltage from its documentation; never connect its 5 V rail to Pi GPIO/I²C.

For the two-wire 10 kΩ NTC, connect a known fixed resistor from 3.3 V to the A1 midpoint and the NTC from that midpoint to GND. Enter the measured fixed-resistor value in the profile. The probe wires have no polarity.

The photographed blue color module appears to be a TCS3200/GY-31 frequency-output board, not an I²C TCS34725. This guide's defaults assume that photo. Use 3.3 V and common GND. Connect S0/S1/S2/S3/OUT to BCM17/27/22/23/24 (physical pins 11/13/15/16/18). Tie OE low to GND (physical pin 6). Confirm the labels and chip on the actual module before wiring. Pi GPIO is not 5 V tolerant.

## Install once

From an authenticated checkout of this repository on the Pi, with Wi-Fi connected and the system clock correct:

```bash
cd ph-sensor-mongodb
sudo bash pi_scripts/install_pi_agent.sh
```

The installer adds the Python sensor reader and systemd service. Edit `/etc/ph-sensor/agent.env` and set the ingest token from the Vercel project's server environment variables. Keep that value only on the Pi. Do not use the viewer token here.

## Calibration before interpreted measurements

Edit `/etc/ph-sensor/calibration.json`:

- `ph_calibration.voltage_at_ph4` and `voltage_at_ph7`: ADS1115 A0 voltage with the pH probe in separate pH 4 and pH 7 buffer solutions. Calibrate the complete divider in place.
- `ntc_calibration.fixed_resistor_ohms`: read/measure the fixed resistor. `beta_kelvin`: obtain the exact thermistor data sheet or calculate it from two known temperatures. The product label says nominal 10 kΩ; confirm its nominal resistance at 25 °C.
- `color_calibration.dark_hz` and `white_hz`: three red/green/blue frequencies recorded with the same optical fixture in dark and white reference conditions.
- `neutral_tolerance`: set from pH buffer measurements and the instrument's observed error.
- `calibration_id`: assign a short version such as `cal-2026-11-28-a`.
- `indicator_chart`: optional array of pH bands (`max_ph`, `label`, `hex`) from the exact indicator chart used in the experiment.

Before those values are entered, the website displays live raw pH/NTC voltages and color frequencies, clearly marked as uncalibrated. Conductivity is unavailable because no conductivity probe is in the current hardware set. Compound identity stays blank until a model trained and validated on measured data from this sensor setup is installed.

## Enable automatic start

After editing the local files, reboot once to apply the new I²C/GPIO group membership, then enable the service:

```bash
sudo systemctl enable --now ph-sensor-agent
sudo systemctl status ph-sensor-agent
sudo journalctl -u ph-sensor-agent -f
```

On future boots, systemd waits for NetworkManager to report an online network and starts the agent automatically. If the Wi-Fi or site is temporarily unreachable, the Pi stores events locally and retries them.

Open https://ph-sensor-mongodb.vercel.app/. The live page automatically reads the public, read-only feed for device `ph-pi-2b`; no viewer token or device ID entry is needed. The Pi's `INGEST_TOKEN` remains private on the Pi and is still required for uploads. A reading should appear with a fresh timestamp and show either raw calibration inputs or calibrated measurements.

## Diagnostics

```bash
nmcli device status
ip route get 1.1.1.1
sudo i2cdetect -y 1
sudo systemctl status ph-sensor-agent
sudo journalctl -u ph-sensor-agent -n 50 --no-pager
```

The ADS1115 should appear at 0x48. If it does not, check its 3.3 V power, GND, SDA, and SCL before starting the service.
