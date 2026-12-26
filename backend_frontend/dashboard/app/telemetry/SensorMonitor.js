"use client";

import { useEffect, useState } from "react";
import { rgbColor } from "../../lib/indicator-color";
import { estimateColorPh } from "../../lib/color-ph.mjs";
import SiteHeader from "../SiteHeader";

const CU_SO4_COLOR_REFERENCE = {
  id: "cuso4-blue-high-history",
  label: "CuSO₄ history reference",
  ph: 4.5,
  // Blue-dominant history reading identified by the user.
  colorHz: [85, 65, 2518.9],
};

const metrics = [
  { key: "ph", label: "pH", rawKey: "phVoltage", rawUnit: "V", rawLabel: "Color-derived pH estimate", unit: "pH", digits: 2, color: "#bdf67a" },
  { key: "rgb", label: "Sample color", rawKey: "colorHz", rawUnit: "Hz", rawLabel: "Red / green / blue frequency" },
  { key: "tempC", label: "Temperature", rawKey: "ntcVoltage", rawUnit: "V", rawLabel: "ADS1115 A1 voltage", unit: "°C", digits: 1, color: "#ffbd8b" },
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

const channels = ["Red", "Green", "Blue"];
const channelColors = ["#ff777f", "#81e69a", "#92b8ff"];

function FrequencyReading({ frequencies }) {
  if (!Array.isArray(frequencies) || frequencies.length !== 3) return "—";
  return <span>{frequencies.map((value, index) =>
    <span key={channels[index]} style={{ color: channelColors[index], marginRight: "0.65em", whiteSpace: "nowrap" }}>
      {channels[index][0]} {metricValue(value, 1)} Hz
    </span>)}</span>;
}

const valueList = (row, metric, raw, colorReferences = []) => {
  if (!raw && metric.key === "ph") {
    const estimate = estimateColorPh(row?.sensors?.raw?.colorHz, colorReferences, row?.eventId);
    if (estimate) return [estimate.ph];
  }
  const value = raw ? row?.sensors?.raw?.[metric.rawKey] : row?.sensors?.[metric.key];
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
    ? value : Number.isFinite(value) ? [value] : null;
};

function Trend({ points, metric, raw, bars, colorReferences = [] }) {
  const values = points.flatMap((row) => {
    const values = valueList(row, metric, raw, colorReferences);
    return values ? [{ row, values }] : [];
  }).reverse();
  if (!values.length) return <p className="detail">No readings of this type on this page.</p>;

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
  const colors = metric.key === "rgb" ? channelColors : [metric.color];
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
        const description = `${new Date(row.measuredAt).toLocaleString()} · ${metric.key === "rgb" ? channels[channel] + " " : ""}${value} ${unit || ""}`;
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
  const rgb = latest?.sensors?.rgb;
  const page = archive.at(-1) ?? data;
  const historyRows = page.readings;
  const chartUsesRaw = selected.key === "rgb";
  const colorHistory = [...visible, ...archive.flatMap((historyPage) => historyPage.readings ?? [])];
  const colorReferences = [
    CU_SO4_COLOR_REFERENCE,
    ...colorHistory
      .filter((row) => Number.isFinite(row.sensors?.ph) &&
        Array.isArray(row.sensors?.raw?.colorHz) &&
        row.sensors.raw.colorHz.length === 3)
      .map((row) => ({
        id: row.eventId,
        label: "Paired Pi history",
        ph: row.sensors.ph,
        colorHz: row.sensors.raw.colorHz,
      })),
  ];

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
        <p>Live Raspberry Pi readings. The pH box uses an automatic color-derived estimate from the CuSO₄ reference and paired color/pH history; temperature remains a Pi reading.</p>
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
        const current = valueList(latest, metric, false, colorReferences);
        const reading = current ? latest : data.latestBySensor?.[metric.key] ??
          visible.find((row) => valueList(row, metric, false, colorReferences));
        const value = valueList(reading, metric, false, colorReferences);
        const rawAvailable = valueList(latest, metric, true, colorReferences) || valueList(reading, metric, true, colorReferences);
        const historical = reading && (!current || stale || Boolean(error));
        const colorEstimate = metric.key === "ph"
          ? estimateColorPh(reading?.sensors?.raw?.colorHz, colorReferences, reading?.eventId)
          : null;
        return <article key={metric.key} className={`panel reading reading-${metric.key}`}>
          <h2>{metric.label}</h2>
          {value && (metric.key === "rgb" ? <ReadingColor rgb={value} /> :
            <strong>{metricValue(value[0], metric.digits)} {metric.unit}</strong>)}
          {!value && metric.key === "rgb" && rawAvailable && <FrequencyReading frequencies={rawAvailable} />}
          {!value && metric.key === "ph" && <span className="detail">Waiting for a color reading and paired history.</span>}
          {!value && metric.key !== "rgb" && metric.key !== "ph" && <span className="detail">{rawAvailable ? "No converted reading" : "No reading available"}</span>}
          {reading && metric.key === "ph" && <span className="detail">
            {colorEstimate ? `Color-derived estimate · ${colorEstimate.nearestLabel}` : "Pi pH reading · color estimate unavailable"}
          </span>}
          {reading && <span className="detail">{historical ? "Last available · " : ""}<time dateTime={reading.measuredAt}>{new Date(reading.measuredAt).toLocaleString()}</time></span>}
        </article>;
      })}
    </section>

    <div className="split">
      <section className="panel trends">
        <h2>Measurement history</h2>
        <div className="tabs" role="group" aria-label="History measurement">{metrics.map((metric) => <button type="button" aria-pressed={selected.key === metric.key} onClick={() => setSelected(metric)} key={metric.key}>{metric.label}</button>)}</div>
        {selected.key !== "rgb" && !historyRows.some((row) => valueList(row, selected, false, colorReferences)) && <p className="detail">{`No ${selected.label} readings on this page yet. New readings will appear after the Pi uploads again.`}</p>}
        {selected.key === "rgb" && <p className="detail">{channels.map((channel, i) =>
          <span key={channel} style={{ color: channelColors[i], marginRight: "1em" }}>{channel}</span>)}</p>}
        <Trend points={historyRows} metric={selected} raw={chartUsesRaw} bars={false} colorReferences={colorReferences} />
        <Trend points={historyRows} metric={selected} raw={chartUsesRaw} bars colorReferences={colorReferences} />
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
      <h2>Reading history</h2>
      <div className="tabs" role="group" aria-label="History pages">
        <button type="button" disabled={!archive.length || historyLoading} onClick={() => setArchive((pages) => pages.slice(0, -1))}>Newer readings</button>
        <button type="button" disabled={!page.nextCursor || historyLoading} onClick={loadOlder}>{historyLoading ? "Loading…" : "Older readings"}</button>
      </div>
      <p className="detail">{archive.length ? `History page ${archive.length + 1}` : "Latest readings · Refreshes automatically"}</p>
      {historyError && <p role="alert">{historyError}</p>}
      {historyRows.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Recent sensor readings">
        <table><thead><tr><th scope="col">Time</th><th scope="col">Device</th><th scope="col">pH (Pi)</th><th scope="col">pH from color</th><th scope="col">Measured RGB</th><th scope="col">Temp, °C</th><th scope="col">Color R / G / B, Hz</th><th scope="col">Acidity / state</th><th scope="col">Expected color</th><th scope="col">Device-reported candidate</th></tr></thead><tbody>
          {historyRows.map((row) => <tr key={`${row.deviceId}-${row.eventId}`}>
            <td>{new Date(row.measuredAt).toLocaleString()}</td><td>{row.deviceId}</td><td>{row.sensors?.ph != null ? metricValue(row.sensors.ph, 2) : row.sensors?.raw?.phVoltage != null ? "Needs calibration" : "—"}</td>
            <td>{estimateColorPh(row.sensors?.raw?.colorHz, colorReferences)?.ph != null ? metricValue(estimateColorPh(row.sensors.raw.colorHz, colorReferences).ph, 2) : "—"}</td>
            <td><ReadingColor rgb={row.sensors?.rgb} /></td>
            <td>{row.sensors?.tempC != null ? metricValue(row.sensors.tempC, 1) : row.sensors?.raw?.ntcVoltage != null ? "Needs calibration" : "—"}</td>
            <td>{row.sensors?.raw?.colorHz?.join(" / ") ?? "—"}</td>
            <td>{row.outputs?.acidity ?? (row.state === "estimated" ? "Scaled estimate" : row.state === "calibrating" ? "No converted reading" : row.state === "sensor_error" ? "Sensor error" : "—")}</td>
            <td>{row.outputs?.expectedColor?.label ?? "—"}</td>
            <td>{row.outputs?.identity?.label ?? "—"}</td>
          </tr>)}
        </tbody></table>
      </div> : <p className="detail">No readings available.</p>}
    </section>
    <footer><span>Calibration {latest?.calibrationId ?? "—"}</span><span>Model {output?.identity?.modelVersion ?? "—"}</span></footer>
  </main>;
}
