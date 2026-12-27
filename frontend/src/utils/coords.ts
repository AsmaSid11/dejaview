import type { CoordFormat } from "../types";

function dms(value: number, positive: string, negative: string): string {
  const hemi = value >= 0 ? positive : negative;
  const abs = Math.abs(value);
  let deg = Math.floor(abs);
  let min = Math.floor((abs - deg) * 60);
  let sec = Math.round(((abs - deg) * 60 - min) * 60 * 10) / 10;
  if (sec >= 60) {
    sec = 0;
    min += 1;
  }
  if (min >= 60) {
    min = 0;
    deg += 1;
  }
  return `${deg}°${String(min).padStart(2, "0")}′${sec.toFixed(1).padStart(4, "0")}″${hemi}`;
}

/** Latitude first, matching the URL hash and common Indian survey usage. */
export function formatLatLon(lat: number, lon: number, format: CoordFormat): string {
  if (format === "dms") return `${dms(lat, "N", "S")} ${dms(lon, "E", "W")}`;
  return `${lat.toFixed(5)}°, ${lon.toFixed(5)}°`;
}
