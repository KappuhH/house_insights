export const PHASES = [
  ["algemeen", "Algemeen"],
  ["sloopfase", "Sloopfase"],
  ["ruwbouw", "Ruwbouw"],
  ["afbouw", "Afbouw"],
];
export const KINDS = [
  ["detail", "Detail"],
  ["overzicht", "Overzicht"],
  ["impressie", "Impressie"],
];
export const label = (list, key) => (list.find(([k]) => k === key) || [key, key])[1];
