"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const metrics = [
  { key: "ph", label: "pH", unit: "pH", digits: 2, color: "#147a72" },
  { key: "ec25", label: "Conductivity", unit: "µS/cm at 25 °C", digits: 0, color: "#535f9f" },
  { key: "tempC", label: "Temperature", unit: "°C", digits: 1, color: "#a46635" },
];

function metricValue(value, digits) {
  return value == null ? "—" : Number(value).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function Trend({ points, metric }) {
  const values = points.filter((point) => point.sensors).slice(0, 36).reverse();
  if (values.length < 2) return <div className="chart empty">Waiting for more measurements</div>;
  const ys = values.map((point) => point.sensors[metric.key]);
  const low = Math.min(...ys);
  const high = Math.max(...ys);
  const padding = Math.max((high - low) * 0.13, metric.key === "ec25" ? 10 : 0.2);
  const start = Date.parse(values[0].measuredAt);
  const span = Math.max(1, Date.parse(values.at(-1).measuredAt) - start);
  const coordinates = values.map((point, index) => {
    const x = 16 + 608 * (Date.parse(point.measuredAt) - start) / span;
    const y = 145 - (ys[index] - low + padding) / (high - low + 2 * padding) * 128;
    return [x, y];
  });
  const line = coordinates.map((point) => point.join(",")).join(" ");
  return <div className="chart">
    <svg viewBox="0 0 640 162" role="img" aria-label={`${metric.label} over time, range ${metricValue(low, metric.digits)} to ${metricValue(high, metric.digits)} ${metric.unit}`}>
      {[36, 72, 108, 144].map((y) => <line key={y} x1="16" x2="624" y1={y} y2={y} stroke="#dce7e4" strokeDasharray="3 5" />)}
      <polygon points={`${coordinates[0][0]},145 ${line} ${coordinates.at(-1)[0]},145`} fill={metric.color} opacity=".1" />
      <polyline points={line} fill="none" stroke={metric.color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="axis"><span>{new Date(start).toLocaleTimeString()}</span><span>{new Date(values.at(-1).measuredAt).toLocaleTimeString()}</span></div>
  </div>;
}

export default function Dashboard() {
  const [data, setData] = useState({ mode: null, readings: [] });
  const [error, setError] = useState("");
  const [pendingToken, setPendingToken] = useState("");
  const [token, setToken] = useState("");
  const [device, setDevice] = useState("");
  const [selected, setSelected] = useState(metrics[0]);
  const [checkedAt, setCheckedAt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function refresh() {
      try {
        const response = await fetch(`/api/readings${device ? `?device=${encodeURIComponent(device)}` : ""}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store", signal: controller.signal,
        });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (response.ok || response.status === 401) setData({ mode: body.mode, readings: body.readings ?? [] });
        setError(response.ok ? "" : body.error || "Could not load readings");
        setCheckedAt(Date.now());
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError("Connection interrupted");
          setCheckedAt(Date.now());
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 10000);
      }
    }
    refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [device, token]);

  const visible = device ? data.readings.filter((row) => row.deviceId === device) : data.readings;
  const latest = visible[0];
  const output = latest?.outputs;
  const rgb = latest?.sensors?.rgb;
  const trendRows = latest ? visible.filter((row) => row.deviceId === latest.deviceId) : [];
  const stale = latest && checkedAt - Date.parse(latest.measuredAt) > 60000;
  const state = error || (latest?.state === "sensor_error" ? "Sensor error"
    : stale ? "Stale reading" : latest ? "Receiving readings" : "Waiting for device");
  return <main>
    <header className="top">
      <a href="/" className="brand"><span aria-hidden="true" className="mark"><i /></span>PH Sensor</a>
      <Link href="/simulation" className="mode">Try sample prediction</Link>
      <div className="mode"><i />{data.mode === "demo" ? "Demo data" : data.mode === "live" ? "Live telemetry" : "Connecting"}</div>
    </header>
    <section className="intro">
      <div><p className="eyebrow">WATER ANALYSIS</p><h1>Sample monitor</h1><p>Track sensor readings, indicator color and sample classification.</p></div>
      <div className="device"><span className={!error && latest && !stale && latest.state === "measured" ? "dot ok" : "dot"} /><div><b>{state}</b><small>{latest?.deviceId ?? "Raspberry Pi 2 Model B"}{latest ? ` · ${new Date(latest.measuredAt).toLocaleTimeString()}` : ""}</small></div></div>
    </section>
    {data.mode === "live" && <form className="access" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      setDevice(String(fields.get("device")).trim());
      if (pendingToken) { setToken(pendingToken.trim()); setPendingToken(""); }
    }}>
      <label>Viewer token<input type="password" autoComplete="off" value={pendingToken} onChange={(event) => setPendingToken(event.target.value)} placeholder={token ? "Enter to replace token" : "Enter viewer token"} /></label>
      <label>Device ID<input name="device" maxLength={48} pattern="[a-zA-Z0-9_\-]+" placeholder="All devices" /></label>
      <button type="submit">Load readings</button>
    </form>}
    {latest?.error && <p className="notice">{latest.error}</p>}
    <section className="cards" aria-label="Latest measurements">
      {metrics.map((metric) => <article key={metric.key} className="panel reading">
        <span>{metric.label}</span><strong>{metricValue(latest?.sensors?.[metric.key], metric.digits)}</strong>
        <span>{metric.unit}</span>
      </article>)}
    </section>
    <div className="split">
      <section className="panel trends">
        <h2>Measurement trends</h2>
        <div className="tabs" aria-label="Trend measurement">{metrics.map((metric) => <button type="button" aria-pressed={selected.key === metric.key} onClick={() => setSelected(metric)} key={metric.key}>{metric.label}</button>)}</div>
        <Trend points={trendRows} metric={selected} />
      </section>
      <section className="panel results">
        <h2>Sample result</h2>
        <dl>
          <div><dt>Acidity</dt><dd>{output?.acidity ?? "—"}</dd></div>
          <div><dt>Conductivity band</dt><dd>{output?.conductivity ?? "—"}</dd></div>
          <div><dt>Expected indicator color</dt><dd>{output?.expectedColor && <i style={{ backgroundColor: output.expectedColor.hex }} />}{output?.expectedColor?.label ?? "—"}</dd></div>
          <div><dt>Measured indicator RGB</dt><dd>{rgb && <i style={{ backgroundColor: `rgb(${rgb.join(",")})` }} />}{rgb?.join(" / ") ?? "—"}</dd></div>
          <div><dt>Compound match</dt><dd>{output?.identity?.label ?? "—"}</dd></div>
        </dl>
        {output?.identity && <p className="detail">{output.identity.reason}{output.identity.score != null ? ` · ${Math.round(output.identity.score * 100)}% model score` : ""}</p>}
      </section>
    </div>
    <section className="panel history"><h2>Recent readings</h2>
      {visible.length ? <div className="table-wrap"><table><thead><tr><th scope="col">Time</th><th scope="col">Device</th><th scope="col">pH</th><th scope="col">EC, µS/cm</th><th scope="col">Temp, °C</th><th scope="col">Acidity / state</th><th scope="col">EC band</th><th scope="col">Expected color</th><th scope="col">Compound</th></tr></thead><tbody>
        {visible.slice(0, 10).map((row) => <tr key={`${row.deviceId}-${row.eventId}`}>
          <td>{new Date(row.measuredAt).toLocaleString()}</td><td>{row.deviceId}</td><td>{metricValue(row.sensors?.ph, 2)}</td>
          <td>{metricValue(row.sensors?.ec25, 0)}</td><td>{metricValue(row.sensors?.tempC, 1)}</td>
          <td>{row.outputs?.acidity ?? "Sensor error"}</td>
          <td>{row.outputs?.conductivity ?? "—"}</td>
          <td>{row.outputs?.expectedColor?.label ?? "—"}</td>
          <td>{row.outputs?.identity?.label ?? "—"}</td>
        </tr>)}
      </tbody></table></div> : <p className="detail">No readings available.</p>}
    </section>
    <footer>Calibration {latest?.calibrationId ?? "—"} <span>Model {output?.identity?.modelVersion ?? "—"}</span></footer>
  </main>;
}
