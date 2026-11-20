# PH Sensor

This project combines pH, conductivity, temperature and reagent color in a single instrument. The Raspberry Pi 2 Model B runs the measurement pipeline and updates the local LCD. The cloud keeps reading history and the Next.js dashboard shows live telemetry and device status. The model estimates a compound match for a predefined panel of aqueous, single-compound samples measured with the same protocol.

## Workflow

```mermaid
flowchart TD
    A["Known reference solutions"] --> B["Calibrated sensor dataset"]
    B --> C["Kaggle grouped training and holdout"]
    C -->|"Accuracy and balanced accuracy at least 85%"| D["Pi model JSON"]
    E["pH, EC, temperature and RGB"] --> F["Pi calibration and validation"]
    D --> G["Known-panel inference"]
    F --> G
    F --> H["pH rule, EC band and indicator chart"]
    G --> I["LCD and durable SQLite outbox"]
    H --> I
    I --> J["Vercel API"]
    J --> K["MongoDB history"]
    K --> L["Next.js dashboard"]
```

| Output | Implementation |
| --- | --- |
| Acidic, neutral or alkaline | Calibrated pH, using a neutral center and uncertainty band set for the lab protocol |
| Low, medium or high EC | Two documented project cutoffs in µS/cm referenced to 25 °C |
| Expected indicator color | Lookup from the exact reagent manufacturer’s chart |
| Observed indicator color | Calibrated RGB in the actual optical chamber |
| Candidate compound name | Edge model for the known study panel. Low score and out-of-range results return no match. |

pH and EC can overlap across compounds and concentrations. Indicator color primarily tracks acidity. The project can test whether those signals distinguish the selected panel under controlled conditions. Identity remains inactive for general water samples. For extremely acidic or strongly alkaline water, validate the EC temperature correction against your reference instrument before using the measurements.

## Dataset and Kaggle

Use the public [freshwater dataset](https://www.kaggle.com/datasets/naiborhujosua/predict-the-quality-of-freshwater) for exploration or its own Target prediction using a separate workspace notebook. It has pH, EC, water temperature and a water-color column. The included `Freshwater_Benchmark.ipynb` compares three-sensor candidates on that public target. Its Markdown cites earlier logistic-regression results of 51.81% accuracy and 51.45% balanced accuracy, with 69.65% accuracy for the majority-class baseline. These are historical figures reported in the source, with no run output bundled for independent verification. The original target and color category do not supply ground-truth compound names or indicator RGB.

Train the deployment model on your own hardware data. Copy `ph_sensor_lab.example.csv` to `ph_sensor_lab.csv` for the dataset header or use the collection command below. Start with a fixed panel of dilute, supervisor-approved single-compound solutions. The notebook defaults to acetic acid, citric acid, sodium bicarbonate and sodium carbonate. Establish the candidate set and concentration range in advance. Include overlapping concentrations and vary measurement order and temperature independently of class. Put every class in every session and use independent sample preparations. Aim for 15–20 or more separate sessions with multiple concentrations per class. Use repeated instrument readings for stability or repeatability and export one finalized observation per preparation. Record actual preparation identity before measurement and retain the reference log. Retain blanks, mixtures, and out-of-panel compounds as an optional independent challenge.

1. Create a **private** Kaggle dataset containing your populated `ph_sensor_lab.csv`. Import `PH_Sensor_Kaggle.ipynb`, attach that dataset and use CPU.
2. Update `PANEL` to match your preregistered labels and set `LAB_CSV` if Kaggle mounts multiple matching filenames. Leave `RUN_MODE = "measured"` for evaluation.
3. Run all cells. The notebook compares model families on development sessions and evaluates the exact Pi inference on unseen sessions. Read `metrics.json`, `confusion_matrix.csv`, `split_assignments.csv`, and `test_predictions.csv`.
4. Download `ph_sensor_model.json` if the held-out accuracy and balanced accuracy both reach 85%. Abstentions count as errors in the main score. If the target is missed, examine errors and collect a fresh holdout for any next round. For stronger evidence, repeat with different days, operators and instruments. Report coverage and the number of test sessions alongside the score.

For local training, install `numpy pandas scikit-learn jupyter`, open `PH_Sensor_Kaggle.ipynb` from this project directory, and run all cells with a populated `ph_sensor_lab.csv`. To point at a different measured dataset, set `PH_LAB_CSV` before launching Jupyter. Set `PH_RUN_MODE=smoke` to verify the pipeline locally with generated fixtures. Smoke results are stored separately and produce no release model.

## Raspberry Pi 2 Model B wiring

This kit assumes Atlas EZO-pH and Atlas EZO-EC circuits in I²C mode on compatible isolated carriers, a waterproof DS18B20, an Adafruit-compatible TCS34725 color breakout, and an optional HD44780 16×2 LCD with a PCF8574 backpack. The Pi 2B uses Ethernet for the simplest connection. Use Raspberry Pi OS Lite for your board revision and follow the exact breakout/carrier wiring diagrams.

| Connection | Pi 2B pins or bus | Notes |
| --- | --- | --- |
| I²C SDA / SCL | Physical 3 / 5, GPIO2 / GPIO3 | pH 0x63, EC 0x64, RGB 0x29. Match the Pi-side logic to 3.3 V. |
| DS18B20 data | Physical 7, GPIO4 | Use powered 3.3 V mode and a 4.7 kΩ pull-up from data to 3.3 V unless the module provides one. |
| 3.3 V and ground | Physical 1 and 6 | For the DS18B20 and 3.3 V–compatible bus side. Follow carrier power specifications. |
| LCD backpack | Same I²C bus, address varies | A 5 V backpack that pulls SDA/SCL to 5 V requires a bidirectional I²C level shifter. Confirm address independently. |

Switch EZO circuits to I²C mode per their manuals. Keep probe circuits electrically isolated and use separate untreated sample aliquots for pH and EC, plus a fixed-path cuvette with the indicator for optical readings. Keep the aliquots at the same temperature. Use the same handling and measurement protocol for training and on the Pi. An analog pH or EC module needs a suitable analog front end, 3.3 V-safe ADC and a different driver. Never connect a bare pH electrode or a 5 V analog signal directly to GPIO.

```bash
sudo raspi-config   # Interface Options → enable I2C and 1-Wire; reboot if prompted.
sudo apt-get install -y python3-venv i2c-tools
i2cdetect -y 1
ls /sys/bus/w1/devices
cd pi
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp calibration.example.json calibration.json
```

## Calibrate and collect

1. Set `temperature_sensor_id` to the actual `28-...` device ID and check the temperature reading against a reference thermometer. Fill `protocol_id` with a stable ID for the apparatus, optical settings, indicator brand, dosing, wait time and sample handling. Give each calibration a distinct `calibration_id`.
2. pH: follow the EZO-pH datasheet for buffer values at the measured temperature. Run the center buffer first, followed by low and high points that bracket the intended range. Example command syntax: `python calibrate.py ph 'Cal,mid,7.00'`. Run each point with its matching stabilized buffer and check an independent standard after calibration.
3. EC: set the probe cell constant according to the EZO-EC manual. Follow its dry and wet standard procedure using standards suitable for your expected range. For example, the dry step is `python calibrate.py ec Cal,dry`. Verify the output with a check standard. Use commands `O,EC,1`, `O,TDS,0`, `O,S,0` and `O,SG,0` with `python calibrate.py ec` to return EC alone. The agent sends actual sample temperature to each EZO circuit using `RT,n`. Verify normalization on your installed firmware and sample range.
4. RGB: block outside light. Keep the LED, cuvette, gain and geometry fixed. Use `python calibrate.py rgb` to record dark and white references into `rgb_dark` and `rgb_white`. Use repeated reference readings and a check cuvette to set `minimum_clear` above the dark noise while retaining valid dark-colored samples.
5. Set `neutral_tolerance` using repeatability and reference checks. Set `neutral_center` for the controlled temperature range. Set `ec_bands` from your application’s reference cutoffs and `indicator_chart` from the reagent product, with entries shaped like `{"max_ph": 6, "label": "Yellow", "hex": "#e4bd42"}`. Bands are inclusive on the upper bound and must cover up to pH 14. The example illustrates the format. Omit entries or leave EC cutoffs null until you verify them.
6. Allow readings to stabilize in the untreated aliquots and use the same indicator reaction time for every optical reading. Use `--once` for discrete preparations. A configured LCD displays pH and EC on the first line and acidity or compound match on the second.

```bash
python agent.py --once --profile calibration.json
# After placing the aliquots of a known preparation in the instrument:
python agent.py --once --profile calibration.json | python collect.py ph_sensor_lab.csv \
  --profile calibration.json --session-id DAY01 --sample-id DAY01-001 \
  --compound citric_acid --mmol-l 3
```

## Deploy the dashboard and sync the Pi

Visitors can open [Sample prediction](https://ph-sensor-mongodb.vercel.app/simulation) and enter temperature, pH, and indicator RGB without an account. The page uses the fixed-panel simulation model and displays acidity, estimated conductivity, expected indicator color and a compound match.

The [production dashboard](https://ph-sensor-mongodb.vercel.app/) is deployed from the [GitHub repository](https://github.com/alihamdy135/ph-sensor-mongodb). For new deployments, the dashboard serves labeled demo readings until a MongoDB URI is configured.

1. Create a MongoDB Atlas database for this project and connect it to Vercel. The server reads `MONGODB_URI` or the Atlas integration's `MONGODB_ATLAS_URI`. The default database name is `ph_sensor`, configurable via `MONGODB_DB`.
2. Set distinct, long random `INGEST_TOKEN` and `VIEWER_TOKEN` values in the Vercel Production environment. The Pi uses the ingest token. Enter the viewer token on the dashboard.
3. Redeploy to apply environment changes. The app creates its MongoDB collection and query indexes on first authorized access. Send one calibrated Pi reading and check the device ID, sensor values, and calibration ID in the dashboard.

For local development, copy `dashboard/.env.example` to `dashboard/.env.local`, set the same variables for your development database, and run `npm ci` followed by `npm run dev` from `dashboard/` with Node 22 or later. The dashboard serves labeled demo data without a MongoDB URI. Import the GitHub repository into Vercel as a Next.js project with `dashboard/` as the root.

The Pi runs the model locally using Python’s standard library. Only events are sent to the cloud. Sync persists pending events in SQLite. Reconnect to forward them and rely on the same event IDs to prevent duplicate rows. The Next.js app refreshes every ten seconds and shows waiting, receiving, stale or error states.

```bash
# On the Pi, in the activated pi/ environment and after placing calibrated aliquots:
export PH_API_URL='https://ph-sensor-mongodb.vercel.app/api/readings'
read -rs -p 'Ingest token: ' PH_INGEST_TOKEN
export PH_INGEST_TOKEN
echo
python agent.py --once --profile calibration.json --lcd-address 0x27

# After the notebook produces a measured-data release JSON, copy it to pi/.
# Confirm the sample belongs to the declared panel and use the same protocol.
python agent.py --once --profile calibration.json --lcd-address 0x27 \
  --model ph_sensor_model.json --panel-sample

# For recurring measurements in a fixed rig, run the rule-based monitoring loop.
python agent.py --profile calibration.json --interval 10 --lcd-address 0x27
# Retry queued items without taking another sample:
python agent.py --flush-only
```

Change or omit `--lcd-address` to match the installed LCD. Run the measurement agent as a non-root user with the necessary I²C/1-Wire access. Use a bench run to verify calibration, stable sample readings, LCD output, cloud history, reconnect behavior and session labels before collecting the training dataset.

## Reference manuals

- [Raspberry Pi 2 Model B](https://www.raspberrypi.com/products/raspberry-pi-2-model-b/) and [interface configuration](https://www.raspberrypi.com/documentation/computers/configuration.html)
- [Atlas EZO-pH](https://files.atlas-scientific.com/pH_EZO_Datasheet.pdf) and [Atlas EZO-EC](https://files.atlas-scientific.com/EC_EZO_Datasheet.pdf)
- [DS18B20](https://www.analog.com/en/products/ds18b20.html) and [TCS34725 breakout](https://learn.adafruit.com/adafruit-color-sensors/python-circuitpython)
- [USGS pH](https://www.usgs.gov/water-science-school/science/ph-and-water) and [USGS specific conductance](https://pubs.usgs.gov/tm/09/a6.3/tm9_a6_3.pdf)
- [Deploy from Vercel CLI](https://vercel.com/docs/projects/deploy-from-cli)
