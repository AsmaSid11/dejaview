const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const TILE_SIZE = 512;

/** Ground metres per CSS pixel in Web Mercator at this latitude and zoom. */
export function metresPerPixel(lat: number, zoom: number): number {
  return (EARTH_CIRCUMFERENCE_M * Math.cos((lat * Math.PI) / 180)) / (TILE_SIZE * 2 ** zoom);
}

export interface ScaleBar {
  widthPx: number;
  label: string;
}

/** Largest 1-2-5 round distance that fits in `maxPx`. */
export function scaleBar(lat: number, zoom: number, maxPx = 96): ScaleBar {
  const mpp = metresPerPixel(lat, zoom);
  const maxMetres = mpp * maxPx;
  const exponent = 10 ** Math.floor(Math.log10(maxMetres));
  const step = [5, 2, 1].map((s) => s * exponent).find((d) => d <= maxMetres) ?? exponent;
  const label = step >= 1000 ? `${step / 1000} km` : `${step} m`;
  return { widthPx: Math.round(step / mpp), label };
}
