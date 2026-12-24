const compounds = [
  { name: "Potassium hydroxide", formula: "KOH", group: "Basic", description: "Strong base" },
  { name: "Magnesium hydroxide", formula: "Mg(OH)₂", group: "Basic", description: "Base" },
  { name: "Calcium oxide", formula: "CaO", group: "Basic", description: "Basic oxide; reacts with water" },
  { name: "Copper oxide", formula: "CuO", group: "Basic", description: "Basic oxide; poorly soluble in water" },
  { name: "Calcium carbide", formula: "CaC₂", group: "Excluded", description: "Reacts with water to release flammable acetylene" },
  { name: "Calcium carbonate", formula: "CaCO₃", group: "Basic", description: "Basic salt; low solubility" },
  { name: "Potassium carbonate", formula: "K₂CO₃", group: "Basic", description: "Anhydrous basic salt" },
  { name: "Potassium chromate", formula: "K₂CrO₄", group: "Basic", description: "Basic salt; yellow color cue; contains chromium(VI)", colorCue: "yellow" },
  { name: "Sodium carbonate", formula: "Na₂CO₃", group: "Basic", description: "Basic salt" },
  { name: "Ammonium carbonate", formula: "(NH₄)₂CO₃", group: "Basic", description: "Mildly basic salt" },
  { name: "Ammonium chloride", formula: "NH₄Cl", group: "Acidic", description: "Acidic salt" },
  { name: "Ammonium nitrate", formula: "NH₄NO₃", group: "Acidic", description: "Acidic salt" },
  { name: "Ammonium sulfate", formula: "(NH₄)₂SO₄", group: "Acidic", description: "Acidic salt" },
  { name: "Zinc chloride", formula: "ZnCl₂", group: "Acidic", description: "Acidic in water" },
  { name: "Copper sulfate", formula: "CuSO₄", group: "Acidic", description: "Acidic in water; blue color cue", colorCue: "blue" },
  { name: "Iron(II) chloride", formula: "FeCl₂", group: "Acidic", description: "Weakly acidic in water; pale green color cue", colorCue: "green" },
  { name: "Potassium dichromate", formula: "K₂Cr₂O₇", group: "Acidic", description: "Slightly acidic in water; orange color cue; contains chromium(VI)", colorCue: "orange" },
  { name: "Potassium chloride", formula: "KCl", group: "Neutral", description: "Neutral salt" },
  { name: "Potassium iodide", formula: "KI", group: "Neutral", description: "Neutral salt" },
  { name: "Potassium sulfate", formula: "K₂SO₄", group: "Neutral", description: "Neutral salt" },
  { name: "Magnesium chloride", formula: "MgCl₂", group: "Neutral", description: "Nearly neutral or very mildly acidic" },
];
export const compoundCatalog = compounds;

function describeColor([red, green, blue]) {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  if (max < 30 || max - min < 18) return "unclassified";
  if (red > green * 1.32 && green > blue * 1.2) return "orange";
  if (red > blue * 1.25 && green > blue * 1.22 && Math.abs(red - green) < 110) return "yellow";
  if (blue > red * 1.18 && blue > green * 1.12) return "blue";
  if (green > red * 1.13 && green > blue * 1.05) return "green";
  return "unclassified";
}

export function screenCompounds({ temperature_c, ph, color_rgb } = {}) {
  if (!Array.isArray(color_rgb) || color_rgb.length !== 3 ||
      ![temperature_c, ph, ...color_rgb].every(Number.isFinite)) {
    throw new RangeError("Enter numeric temperature, pH and all three RGB channels.");
  }
  if (temperature_c < 0 || temperature_c > 80 || ph < 0 || ph > 14 ||
      color_rgb.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) {
    throw new RangeError("Use temperature 0–80 °C, pH 0–14, and whole-number RGB channels from 0–255.");
  }

  const acidity = ph < 6.8 ? "Acidic" : ph > 7.2 ? "Basic" : "Near-neutral";
  const group = acidity === "Acidic" ? "Acidic" : acidity === "Basic" ? "Basic" : "Neutral";
  const color_family = describeColor(color_rgb);
  const pool = compounds.filter((item) => item.group === group);
  const colorCandidate = pool.find((item) => item.colorCue === color_family);
  const candidates = colorCandidate ? [colorCandidate] : pool;
  const warnings = [
    "This is an unvalidated screening heuristic, not chemical identification. Similar pH and color readings can come from different compounds, concentrations, mixtures or indicator reagents.",
    "Temperature is recorded as context; no temperature compensation or compound-specific temperature response has been validated.",
    "The candidate list is not a handling or sample-preparation protocol. Review chemical safety data and an approved laboratory procedure before any physical testing.",
  ];
  if (colorCandidate) warnings.push("The color cue only suggests a candidate within the supplied list; lighting, concentration and sample preparation can change RGB readings.");
  if (pool.some((item) => item.formula === "K₂CrO₄" || item.formula === "K₂Cr₂O₇")) {
    warnings.push("The compatible candidate list includes chromium(VI) compounds. Do not handle or test these chemicals without an approved safety protocol.");
  }

  return {
    data_basis: "unvalidated_heuristic",
    readings: { temperature_c, ph, color_rgb },
    outputs: {
      acidity_class: acidity,
      observed_color_family: color_family,
      candidate_compounds: candidates.map(({ name, formula, description }) => ({ name, formula, description })),
      possible_single_color_match: colorCandidate ? { name: colorCandidate.name, formula: colorCandidate.formula } : null,
      temperature_use: "Recorded only; no validated temperature correction is applied.",
    },
    screening_rule: "pH defines a broad candidate group; a few visible solution colors can provide a weak cue when RGB is measured from the untreated sample under controlled lighting.",
    excluded_compound: compounds.find((item) => item.formula === "CaC₂"),
    warnings,
  };
}
