export interface HashCamera {
  lat: number;
  lon: number;
  zoom: number;
}

/** Parse `#lat,lon,zoom`. Returns null for anything out of range or malformed. */
export function parseCameraHash(hash: string): HashCamera | null {
  const parts = hash.replace(/^#/, "").split(",");
  if (parts.length !== 3) return null;
  const [lat, lon, zoom] = parts.map(Number) as [number, number, number];
  if (![lat, lon, zoom].every(Number.isFinite)) return null;
  if (lat < -85 || lat > 85 || lon < -180 || lon > 180 || zoom < 0 || zoom > 22) return null;
  return { lat, lon, zoom };
}

export function formatCameraHash({ lat, lon, zoom }: HashCamera): string {
  return `#${lat.toFixed(5)},${lon.toFixed(5)},${zoom.toFixed(2)}`;
}
