function signature(frequencies) {
  if (!Array.isArray(frequencies) || frequencies.length !== 3 ||
      !frequencies.every((value) => Number.isFinite(value) && value >= 0)) return null;
  const total = frequencies.reduce((sum, value) => sum + value, 0);
  return total > 0 ? frequencies.map((value) => value / total) : null;
}

function distinctPhCount(references) {
  return new Set(references
    .filter((reference) => Number.isFinite(reference.ph) && signature(reference.colorHz))
    .map((reference) => Number(reference.ph).toFixed(3))).size;
}

/**
 * Experimental color-to-pH estimate. It uses normalized TCS3200 channel frequencies
 * and labeled pH/color pairs. excludeId supports leave-one-out chart/history estimates.
 */
export function estimateColorPh(frequencies, references = [], excludeId = null) {
  const sample = signature(frequencies);
  if (!sample) return null;

  const usable = references.filter((reference) =>
    reference?.id !== excludeId &&
    Number.isFinite(reference?.ph) &&
    signature(reference?.colorHz));
  if (distinctPhCount(usable) < 3) return null;

  const nearestByPh = new Map();
  for (const reference of usable) {
    const referenceSignature = signature(reference.colorHz);
    const distance = Math.sqrt(referenceSignature.reduce(
      (sum, value, index) => sum + (value - sample[index]) ** 2, 0,
    ));
    const key = Number(reference.ph).toFixed(3);
    const current = nearestByPh.get(key);
    if (!current || distance < current.distance) {
      nearestByPh.set(key, {
        ph: Number(reference.ph),
        label: String(reference.label || "Reference sample"),
        distance,
      });
    }
  }

  const nearest = [...nearestByPh.values()].sort((a, b) => a.distance - b.distance).slice(0, 3);
  if (nearest.length < 3) return null;
  if (nearest[0].distance < 1e-6) {
    return { ph: nearest[0].ph, nearestLabel: nearest[0].label };
  }

  const weighted = nearest.reduce((result, reference) => {
    const weight = 1 / Math.max(reference.distance ** 2, 1e-8);
    return { weightedPh: result.weightedPh + reference.ph * weight, weight: result.weight + weight };
  }, { weightedPh: 0, weight: 0 });
  return {
    ph: Math.max(0, Math.min(14, weighted.weightedPh / weighted.weight)),
    nearestLabel: nearest[0].label,
  };
}
