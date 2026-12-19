import { describe, expect, it } from "vitest";
import { formatLatLon } from "./coords";
import { formatCameraHash, parseCameraHash, parseInspectHash } from "./hash";
import { metresPerPixel, scaleBar } from "./scale";

describe("formatLatLon", () => {
  it("formats decimal degrees latitude first", () => {
    expect(formatLatLon(17.385, 78.4867, "decimal")).toBe("17.38500°, 78.48670°");
  });

  it("formats degrees, minutes and seconds with hemispheres", () => {
    expect(formatLatLon(17.385, 78.4867, "dms")).toBe("17°23′06.0″N 78°29′12.1″E");
    expect(formatLatLon(-0.5, -0.25, "dms")).toBe("0°30′00.0″S 0°15′00.0″W");
  });

  it("carries rounded seconds into minutes", () => {
    expect(formatLatLon(10.99999, 0, "dms")).toMatch(/^11°00′00\.0″N/);
  });
});

describe("camera hash", () => {
  it("round-trips", () => {
    const hash = formatCameraHash({ lat: 17.385, lon: 78.4867, zoom: 11 });
    expect(hash).toBe("#17.38500,78.48670,11.00");
    expect(parseCameraHash(hash)).toEqual({ lat: 17.385, lon: 78.4867, zoom: 11 });
  });

  it.each(["", "#", "#17,78", "#a,b,c", "#95,78,11", "#17,200,11", "#17,78,30"])(
    "rejects %s",
    (hash) => expect(parseCameraHash(hash)).toBeNull(),
  );

  it("carries an inspect flag without breaking the camera", () => {
    const hash = formatCameraHash(
      { lat: 17.385, lon: 78.4867, zoom: 11 },
      { lat: 17.4, lon: 78.4 },
    );
    expect(hash).toBe("#17.38500,78.48670,11.00&inspect=17.40000,78.40000");
    expect(parseCameraHash(hash)).toEqual({ lat: 17.385, lon: 78.4867, zoom: 11 });
    expect(parseInspectHash(hash)).toEqual({ lat: 17.4, lon: 78.4 });
  });

  it.each(["#17,78,11", "#17,78,11&inspect=", "#17,78,11&inspect=17", "#17,78,11&inspect=99,78"])(
    "has no inspect point in %s",
    (hash) => expect(parseInspectHash(hash)).toBeNull(),
  );
});

describe("scale bar", () => {
  it("matches Web Mercator ground resolution at the equator", () => {
    expect(metresPerPixel(0, 0)).toBeCloseTo(78271.517, 2);
  });

  it("picks a 1-2-5 distance that fits", () => {
    const bar = scaleBar(17.385, 11);
    expect(bar.label).toMatch(/^(1|2|5)(0*) (m|km)$/);
    expect(bar.widthPx).toBeLessThanOrEqual(96);
    expect(bar.widthPx).toBeGreaterThan(30);
  });

  it("switches to metres when zoomed in", () => {
    expect(scaleBar(17.385, 17).label).toMatch(/ m$/);
  });
});
