"use client";

import { useEffect, useState } from "react";
import { rgbColor } from "../../lib/indicator-color";
import SiteHeader from "../SiteHeader";

const metrics = [
  { key: "ph", label: "pH", digits: 2, color: "#bdf67a" },
  { key: "rgb", label: "Sample color" },
  { key: "tempC", label: "Temperature", unit: "°C", digits: 1, color: "#ffbd8b" },
];

function metricValue(value, digits) {
  return value == null ? "—" : Number(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function ReadingColor({ rgb }) {
  const color = rgbColor(rgb);
  return color ? <span className="reading-color">
    <span className="swatch" aria-hidden="true" style={{ backgroundColor: color }} />
    <span>{rgb.join(" / ")}</span>
  </span> : "—";
}

function timeLabel(value) {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function Trend({ points, metric }) {
  const isColor = metric.key === "rgb";
  const values = points.filter((point) => {
    const value = point.sensors?.[metric.key];
    return isColor ? Boolean(rgbColor(value)) : Number.isFinite(value);
  }).slice(0, 36).reverse();
  if (values.length < (isColor ? 1 : 2)) {
    return <div className="empty trend-empty">{isColor ? "Waiting for sample color readings" : "Waiting for more measurements"}</div>;
  }

  const first = values[0].measuredAt;
  const last = values.at(-1).measuredAt;
  const axis = <div className="axis"><span>{timeLabel(first)}</span>{last !== first && <span>{timeLabel(last)}</span>}</div>;
  if (isColor) {
    return <div className="chart color-chart">
      <ol className="color-strip" aria-label="Measured indicator RGB, oldest to newest">
        {values.map((point) => {
          const description = `${timeLabel(point.measuredAt)} · RGB ${point.sensors.rgb.join(", ")}`;
          return <li key={point.eventId} style={{ backgroundColor: rgbColor(point.sensors.rgb) }} title={description}>
            <span className="visually-hidden">{description}</span>
          </li>;
        })}
      </ol>
      {axis}
      <p className="detail">One swatch per reading, oldest to newest.</p>
    </div>;
  }

  const ys = values.map((point) => point.sensors[metric.key]);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  const padding = Math.max((high - low) * 0.13, 0.2);
  const start = Date.parse(first);
  const span = Math.max(1, Date.parse(last) - start);
  const coordinates = values.map((point, index) => {
    const x = 16 + 608 * (Date.parse(point.measuredAt) - start) / span;
    const y = 145 - (ys[index] - low + padding) / (high - low + 2 * padding) * 128;
    return [x, y];
  });
  const line = coordinates.map((point) => point.join(",")).join(" ");
  return <div className="chart">
    <svg viewBox="0 0 640 162" role="img" aria-label={`${metric.label} over time, range ${metricValue(low, metric.digits)} to ${metricValue(high, metric.digits)} ${metric.unit ?? ""}`.trim()}>
      {[36, 72, 108, 144].map((y) => <line key={y} x1="16" x2="624" y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 5" />)}
      <polygon points={`${coordinates[0][0]},145 ${line} ${coordinates.at(-1)[0]},145`} fill={metric.color} opacity=".12" />
      <polyline points={line} fill="none" stroke={metric.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
    {axis}
  </div>;
}

export default function SensorMonitor() {
  const [data, setData] = useState({ mode: null, readings: [] });
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(metrics[1]);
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
        if (response.ok) setData({ mode: body.mode, readings: body.readings ?? [] });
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
  const rgb = latest?.sensors?.rgb;
  const color = rgbColor(rgb);
  const trendRows = latest ? visible.filter((row) => row.deviceId === latest.deviceId) : [];
  const stale = latest && checkedAt - Date.parse(latest.measuredAt) > 60000;
  const raw = latest?.sensors?.raw;
  const partial = raw && [raw.phVoltage, raw.ntcVoltage, raw.colorHz].some((value) => value == null);
  const rawReading = latest?.state === "measured" ? undefined : trendRows.find((row) => row.sensors?.raw);
  const displayedRaw = rawReading?.sensors.raw;
  const pastRaw = rawReading && (rawReading !== latest || stale || Boolean(error));
  const state = error || (stale ? "Stale reading"
    : latest?.state === "sensor_error" ? "Sensor error"
    : latest?.state === "calibrating" ? (partial ? "Receiving partial readings" : "Calibration required")
    : latest ? "Receiving readings" : data.mode ? "Waiting for device" : "Connecting");
  const healthy = !error && !stale && latest?.state === "measured";

  return <main className="workspace">
    <SiteHeader active="monitor" />
    <section className="intro">
      <div>
        <p className="eyebrow">Device telemetry</p>
        <h1>Compound monitor</h1>
        <p>Follow pH, measured color and temperature readings from the Raspberry Pi.</p>
      </div>
      <div className="device-status" role="status">
        <span aria-hidden="true" className={healthy ? "status-dot online" : "status-dot"} />
        <div><strong>{state}</strong><span>{latest?.deviceId ?? "Raspberry Pi 2 Model B"}{data.mode === "demo" ? " · Demo data" : ""}</span></div>
      </div>
    </section>


    {latest?.error && !latest.error.startsWith("ADS1115 A0 is above 3.25 V") && (
      <p className="notice" role="alert">{latest.error}</p>
    )}
    {rawReading && <section className="panel notice" aria-label="Raw sensor readings">
      <h2>{pastRaw ? "Last raw sensor readings" : "Live raw sensor readings"}</h2>
      <p>Measured <time dateTime={rawReading.measuredAt}>{new Date(rawReading.measuredAt).toLocaleString()}</time>{pastRaw ? " · Historical" : ""}</p>
      <dl>
        <div><dt>pH input, ADS1115 A0</dt><dd>{displayedRaw?.phVoltage == null ? "Unavailable" : `${displayedRaw.phVoltage} V`}</dd></div>
        <div><dt>NTC input, ADS1115 A1</dt><dd>{displayedRaw?.ntcVoltage == null ? "Unavailable" : `${displayedRaw.ntcVoltage} V`}</dd></div>
        <div><dt>TCS3200 red / green / blue</dt><dd>{displayedRaw?.colorHz ? `${displayedRaw.colorHz.join(" / ")} Hz` : "Unavailable"}</dd></div>
      </dl>
    </section>}

    <section className="cards" aria-label="Latest measurements">
      {metrics.map((metric) => <article key={metric.key} className={`panel reading reading-${metric.key}`}>
        <h2>{metric.label}</h2>
        {metric.key === "rgb" ? <>
          <span className="reading-swatch" aria-hidden="true" style={color ? { backgroundColor: color } : undefined} />
          <span className="detail">{color ? `RGB ${rgb.join(" / ")}` : "No color reading"}</span>
        </> : <>
          <strong>{metricValue(latest?.sensors?.[metric.key], metric.digits)}</strong>
          {metric.unit && <span className="detail">{metric.unit}</span>}
        </>}
      </article>)}
    </section>

    <div className="split">
      <section className="panel trends">
        <h2>Measurement history</h2>
        <div className="tabs" role="group" aria-label="History measurement">{metrics.map((metric) => <button type="button" aria-pressed={selected.key === metric.key} onClick={() => setSelected(metric)} key={metric.key}>{metric.label}</button>)}</div>
        <Trend points={trendRows} metric={selected} />
      </section>
      <section className="panel results">
        <h2>Device-reported screening</h2>
        <dl>
          <div><dt>Acidity</dt><dd>{output?.acidity ?? "—"}</dd></div>
          <div><dt>Device-reported expected color</dt><dd>{output?.expectedColor && <span className="swatch" aria-hidden="true" style={{ backgroundColor: output.expectedColor.hex }} />}{output?.expectedColor?.label ?? "—"}</dd></div>
          <div><dt>Measured indicator RGB</dt><dd><ReadingColor rgb={rgb} /></dd></div>
          <div><dt>Device-reported candidate</dt><dd>{output?.identity?.label ?? "—"}</dd></div>
        </dl>
        {output?.identity && <p className="detail">{output.identity.reason}{output.identity.score != null ? ` · ${Math.round(output.identity.score * 100)}% model score` : ""}</p>}
      </section>
    </div>

    <section className="panel history">
      <h2>Recent readings</h2>
      {visible.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent sensor readings">
        <table><thead><tr><th scope="col">Time</th><th scope="col">Device</th><th scope="col">pH</th><th scope="col">Measured RGB</th><th scope="col">Temp, °C</th><th scope="col">Acidity / state</th><th scope="col">Expected color</th><th scope="col">Device-reported candidate</th></tr></thead><tbody>
          {visible.slice(0, 10).map((row) => <tr key={`${row.deviceId}-${row.eventId}`}>
            <td>{new Date(row.measuredAt).toLocaleString()}</td><td>{row.deviceId}</td><td>{metricValue(row.sensors?.ph, 2)}</td>
            <td><ReadingColor rgb={row.sensors?.rgb} /></td><td>{metricValue(row.sensors?.tempC, 1)}</td>
            <td>{row.outputs?.acidity ?? (row.state === "calibrating" ? "Raw inputs" : "Sensor error")}</td>
            <td>{row.outputs?.expectedColor?.label ?? "—"}</td>
            <td>{row.outputs?.identity?.label ?? "—"}</td>
          </tr>)}
        </tbody></table>
      </div> : <p className="detail">No readings available.</p>}
    </section>
    <footer><span>Calibration {latest?.calibrationId ?? "—"}</span><span>Model {output?.identity?.modelVersion ?? "—"}</span></footer>
  </main>;
}
