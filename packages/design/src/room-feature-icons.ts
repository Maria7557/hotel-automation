const featureArtwork = new Map<string, string>([
  ["Premium room", `<path d="m8 1.5 2 4.1 4.5.6-3.25 3.2.75 4.5L8 11.8l-4 2.1.75-4.5L1.5 6.2 6 5.6Z"/>`],
  ["City view", `<path d="M1.5 13.5h13M2.5 13.5V4.5A1.5 1.5 0 0 1 4 3h2.5A1.5 1.5 0 0 1 8 4.5v9m0-5h4a1.5 1.5 0 0 1 1.5 1.5v3.5M4.6 6h1.3m-1.3 2.5h1.3M4.6 11h1.3m4.5 0h1.2"/>`],
  ["Sea view", `<circle cx="11.5" cy="4" r="2" fill="currentColor" stroke="none"/> <path d="M1 8.5q1.75-2 3.5 0t3.5 0t3.5 0t3.5 0M1 12.5q1.75-2 3.5 0t3.5 0t3.5 0t3.5 0"/>`],
  ["Accessible", `<circle cx="7" cy="2.5" r="1.5" fill="currentColor" stroke="none"/> <path d="m6.5 5 1 4h4l2 4h1M7.5 6.5H11M4.7 7.1a4 4 0 1 0 5.2 5"/>`],
  ["Air conditioning", `<path d="M8 1.5v13m-5.6-9.75 11.2 6.5m0-6.5-11.2 6.5M6 2.5l2 2 2-2m-4 11 2-2 2 2M2.5 7l2.7-.7-.7-2.8m9 5.5-2.7.7.7 2.8m-9-3.5 2.7.7-.7 2.8m9-5.5-2.7-.7.7-2.8"/>`],
  ["Private bathroom", `<path d="M3 8V3.5a1.5 1.5 0 0 1 3 0v1M1.5 8h13l-1.1 3.1a2 2 0 0 1-1.9 1.4h-7a2 2 0 0 1-1.9-1.4L1.5 8Zm3 4.5L4 14m7.5-1.5L12 14"/>`],
  ["TV", `<rect x="1.5" y="2.5" width="13" height="8" rx="1"/><path d="M8 10.5V14m-3 0h6"/>`],
  ["Soundproofing", `<path d="M3 10H1.5V6H4l4-3v5m0 3v2l-2-1.5m5-6a3.5 3.5 0 0 1 .8 1.5m1.3 3.4c-.3.6-.7 1.2-1.2 1.6M2 14 14 2"/>`],
  ["Minibar", `<path d="M3.5 2h2v3l1.5 2v6.5H2V7l1.5-2V2ZM2 9h5m2-5h5v3a2.5 2.5 0 0 1-5 0V4Zm2.5 5.5v4m-2 0h4"/>`],
  ["Wi-Fi", `<path d="M1.5 5.5a9.8 9.8 0 0 1 13 0M4 8a6 6 0 0 1 8 0m-5.8 2.4a2.8 2.8 0 0 1 3.6 0"/><circle cx="8" cy="13" r="1" fill="currentColor" stroke="none"/>`],
  ["Room area", `<path d="M3 6V3h3m4 0h3v3m0 4v3h-3m-4 0H3v-3m0 3L13 3"/>`],
  ["Balcony", `<path d="M4 6V2h8v4M8 2v4"/><path d="M1.5 9.5A1.5 1.5 0 0 1 3 8h10a1.5 1.5 0 0 1 1.5 1.5M3 14h10M4 8v6m2.7-6v6m2.6-6v6M12 8v6"/>`],
  ["Courtyard view", `<path d="M1.5 3v10h13V3M5 10l3-4 3 4H5Zm3 0v3"/>`],
  ["Kitchen", `<path d="M2 2v4a2 2 0 0 0 4 0V2M4 2v12m9 0V2c-3 1.5-4 4-4 7h4"/>`],
  ["Coffee machine", `<path d="M2 2h12v3H2zm6 3v2m-3 2h6v2a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zm-3 5h12"/>`],
  ["Sky TV", `<path d="M2 4h12v8H2zm6 8v2M5 2l3 2 3-2"/>`],
  ["Beach service", `<path d="M1.5 8a6.5 6.5 0 0 1 13 0zm6.5 0v5m-5 1h10"/>`],
  ["Safe", `<path d="M2 2h12v12H2zm8 5h2m-5-1v4m-2-2h4"/>`],
  ["Workspace", `<path d="M2 3h12l-1 7H3zm-1 9h14"/>`],
  ["Breakfast", `<path d="M2 10h12M3 10a5 5 0 0 1 10 0M8 5V3m-4 9h8"/>`],
  ["Parking", `<path d="M2 2h12v12H2zm4 9V5h3a1.5 1.5 0 0 1 0 3H6"/>`],
  ["Terrace", `<path d="M2 6h12L8 2 2 6Zm6 0v8m-5-3h10m-9 0v3m8-3v3"/>`],
  ["Garden view", `<path d="M8 14V7m0 3C3 10 2 7 2 4c4 0 6 2 6 6Zm0-2c0-4 2-6 6-6 0 4-2 6-6 6Z"/>`],
  ["Heating", `<path d="M4 13c-4-4 4-6 0-10m4 10c-4-4 4-6 0-10m4 10c-4-4 4-6 0-10"/>`],
  ["Hair dryer", `<path d="M1.5 4h6l5-2v7l-5-2h-2l1 6h-3l-1-6h-1zm13 1h1"/>`],
  ["Desk", `<path d="M1.5 4h13m-12 0v9m11-9v9m-11-5h11m-4-2h2"/>`],
  ["Pool", `<path d="M4 8V3a1.5 1.5 0 0 1 3 0m3 5V3a1.5 1.5 0 0 1 3 0M4 5h6m-9 5q1.75-1.8 3.5 0t3.5 0t3.5 0t3.5 0m-14 4q1.75-1.8 3.5 0t3.5 0t3.5 0t3.5 0"/>`],
  ["Pets allowed", `<path d="M4 11c0-2 3-4 4-4s4 2 4 4c0 2-2 2-4 1-2 1-4 1-4-1Z"/><circle cx="2.5" cy="7" r="1.4" fill="currentColor" stroke="none"/><circle cx="6" cy="4" r="1.4" fill="currentColor" stroke="none"/><circle cx="10" cy="4" r="1.4" fill="currentColor" stroke="none"/><circle cx="13.5" cy="7" r="1.4" fill="currentColor" stroke="none"/>`],
]);

export function roomFeatureIconKey(feature: string): string | undefined {
  const key = featureIconAlias(feature);
  return featureArtwork.has(key) ? key : undefined;
}

export function roomFeatureSvg(feature: string, size = 16): string | undefined {
  const artwork = featureArtwork.get(featureIconAlias(feature));
  if (!artwork) return undefined;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${artwork}</g></svg>`;
}

function featureIconAlias(feature: string): string {
  if (/^\d+(?:[.,]\d+)?\s*(?:(?:ft|m)\s*[²2]|sq\.?\s*(?:ft|m))$/i.test(feature.trim())) return "Room area";
  if (feature === "Breakfast included") return "Breakfast";
  if (feature === "Flat-screen TV") return "TV";
  if (feature === "Free Wi-Fi") return "Wi-Fi";
  return feature;
}
