"use client";

import Link from "next/link";
import { useState } from "react";
import "./simulation.css";

const outputs = [
  ["acidity_class", "Acidity classification"],
  ["conductivity_class", "Estimated conductivity band"],
  ["expected_indicator_color", "Expected indicator color"],
  ["compound_name", "Panel compound match"],
];
const colors = {
  Red: "#b23635", Orange: "#e98135", Yellow: "#e6ca44", Green: "#51a664",
  "Blue-green": "#2b9e9b", Blue: "#3d6fb0", Purple: "#7745a5",
};
const example = { temperature_c: "25.231", ph: "6.9601", red: "83", green: "151", blue: "87" };

export default function Simulation() {
  const [fields, setFields] = useState(example);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const channels = [fields.red, fields.green, fields.blue];
  const validColor = channels.every((channel) => channel !== "" && Number(channel) >= 0 && Number(channel) <= 255);

  function field(key, label, min, max, step) {
    return <label>{label}
      <input type="number" required min={min} max={max} step={step} value={fields[key]}
        onChange={(event) => setFields({ ...fields, [key]: event.target.value })} />
    </label>;
  }

  async function run(event) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const response = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          temperature_c: Number(fields.temperature_c), ph: Number(fields.ph),
          color_rgb: [Number(fields.red), Number(fields.green), Number(fields.blue)],
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setResult(body);
    } catch (failure) {
      setError(failure.message || "Could not run the prediction.");
    } finally {
      setLoading(false);
    }
  }

  return <main className="simulation">
    <header className="sim-top"><Link className="brand" href="/">PH Sensor</Link><Link href="/telemetry">Sensor dashboard</Link></header>
    <section className="sim-intro">
      <h1>Sample prediction</h1>
      <p>Enter temperature, pH and indicator RGB to run the model trained on simulated samples.</p>
    </section>
    <div className="sim-grid">
      <form className="panel sim-card" onSubmit={run}>
        <h2>Sample readings</h2>
        <div className="sim-inputs">
          {field("temperature_c", "Temperature (°C)", 18, 32, "any")}
          {field("ph", "pH", 0, 14, "any")}
        </div>
        <fieldset><legend>
          {validColor && <span className="sim-swatch" aria-hidden="true" style={{ backgroundColor: `rgb(${channels.join(",")})` }} />}
          Indicator RGB
        </legend>
          <div className="sim-rgb">
            {field("red", "Red", 0, 255, "any")}
            {field("green", "Green", 0, 255, "any")}
            {field("blue", "Blue", 0, 255, "any")}
          </div>
        </fieldset>
        <div className="sim-actions">
          <button disabled={loading}>{loading ? "Predicting…" : "Run prediction"}</button>
          <button type="button" className="sim-secondary" onClick={() => setFields(example)}>Load example</button>
        </div>
      </form>
      <section className="panel sim-card" aria-live="polite" aria-busy={loading}>
        <h2>Simulation output</h2>
        {error && <p role="alert">{error}</p>}
        {result ? <>
          <dl>{outputs.map(([key, title]) => {
            const label = result.outputs[key].label;
            return <div key={key}><dt>{title}</dt><dd>
              {key === "expected_indicator_color" && <span className="sim-swatch" style={{ backgroundColor: colors[label] }} />}
              {label.replaceAll("_", " ")}
            </dd></div>;
          })}</dl>
          <p className="sim-supplied">{result.readings.temperature_c} °C · pH {result.readings.ph} · RGB {result.readings.color_rgb.join(", ")}</p>
        </> : !error && <p>{loading ? "Running model…" : "Run a prediction to view the four outputs."}</p>}
      </section>
    </div>
    <p className="sim-scope">The model evaluates five simulated classes: acetic acid, citric acid, sodium bicarbonate, sodium carbonate and distilled water. The conductivity and compound outputs are simulation estimates. Performance on physical samples remains unmeasured.</p>
  </main>;
}
