"use client";

import { useState } from "react";
import { hexColor, rgbColor } from "../../lib/indicator-color";
import SiteHeader from "../SiteHeader";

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

export default function SamplePrediction() {
  const [fields, setFields] = useState(example);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const channels = [fields.red, fields.green, fields.blue].map((channel) => channel === "" ? NaN : Number(channel));
  const color = rgbColor(channels);
  const hex = color ? hexColor(channels) : null;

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
          temperature_c: Number(fields.temperature_c), ph: Number(fields.ph), color_rgb: channels,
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

  return <main className="workspace">
    <SiteHeader active="prediction" />
    <section className="intro">
      <div>
        <p className="eyebrow">Three-input model</p>
        <h1>Sample prediction</h1>
        <p>Enter pH, temperature and indicator color to classify a sample.</p>
      </div>
    </section>
    <div className="prediction-grid">
      <form className="panel prediction-panel" onSubmit={run}>
        <h2>Sample inputs</h2>
        <div className="input-grid">
          {field("ph", "pH", 0, 14, "any")}
          {field("temperature_c", "Temperature (°C)", 18, 32, "any")}
        </div>
        <fieldset className="color-fields">
          <legend>Indicator color</legend>
          <div className="color-control">
            <input className="color-picker" type="color" aria-label="Choose indicator color" value={hex ?? "#000000"} onChange={(event) => {
              const chosen = event.target.value;
              const [red, green, blue] = [1, 3, 5].map((offset) => String(parseInt(chosen.slice(offset, offset + 2), 16)));
              setFields({ ...fields, red, green, blue });
            }} />
            <span className="color-code">{hex?.toUpperCase() ?? "Enter valid RGB values"}</span>
          </div>
          <div className="input-grid rgb-grid">
            {field("red", "Red", 0, 255, "any")}
            {field("green", "Green", 0, 255, "any")}
            {field("blue", "Blue", 0, 255, "any")}
          </div>
        </fieldset>
        <div className="actions">
          <button className="button" disabled={loading}>{loading ? "Predicting…" : "Run prediction"}</button>
          <button type="button" className="button secondary" onClick={() => setFields(example)}>Load example</button>
        </div>
      </form>
      <section className="panel prediction-panel results" aria-live="polite" aria-busy={loading}>
        <h2>Prediction results</h2>
        {error && <p className="notice" role="alert">{error}</p>}
        <dl>{outputs.map(([key, title]) => {
          const label = result?.outputs[key].label;
          return <div key={key}><dt>{title}</dt><dd>
            {key === "expected_indicator_color" && label && <span className="swatch" aria-hidden="true" style={{ backgroundColor: colors[label] }} />}
            {label?.replaceAll("_", " ") ?? "—"}
          </dd></div>;
        })}</dl>
        {result ? <p className="detail supplied">Input readings · pH {result.readings.ph} · {result.readings.temperature_c} °C · RGB {result.readings.color_rgb.join(" / ")}</p>
          : !error && <p className="detail supplied">{loading ? "Running model…" : "Run a prediction to populate the results."}</p>}
      </section>
    </div>
    <p className="scope">The model was trained on simulations of five compounds. Conductivity and compound matches are estimates. Accuracy on physical samples remains unmeasured.</p>
  </main>;
}
