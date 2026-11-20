export function rgbColor(channels) {
  return Array.isArray(channels) && channels.length === 3 &&
    channels.every((channel) => Number.isFinite(channel) && channel >= 0 && channel <= 255)
    ? `rgb(${channels.join(", ")})`
    : null;
}

export function hexColor(channels) {
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}
