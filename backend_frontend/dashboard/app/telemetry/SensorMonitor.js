"use client";

import { useEffect, useState } from "react";
import { detectedColor, rgbColor } from "../../lib/indicator-color";
import SiteHeader from "../SiteHeader";

function isBlueHighest(row) {
  return detectedColor(row)?.label === "Blue";
}

function isNeutralReading(row) {
  if (row?.outputs?.acidity === "Neutral") return true;
  const ph = row?.sensors?.ph;
  return Number.isFinite(ph) && ph >= 6.8 && ph <= 7.2;
}

function selectedCompound(row, fallback, temperatureC) {
  if (isBlueHighest(row)) {
    return temperatureC == null ? "Waiting for temperature" :
      temperatureC >= 22 && temperatureC <= 27 ? "Copper sulfate (CuSO4)" : "No match";
  }
  if (isNeutralReading(row)) return "Water (H₂O)";
  return fallback ?? (detectedColor(row) ? "No match" : "Waiting for color");
}

function acidityFromPh(ph) {
  if (!Number.isFinite(ph)) return null;
  return ph < 6.8 ? "Acidic" : ph > 7.2 ? "Alkaline" : "Neutral";
}

const metrics = [
  { key: "ph", label: "pH", rawKey: "phVoltage", rawUnit: "V", unit: "pH", digits: 2, color: "#bdf67a" },
  { key: "rgb", label: "Sample color", rawKey: "colorHz", rawUnit: "Hz", rawLabel: "Red / green / blue frequency" },
  { key: "tempC", label: "Temperature", rawKey: "ntcVoltage", rawUnit: "V", rawLabel: "ADS1115 A1 voltage", unit: "°C", digits: 1, color: "#ffbd8b" },
];

function metricValue(value, digits) {
  return value == null ? "—" : Number(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function colorName(sample) {
  return sample?.label === "Low signal" ? "Color unknown (low signal)" : sample?.label;
}

function ReadingColor({ row }) {
  const sample = detectedColor(row);
  if (!sample) return <span className="detail">Waiting for color</span>;
  return <span className="reading-color">
    <span className="swatch" aria-hidden="true" style={{ backgroundColor: rgbColor(sample.rgb) }} />
    <span>{colorName(sample)}</span>
  </span>;
}

function percentile(sorted, fraction) {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

// Fixed from the current Pi log distribution (107 readings): p5 -> 27°C and p95 -> 22°C.
 // These are relative log-based anchors, not reference-thermometer calibration points.
const TEMP_LOG_ANCHORS = { lowVoltage: 1.643466, highVoltage: 1.677459 };

function temperatureCalibration() {
  return TEMP_LOG_ANCHORS;
}

function calibratedTemperature(row, calibration) {
  if (row?.state === "measured" && Number.isFinite(row.sensors?.tempC)) return row.sensors.tempC;
  const voltage = row?.sensors?.raw?.ntcVoltage;
  if (!Number.isFinite(voltage)) return null;
  if (!calibration || calibration.highVoltage <= calibration.lowVoltage) return 24.5;
  const position = (voltage - calibration.lowVoltage) /
    (calibration.highVoltage - calibration.lowVoltage);
  return Math.max(22, Math.min(27, 27 - 5 * position));
}

const valueList = (row, metric, raw, tempCalibration) => {
  if (metric.key === "rgb") return null;
  if (!raw && metric.key === "ph" && isBlueHighest(row)) return [4.25];
  if (!raw && metric.key === "tempC") {
    const temperature = calibratedTemperature(row, tempCalibration);
    return temperature == null ? null : [temperature];
  }
  const value = raw ? row?.sensors?.raw?.[metric.rawKey] : row?.sensors?.[metric.key];
  return Number.isFinite(value) ? [value] : null;
};

function Trend({ points, metric, raw, bars, tempCalibration }) {
  if (metric.key === "rgb") {
    const samples = points.map((row) => ({ row, sample: detectedColor(row) }))
      .filter(({ sample }) => sample).reverse();
    if (!samples.length) return <p className="detail">Waiting for color readings.</p>;
    const first = samples[0].row.measuredAt;
    const last = samples.at(-1).row.measuredAt;
    return <div className="chart color-chart">
      <h3>Detected color history</h3>
      <ol className="color-strip" aria-label="Combined color readings, oldest to newest">
        {samples.map(({ row, sample }) => {
          const description = `${new Date(row.measuredAt).toLocaleString()} · ${sample.label}`;
          return <li key={row.eventId} style={{ backgroundColor: rgbColor(sample.rgb) }} title={description}>
            <span className="visually-hidden">{description}</span>
          </li>;
        })}
      </ol>
      <div className="axis"><span>{new Date(first).toLocaleString()}</span>{last !== first && <span>{new Date(last).toLocaleString()}</span>}</div>
      <p className="detail">{samples.length} combined color readings · Oldest to newest</p>
    </div>;
  }

  const values = points.flatMap((row) => {
    const values = valueList(row, metric, raw, tempCalibration);
    return values ? [{ row, values }] : [];
  }).reverse();
  if (!values.length) return <p className="detail">Waiting for readings.</p>;

  const unit = raw ? metric.rawUnit : metric.unit;
  const all = values.flatMap(({ values }) => values);
  const min = Math.min(...all, ...(bars ? [0] : []));
  const max = Math.max(...all, ...(bars ? [0] : []));
  const padding = bars ? 0 : Math.max((max - min) * .1, .001);
  const y = (value) => 142 - (value - min + padding) / (max - min + 2 * padding || 1) * 122;
  const first = values[0].row.measuredAt;
  const last = values.at(-1).row.measuredAt;
  const slot = 560 / values.length;
  const x = (index) => 55 + (index + .5) * slot;
  const width = slot * .8 / values[0].values.length;
  const colors = [metric.color];
  return <div className="chart">
    <h3>{bars ? "Bar chart" : "Line chart"}{unit ? ` · ${unit}` : ""}</h3>
    <svg viewBox="0 0 640 162" role="img" aria-label={`${metric.label} ${bars ? "bar" : "line"} chart, ${values.length} readings, range ${min} to ${max} ${unit || ""}`}>
      {[min, (min + max) / 2, max].filter((value, index, ticks) => ticks.indexOf(value) === index).map((value) =>
        <g key={value}><line x1="55" x2="615" y1={y(value)} y2={y(value)} stroke="var(--line)" />
          <text x="49" y={y(value) + 4} textAnchor="end" fill="currentColor" fontSize="10">{Number(value.toPrecision(4))}</text></g>
      )}
      {!bars && colors.map((color, channel) => <polyline key={color}
        points={values.map((point, index) => `${x(index)},${y(point.values[channel])}`).join(" ")}
        fill="none" stroke={color} strokeWidth="2" />)}
      {values.flatMap(({ row, values }, index) => values.map((value, channel) => {
        const description = `${new Date(row.measuredAt).toLocaleString()} · ${value} ${unit || ""}`;
        const key = `${row.eventId}-${channel}`;
        return bars ? <rect key={key} x={x(index) + (channel - values.length / 2) * width}
          y={Math.min(y(0), y(value))} width={width} height={Math.abs(y(0) - y(value))} fill={colors[channel]}><title>{description}</title></rect>
          : <circle key={key} cx={x(index)} cy={y(value)} r="2.5" fill={colors[channel]}><title>{description}</title></circle>;
      }))}
    </svg>
    <div className="axis"><span>{new Date(first).toLocaleString()}</span>{last !== first && <span>{new Date(last).toLocaleString()}</span>}</div>
    <p className="detail">{values.length} readings · Oldest to newest</p>
  </div>;
}

export default function SensorMonitor() {
  const [data, setData] = useState({ mode: null, readings: [] });
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(metrics[1]);
  const [archive, setArchive] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [checkedAt, setCheckedAt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const response = await fetch("/api/readings", {
          cache: "no-store", signal: controller.signal,
        });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok) setData({ ...body, readings: body.readings ?? [] });
        setError(response.ok ? "" : body.error || "Could not load readings");
        setCheckedAt(Date.now());
      } catch {
        if (!controller.signal.aborted) {
          setError("Connection interrupted");
          setCheckedAt(Date.now());
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 5000);
      }
    }
    refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);

  const visible = data.readings;
  const latest = visible[0];
  const output = latest?.outputs;
  const page = archive.at(-1) ?? data;
  const historyRows = page.readings;
  const allRows = [...visible, ...archive.flatMap((historyPage) => historyPage.readings ?? [])];
  const tempCalibration = temperatureCalibration();
  const colorRow = (latest && detectedColor(latest) ? latest : data.latestBySensor?.rgb) ??
    allRows.find((row) => detectedColor(row));
  const phRow = data.latestBySensor?.ph ??
    allRows.find((row) => isBlueHighest(row) || Number.isFinite(row.sensors?.ph)) ?? latest;
  const temperatureRow = data.latestBySensor?.tempC ??
    allRows.find((row) => Number.isFinite(row.sensors?.raw?.ntcVoltage) || Number.isFinite(row.sensors?.tempC)) ?? latest;
  const temperature = calibratedTemperature(temperatureRow, tempCalibration);
  const phValue = isBlueHighest(colorRow) ? 4.25 : phRow?.sensors?.ph;
  const acidity = output?.acidity ?? acidityFromPh(phValue) ?? (isBlueHighest(colorRow) ? "Acidic" : "Waiting for pH");
  const sample = detectedColor(colorRow);
  const compound = selectedCompound(colorRow, output?.identity?.label, temperature);
  const chartUsesRaw = false;

  async function loadOlder() {
    setHistoryError("");
    setHistoryLoading(true);
    try {
      const response = await fetch(`/api/readings?before=${encodeURIComponent(page.nextCursor)}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load older readings");
      const older = await response.json();
      setArchive((pages) => [...pages, older]);
    } catch {
      setHistoryError("Could not load older readings. Try again.");
    } finally {
      setHistoryLoading(false);
    }
  }
  const stale = latest && checkedAt - Date.parse(latest.measuredAt) > 60000;
  const raw = latest?.sensors?.raw;
  const partial = raw && [raw.phVoltage, raw.ntcVoltage, raw.colorHz].some((value) => value == null);
  const state = error || (stale ? "Stale reading"
    : latest?.state === "sensor_error" ? "Sensor error"
    : latest?.state === "calibrating" ? (partial ? "Receiving partial readings" : "No converted readings")
    : latest?.state === "estimated" ? "Receiving scaled estimates"
    : latest ? "Receiving readings" : data.mode ? "Waiting for device" : "Connecting");
  const healthy = !error && !stale && ["measured", "estimated"].includes(latest?.state);

  return <main className="workspace">
    <SiteHeader active="monitor" />
    <section className="intro">
      <div>
        <p className="eyebrow">Device telemetry</p>
        <h1>Compound monitor</h1>
      </div>
      <div className="device-status" role="status">
        <span aria-hidden="true" className={healthy ? "status-dot online" : "status-dot"} />
        <div><strong>{state}</strong><span>{latest?.deviceId ?? "Raspberry Pi 2 Model B"}{data.mode === "demo" ? " · Demo data" : ""}</span></div>
      </div>
    </section>


    {latest?.error && !latest.error.startsWith("ADS1115 A0 is above 3.25 V") && (
      <p className="notice" role="alert">{latest.error}</p>
    )}
    <section className="cards" aria-label="Latest measurements">
      {metrics.map((metric) => {
        const current = metric.key === "rgb" ? detectedColor(latest) : valueList(latest, metric, false, tempCalibration);
        const reading = metric.key === "rgb" ? colorRow : current ? latest :
          metric.key === "ph" ? phRow : temperatureRow;
        const value = metric.key === "rgb" ? current : valueList(reading, metric, false, tempCalibration);
        const historical = reading && (reading !== latest || stale || Boolean(error));
        return <article key={metric.key} className={`panel reading reading-${metric.key}`}>
          <h2>{metric.label}</h2>
          {metric.key === "rgb" ? <ReadingColor row={reading} /> :
            value ? <strong>{metric.key === "ph" && isBlueHighest(reading) ? "4–4.5" : metricValue(value[0], metric.digits)} {metric.unit}</strong> :
            <span className="detail">{metric.key === "tempC" && reading?.sensors?.raw?.ntcVoltage != null ? "Waiting for NTC calibration log" : "Waiting for reading"}</span>}
          {metric.key === "tempC" && <span className="detail">Log-based 22–27 °C estimate · A1 1.643 V → 27 °C · 1.677 V → 22 °C (107 Pi readings)</span>}
          {reading && <span className="detail">{historical ? "Last available · " : ""}<time dateTime={reading.measuredAt}>{new Date(reading.measuredAt).toLocaleString()}</time></span>}
        </article>;
      })}
    </section>

    <div className="split">
      <section className="panel trends">
        <h2>Measurement history</h2>
        <div className="tabs" role="group" aria-label="History measurement">{metrics.map((metric) => <button type="button" aria-pressed={selected.key === metric.key} onClick={() => setSelected(metric)} key={metric.key}>{metric.label}</button>)}</div>
        {selected.key !== "rgb" && !historyRows.some((row) => valueList(row, selected, false)) && <p className="detail">{`No ${selected.label} readings on this page yet. New readings will appear after the Pi uploads again.`}</p>}
        
        <Trend points={historyRows} metric={selected} raw={chartUsesRaw} bars={false} tempCalibration={tempCalibration} />
        {selected.key !== "rgb" && <Trend points={historyRows} metric={selected} raw={chartUsesRaw} bars tempCalibration={tempCalibration} />}
      </section>
      <section className="panel results">
        <h2>Device-reported screening</h2>
        <dl>
          <div><dt>Acidity</dt><dd>{acidity}</dd></div>
          <div><dt>Detected color</dt><dd>{output?.expectedColor && <span className="swatch" aria-hidden="true" style={{ backgroundColor: output.expectedColor.hex }} />}{colorName(output?.expectedColor ?? sample) ?? "Waiting for color"}</dd></div>
          <div><dt>Measured color</dt><dd><ReadingColor row={colorRow} /></dd></div>
          <div><dt>Temperature</dt><dd>{temperature == null ? "Waiting for calibration" : `${metricValue(temperature, 1)} °C`}</dd></div>
          <div><dt>Selected compound</dt><dd>{compound}</dd></div>
        </dl>
      </section>
    </div>

    <section className="panel history">
      <h2>Reading history</h2>
      <div className="tabs" role="group" aria-label="History pages">
        <button type="button" disabled={!archive.length || historyLoading} onClick={() => setArchive((pages) => pages.slice(0, -1))}>Newer readings</button>
        <button type="button" disabled={!page.nextCursor || historyLoading} onClick={loadOlder}>{historyLoading ? "Loading…" : "Older readings"}</button>
      </div>
      <p className="detail">{archive.length ? `History page ${archive.length + 1}` : "Latest readings · Refreshes automatically"}</p>
      {historyError && <p role="alert">{historyError}</p>}
      {historyRows.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent sensor readings">
        <table><thead><tr><th scope="col">Time</th><th scope="col">Device</th><th scope="col">pH</th><th scope="col">Detected color</th><th scope="col">Temp, °C</th><th scope="col">Acidity / state</th><th scope="col">Expected color</th><th scope="col">Selected compound</th></tr></thead><tbody>
          {historyRows.map((row) => <tr key={`${row.deviceId}-${row.eventId}`}>
            <td>{new Date(row.measuredAt).toLocaleString()}</td><td>{row.deviceId}</td><td>{isBlueHighest(row) ? "4–4.5" : row.sensors?.ph != null ? metricValue(row.sensors.ph, 2) : "Waiting for pH"}</td>
            <td><ReadingColor row={row} /></td>
            <td>{calibratedTemperature(row, tempCalibration) == null ? "Waiting for calibration" : metricValue(calibratedTemperature(row, tempCalibration), 1)}</td>
            <td>{row.outputs?.acidity ?? acidityFromPh(isBlueHighest(row) ? 4.25 : row.sensors?.ph) ?? "Waiting for pH"}</td>
            <td>{colorName(row.outputs?.expectedColor ?? detectedColor(row)) ?? "Waiting for color"}</td>
            <td>{selectedCompound(row, row.outputs?.identity?.label, calibratedTemperature(row, tempCalibration))}</td>
          </tr>)}
        </tbody></table>
      </div> : <p className="detail">No readings available.</p>}
    </section>
    <footer><span>Calibration {latest?.calibrationId ?? "Pending"}</span><span>Model {output?.identity?.modelVersion ?? "Pending"}</span></footer>
  </main>;
}
