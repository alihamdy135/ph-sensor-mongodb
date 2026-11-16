const buckets = [
  [5.2, 450, "Acidic", "Yellow", "#e4bd42", [205, 171, 50]],
  [7.03, 76, "Neutral", "Green", "#48a77d", [67, 158, 91]],
  [8.35, 1280, "Alkaline", "Blue-green", "#41a69e", [50, 155, 145]],
];

export function demoReadings(now = Date.now()) {
  const tick = Math.floor(now / 10000);
  return Array.from({ length: 36 }, (_, offset) => {
    const time = tick - offset;
    const [basePh, ec, acidity, color, hex, rgb] = buckets[Math.floor(time / 12) % buckets.length];
    const wave = Math.sin(time * 0.72);
    const ph = +(basePh + wave * 0.07).toFixed(2);
    const measuredAt = new Date(time * 10000).toISOString();
    return {
      eventId: `demo-${time}`, deviceId: "demo-pi-2b",
      measuredAt, receivedAt: measuredAt, state: "measured",
      sensors: { ph, ec25: Math.round(ec * (1 + wave * 0.06)), tempC: +(24.3 + wave * 0.54).toFixed(1), rgb },
      outputs: { acidity, conductivity: ec < 250 ? "Low" : ec < 1000 ? "Medium" : "High",
        expectedColor: { label: color, hex },
        identity: { label: null, score: null, reason: "Demo measurements", modelVersion: null } },
      calibrationId: "demo-profile",
    };
  });
}
