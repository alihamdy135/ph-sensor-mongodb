"use client";

import { useState } from "react";
import { hexColor, rgbColor } from "../../lib/indicator-color";
import { compoundCatalog } from "../../lib/compound-screening.mjs";
import SiteHeader from "../SiteHeader";

const example = { temperature_c: "25.0", ph: "7.00", red: "80", green: "155", blue: "105" };
const groups = ["Basic", "Acidic", "Neutral", "Excluded"];

export default function SamplePrediction() {
  const [fields, setFields] = useState(example);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const channels = [fields.red, fields.green, fields.blue].map((channel) => channel === "" ? NaN : Number(channel));
  const color = rgbColor(channels);
  const hex = color ? hexColor(channels) : null;

  function field(key, label, min, max, step) {
    return <label key={key}>{label}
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
        body: JSON.stringify({ temperature_c: Number(fields.temperature_c), ph: Number(fields.ph), color_rgb: channels }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setResult(body);
    } catch (failure) {
      setError(failure.message || "Could not screen this sample.");
    } finally {
      setLoading(false);
    }
  }

  return <main className="workspace">
    <SiteHeader active="prediction" />
    <section className="intro">
      <div>
        <p className="eyebrow">pH · color · temperature</p>
        <h1>Compound screening</h1>
        <p>Compare readings with the supplied candidate panel and review possible matches.</p>
      </div>
    </section>
    <p className="notice scope-warning">Exploratory estimate only. This site does not chemically identify a compound, and the new 21-compound panel has not been validated with measured samples.</p>

    <div className="prediction-grid">
      <form className="panel prediction-panel" onSubmit={run}>
        <h2>Sample readings</h2>
        <div className="input-grid">
          {field("ph", "pH", 0, 14, "any")}
          {field("temperature_c", "Temperature (°C)", 0, 80, "any")}
        </div>
        <fieldset className="color-fields">
          <legend>Measured sample color (RGB)</legend>
          <div className="color-control">
            <input className="color-picker" type="color" aria-label="Choose measured sample color" value={hex ?? "#000000"} onChange={(event) => {
              const chosen = event.target.value;
              const [red, green, blue] = [1, 3, 5].map((offset) => String(parseInt(chosen.slice(offset, offset + 2), 16)));
              setFields({ ...fields, red, green, blue });
            }} />
            <span className="color-code">{hex?.toUpperCase() ?? "Enter valid RGB values"}</span>
          </div>
          <div className="input-grid rgb-grid">
            {field("red", "Red", 0, 255, 1)}
            {field("green", "Green", 0, 255, 1)}
            {field("blue", "Blue", 0, 255, 1)}
          </div>
        </fieldset>
        <p className="detail field-note">For color-based candidate hints, read the untreated sample under fixed lighting. If you add a pH indicator, its color mainly reflects pH and cannot be treated as a compound fingerprint.</p>
        <div className="actions">
          <button className="button" disabled={loading}>{loading ? "Screening…" : "Screen sample"}</button>
          <button type="button" className="button secondary" onClick={() => { setFields(example); setResult(null); setError(""); }}>Load example</button>
        </div>
      </form>

      <section className="panel prediction-panel results" aria-live="polite" aria-busy={loading}>
        <h2>Screening estimate</h2>
        {error && <p className="notice" role="alert">{error}</p>}
        {result ? <>
          <dl>
            <div><dt>pH group</dt><dd>{result.outputs.acidity_class}</dd></div>
            <div><dt>Observed RGB family</dt><dd><span className="swatch" aria-hidden="true" style={{ backgroundColor: color }} />{result.outputs.observed_color_family}</dd></div>
            <div><dt>Temperature</dt><dd>{result.readings.temperature_c} °C · context only</dd></div>
            <div><dt>Possible single color cue</dt><dd>{result.outputs.possible_single_color_match ? `${result.outputs.possible_single_color_match.name} (${result.outputs.possible_single_color_match.formula})` : "No unique color cue"}</dd></div>
          </dl>
          <h3 className="candidate-heading">{result.outputs.possible_single_color_match ? "Possible candidate" : `Candidates in the ${result.outputs.acidity_class.toLowerCase()} group`}</h3>
          <ul className="candidate-list">
            {result.outputs.candidate_compounds.map((item) => <li key={item.formula}><strong>{item.name} <span>({item.formula})</span></strong><small>{item.description}</small></li>)}
          </ul>
          <p className="detail supplied">Readings used · pH {result.readings.ph} · {result.readings.temperature_c} °C · RGB {result.readings.color_rgb.join(" / ")}</p>
          <ul className="warning-list">{result.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </> : !error && <p className="trend-empty">{loading ? "Comparing the readings…" : "Enter readings to view the candidate group and any broad color cue."}</p>}
      </section>
    </div>

    <section className="panel catalog-panel">
      <h2>English candidate panel</h2>
      <p className="detail">The categories below follow the list supplied for this project. Screening bands are broad estimates and depend on concentration, temperature, mixtures and sample preparation.</p>
      <div className="catalog-grid">
        {groups.map((group) => <section key={group} className="catalog-group">
          <h3>{group === "Excluded" ? "Excluded from aqueous screening" : `${group} compounds`}</h3>
          <ul>{compoundCatalog.filter((item) => item.group === group).map((item) => <li key={item.formula}><strong>{item.name} ({item.formula})</strong><span>{item.description}</span></li>)}</ul>
        </section>)}
      </div>
    </section>
    <p className="scope">The archived machine-learning model was trained on a simulated five-compound panel. It is not used here to claim a validated 21-class result. Collect and label physical samples before reporting compound-level accuracy.</p>
  </main>;
}
