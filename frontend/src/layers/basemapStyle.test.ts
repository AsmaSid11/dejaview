import type { LineLayerSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { searchGazetteer } from "../components/layout/gazetteer";
import { buildBasemapStyle } from "./basemapStyle";

describe("buildBasemapStyle", () => {
  it("has no vector sources when the archive is missing", () => {
    const style = buildBasemapStyle({
      origin: "http://localhost:5173",
      archivePath: null,
      boundaryPath: null,
      isVisible: () => true,
    });
    expect(Object.keys(style.sources)).toEqual(["pin"]);
    expect(style.layers.map((l) => l.id)).toEqual(["background", "pin-halo", "pin"]);
  });

  it("reads the archive over pmtiles:// and credits OSM", () => {
    const style = buildBasemapStyle({
      origin: "http://localhost:5173",
      archivePath: "tiles/hyderabad.pmtiles",
      boundaryPath: "tiles/hyderabad-boundary.geojson",
      isVisible: (id) => id !== "road-minor",
    });
    const source = style.sources.basemap as { url: string; attribution: string; promoteId: string };
    expect(source.url).toBe("pmtiles://http://localhost:5173/tiles/hyderabad.pmtiles");
    expect(source.attribution).toContain("OpenStreetMap contributors");
    expect(source.promoteId).toBe("osm_id");
    expect(style.glyphs).toBe("http://localhost:5173/tiles/fonts/{fontstack}/{range}.pbf");

    const minor = style.layers.find((l) => l.id === "road-minor") as LineLayerSpecification;
    expect(minor.layout?.visibility).toBe("none");
    expect(minor.paint?.["line-opacity"]).toBe(0);
    expect(style.layers.at(-1)?.id).toBe("pin");
  });
});

describe("searchGazetteer", () => {
  const items = [
    { name: "Hussain Sagar", kind: "natural=water", lat: 17.42, lon: 78.47, osm_id: "w1" },
    { name: "Sagar Nagar", kind: "place=neighbourhood", lat: 17.3, lon: 78.5, osm_id: "n2" },
    { name: "Banjara Hills", kind: "place=suburb", lat: 17.41, lon: 78.44, osm_id: "n3" },
  ];

  it("ranks prefix matches before substring matches", () => {
    expect(searchGazetteer(items, "sagar").map((i) => i.osm_id)).toEqual(["n2", "w1"]);
  });

  it("needs two characters and returns nothing for no match", () => {
    expect(searchGazetteer(items, "b")).toEqual([]);
    expect(searchGazetteer(items, "charminar")).toEqual([]);
  });
});
