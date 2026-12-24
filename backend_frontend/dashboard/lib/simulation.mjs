import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

let model;

export function predictSample({ temperature_c, ph, color_rgb } = {}) {
  if (!Array.isArray(color_rgb) || color_rgb.length !== 3 ||
      ![temperature_c, ph, ...color_rgb].every(Number.isFinite)) {
    throw new RangeError("Enter numeric temperature, pH and all three RGB channels.");
  }
  if (temperature_c < 18 || temperature_c > 32 || ph < 0 || ph > 14 ||
      color_rgb.some((value) => value < 0 || value > 255)) {
    throw new RangeError("Use 18–32 °C, pH 0–14 and RGB channels from 0–255.");
  }

  model ??= JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "model/model_simulation.json.gz"))));
  const features = [temperature_c, ph, ...color_rgb].map(Math.fround);
  const sums = model.classes.map((labels) => labels.map(() => 0));
  for (const tree of model.trees) {
    let node = 0;
    while (tree.left[node] !== -1) {
      node = features[tree.feature[node]] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
    }
    tree.leaves[String(node)].forEach((probabilities, output) => {
      probabilities.forEach((score, index) => { sums[output][index] += score / model.trees.length; });
    });
  }

  const outputs = Object.fromEntries(model.outputs.map((name, output) => {
    const scores = sums[output];
    const best = scores.reduce((index, score, current) => score > scores[index] ? current : index, 0);
    return [name, { label: model.classes[output][best], model_score: scores[best] }];
  }));

  return {
    data_basis: "simulation",
    readings: { temperature_c, ph, color_rgb },
    outputs,
  };
}
