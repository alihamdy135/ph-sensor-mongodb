"use client";

import { useEffect, useState } from "react";
import { rgbColor } from "../../lib/indicator-color";
import { COLOR_PH_CALIBRATION_KEY, distinctPhCount, estimateColorPh } from "../../lib/color-ph.mjs";
import SiteHeader from "../SiteHeader";

const metrics = [
  { key: "ph", label: "pH (Pi)", rawKey: "phVoltage", rawUnit: "V", rawLabel: "ADS1115 A0 voltage", digits: 2, color: "#bdf67a" },
  { key: "colorPh", label: "pH from color", rawKey: "colorHz", rawUnit: "Hz", rawLabel: "Color-reference estimate", unit: "pH", digits: 2, color: "#cf9aff" },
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
  if (!raw && metric.key === "colorPh") {
    const estimate = estimateColorPh(row?.sensors?.raw?.colorHz, colorReferences);
    return estimate ? [estimate.ph] : null;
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
  const [selected, setSelected] = useState(metrics[2]);
  const [archive, setArchive] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [checkedAt, setCheckedAt] = useState(0);
  const [colorReferences, setColorReferences] = useState([]);
  const [referencesReady, setReferencesReady] = useState(false);
  const [referenceLabel, setReferenceLabel] = useState("CuSO₄");
  const [referencePh, setReferencePh] = useState("4.5");
  const [referenceSample, setReferenceSample] = useState(null);
  const [calibrationMessage, setCalibrationMessage] = useState("");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLOR_PH_CALIBRATION_KEY) || "[]");
      if (Array.isArray(saved)) setColorReferences(saved.filter((reference) =>
        typeof reference?.id === "string" && typeof reference?.label === "string" &&
        Number.isFinite(reference?.ph) && reference.ph >= 0 && reference.ph <= 14 &&
        Array.isArray(reference?.colorHz) && reference.colorHz.length === 3 &&
        reference.colorHz.every((value) => Number.isFinite(value) && value >= 0)));
    } catch {
      setColorReferences([]);
    }
    setReferencesReady(true);
  }, []);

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
  const referenceRows = [...visible, ...archive.flatMap((historyPage) => historyPage.readings ?? [])]
    .filter((row) => Array.isArray(row.sensors?.raw?.colorHz) && row.sensors.raw.colorHz.length === 3);
  const colorPhEstimate = estimateColorPh(latest?.sensors?.raw?.colorHz, colorReferences);
  const uniqueReferencePh = distinctPhCount(colorReferences);

  function saveColorReference(event) {
    event.preventDefault();
    const source = referenceSample ?? latest;
    const frequencies = source?.sensors?.raw?.colorHz;
    const ph = Number(referencePh);
    const label = referenceLabel.trim();
    if (!label || !Array.isArray(frequencies) || frequencies.length !== 3 ||
        !frequencies.every((value) => Number.isFinite(value) && value >= 0) ||
        !Number.isFinite(ph) || ph < 0 || ph > 14) {
      setCalibrationMessage("Choose a reading with R/G/B frequencies and enter a sample label and pH from 0 to 14.");
      return;
    }
    const next = [...colorReferences, {
      id: crypto.randomUUID(),
      label,
      ph,
      colorHz: frequencies,
      measuredAt: source.measuredAt,
    }];
    try {
      localStorage.setItem(COLOR_PH_CALIBRATION_KEY, JSON.stringify(next));
      setColorReferences(next);
      setCalibrationMessage(`Saved ${label} at pH ${ph.toFixed(2)} from the selected color reading.`);
      setReferenceSample(null);
    } catch {
      setCalibrationMessage("Could not save this calibration in the browser.");
    }
  }

  function removeColorReference(id) {
    const next = colorReferences.filter((reference) => reference.id !== id);
    try {
      localStorage.setItem(COLOR_PH_CALIBRATION_KEY, JSON.stringify(next));
      setColorReferences(next);
      setCalibrationMessage("Removed the selected color reference.");
    } catch {
      setCalibrationMessage("Could not update the saved calibration.");
    }
  }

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
        <p>Live Raspberry Pi readings. pH and temperature use uncalibrated linear estimates; color is shown as R/G/B frequency.</p>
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
        return <article key={metric.key} className={`panel reading reading-${metric.key}`}>
          <h2>{metric.label}</h2>
          {value && (metric.key === "rgb" ? <ReadingColor rgb={value} /> :
            <strong>{metricValue(value[0], metric.digits)} {metric.unit}</strong>)}
          {!value && metric.key === "rgb" && rawAvailable && <FrequencyReading frequencies={rawAvailable} />}
          {!value && metric.key === "colorPh" && <span className="detail">Add three labeled pH levels to enable the color estimate.</span>}
          {!value && metric.key !== "rgb" && metric.key !== "colorPh" && <span className="detail">{rawAvailable ? "No converted reading" : "No reading available"}</span>}
          {reading?.state === "estimated" && metric.key === "ph" && <span className="detail">Uncalibrated Pi linear estimate</span>}
          {metric.key === "colorPh" && colorPhEstimate && <span className="detail">Color estimate · nearest reference: {colorPhEstimate.nearestLabel}</span>}
          {reading && <span className="detail">{historical ? "Last available · " : ""}<time dateTime={reading.measuredAt}>{new Date(reading.measuredAt).toLocaleString()}</time></span>}
        </article>;
      })}
    </section>

    <section className="panel color-calibration">
      <h2>Color-to-pH calibration</h2>
      <p className="detail">This estimate uses the TCS3200 R/G/B frequencies and the labeled reference samples below. It does not use the pH value from ADS1115 A0. Use the same indicator chemistry, lighting and sensor position for every reference. CuSO₄ at pH 4.5 is prefilled as your first sample; a single sample cannot calibrate the full pH range.</p>
      <form className="calibration-form" onSubmit={saveColorReference}>
        <div className="input-grid">
          <label>Known sample
            <input value={referenceLabel} onChange={(event) => setReferenceLabel(event.target.value)} maxLength={60} required />
          </label>
          <label>Known pH
            <input type="number" min="0" max="14" step="0.01" value={referencePh} onChange={(event) => setReferencePh(event.target.value)} required />
          </label>
          <label className="reference-source">Color reading to label
            <select value={referenceSample?.eventId ?? latest?.eventId ?? ""} onChange={(event) => {
              const row = referenceRows.find((item) => item.eventId === event.target.value);
              setReferenceSample(row ? { eventId: row.eventId, measuredAt: row.measuredAt, sensors: row.sensors } : null);
            }} disabled={!referenceRows.length}>
              {referenceRows.map((row) => {
                const [red, green, blue] = row.sensors.raw.colorHz;
                const blueHighest = blue > red && blue > green;
                return <option key={row.eventId} value={row.eventId}>
                  {new Date(row.measuredAt).toLocaleString()} · R/G/B {red.toFixed(1)}/{green.toFixed(1)}/{blue.toFixed(1)} Hz{blueHighest ? " · blue highest" : ""}
                </option>;
              })}
            </select>
          </label>
        </div>
        <div className="actions">
          <button className="button" type="submit" disabled={!referencesReady || !referenceRows.length}>Save color reference</button>
          <button className="button secondary" type="button" onClick={() => setReferenceSample(null)}>Use latest live color</button>
        </div>
      </form>
      {calibrationMessage && <p className="detail" role="status">{calibrationMessage}</p>}
      <p className="detail">{colorReferences.length} saved samples · {uniqueReferencePh} distinct pH levels · saved in this browser</p>
      {colorReferences.length > 0 && <ul className="reference-list">
        {colorReferences.map((reference) => <li key={reference.id}>
          <span><strong>{reference.label}</strong> · pH {Number(reference.ph).toFixed(2)} · R/G/B {reference.colorHz.map((value) => Number(value).toFixed(1)).join(" / ")} Hz</span>
          <button className="reference-remove" type="button" onClick={() => removeColorReference(reference.id)} aria-label={`Remove ${reference.label} pH ${reference.ph} reference`}>Remove</button>
        </li>)}
      </ul>}
      {uniqueReferencePh < 3 && <p className="detail">Add known samples at at least three different pH values. The site will leave color-derived pH blank until then.</p>}
    </section>

    <div className="split">
      <section className="panel trends">
        <h2>Measurement history</h2>
        <div className="tabs" role="group" aria-label="History measurement">{metrics.map((metric) => <button type="button" aria-pressed={selected.key === metric.key} onClick={() => setSelected(metric)} key={metric.key}>{metric.label}</button>)}</div>
        {selected.key !== "rgb" && !historyRows.some((row) => valueList(row, selected, false, colorReferences)) && <p className="detail">{selected.key === "colorPh" ? "Need three labeled pH references before color-based readings can be calculated." : `No ${selected.label} readings on this page yet. New readings will appear after the Pi uploads again.`}</p>}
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
