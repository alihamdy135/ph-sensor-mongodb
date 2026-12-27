export function rgbColor(channels) {
  return Array.isArray(channels) && channels.length === 3 &&
    channels.every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 255)
    ? `rgb(${channels.join(", ")})`
    : null;
}

function describeRgb([red, green, blue]) {
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  if (maximum < 30 || maximum - minimum < 18) return "Neutral";
  if (blue > red && blue > green && blue >= maximum * 0.72) return "Blue";
  if (red > green && red > blue && red >= maximum * 0.72) return "Red";
  if (green > red && green > blue && green >= maximum * 0.72) return "Green";
  if (red >= maximum * 0.72 && green >= maximum * 0.72 && blue < maximum * 0.58) return "Yellow";
  if (red >= maximum * 0.58 && blue >= maximum * 0.58 && green < maximum * 0.6) return "Purple";
  if (green >= maximum * 0.62 && blue >= maximum * 0.62 && red < maximum * 0.58) return "Cyan";
  return "Mixed color";
}

export function compositeColorFromHz(frequencies) {
  if (!Array.isArray(frequencies) || frequencies.length !== 3 ||
      !frequencies.every((value) => Number.isFinite(value) && value >= 0 && value <= 12000)) return null;
  const maximum = Math.max(...frequencies);
  if (maximum <= 0) return null;
  if (maximum < 60) return { rgb: [39, 49, 63], label: "Low signal" };
  const rgb = frequencies.map((value) => Math.round(value / maximum * 255));
  return { rgb, label: describeRgb(rgb) };
}

export function detectedColor(row) {
  const measured = row?.sensors?.rgb;
  if (Array.isArray(measured) && measured.length === 3 &&
      measured.every((value) => Number.isFinite(value) && value >= 0 && value <= 255)) {
    return { rgb: measured, label: describeRgb(measured) };
  }
  return compositeColorFromHz(row?.sensors?.raw?.colorHz);
}

export function hexColor(channels) {
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}
