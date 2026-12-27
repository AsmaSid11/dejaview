export interface HashCamera {
  lat: number;
  lon: number;
  zoom: number;
}

export interface HashPoint {
  lat: number;
  lon: number;
}

const INSPECT = "inspect=";

function validLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -85 &&
    lat <= 85 &&
    lon >= -180 &&
    lon <= 180
  );
}

/** Parse `#lat,lon,zoom` (an `&inspect=` suffix is ignored). Null when malformed. */
export function parseCameraHash(hash: string): HashCamera | null {
  const parts = hash.replace(/^#/, "").split("&")[0]!.split(",");
  if (parts.length !== 3) return null;
  const [lat, lon, zoom] = parts.map(Number) as [number, number, number];
  if (!validLatLon(lat, lon) || !Number.isFinite(zoom) || zoom < 0 || zoom > 22) return null;
  return { lat, lon, zoom };
}

/** The inspected point from `#…&inspect=lat,lon`, or null. */
export function parseInspectHash(hash: string): HashPoint | null {
  const part = hash
    .replace(/^#/, "")
    .split("&")
    .find((p) => p.startsWith(INSPECT));
  if (!part) return null;
  const coords = part.slice(INSPECT.length).split(",");
  if (coords.length !== 2) return null;
  const [lat, lon] = coords.map(Number) as [number, number];
  return validLatLon(lat, lon) ? { lat, lon } : null;
}

export function formatCameraHash(
  { lat, lon, zoom }: HashCamera,
  inspect: HashPoint | null = null,
): string {
  const camera = `#${lat.toFixed(5)},${lon.toFixed(5)},${zoom.toFixed(2)}`;
  return inspect
    ? `${camera}&${INSPECT}${inspect.lat.toFixed(5)},${inspect.lon.toFixed(5)}`
    : camera;
}
