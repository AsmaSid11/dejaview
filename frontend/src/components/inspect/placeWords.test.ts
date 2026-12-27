import { describe, expect, it } from "vitest";
import type { InspectResponse, LandCoverSample } from "../../types";
import { SOURCE } from "./inspectUtils";
import { builtSentence, placeName, placeWords } from "./placeWords";

const YEARS = [1975, 1980, 1985, 1990, 1995, 2000, 2005, 2020, 2030];
const ESTIMATED = new Set([1980, 1985, 1995, 2005]);

/** Built-up percentages, one per year in YEARS. */
const built = (...pct: number[]): LandCoverSample[] =>
  YEARS.map(
    (y, i) =>
      ({
        epoch_label: String(y),
        value: pct[i]! * 100,
        classification: "",
        provenance: { source_id: SOURCE.built, method: y > 2020 ? "simulated" : "derived" },
        confidence: { factors: { temporal_coverage: ESTIMATED.has(y) ? 0 : 1 } },
      }) as unknown as LandCoverSample,
  );
const water = (...wet: boolean[]): LandCoverSample[] =>
  wet.map((w, i) => {
    const [start, end] = [
      ["1990-12-26", "1992-12-31"],
      ["2004-10-13", "2006-12-06"],
      ["2022-10-31", "2024-12-31"],
    ][i]!;
    return {
      epoch_label: "c.",
      classification: w ? "Open water" : "No open water",
      provenance: { source_id: SOURCE.water, date_range: { start, end } },
    } as unknown as LandCoverSample;
  });
const answer = (samples: LandCoverSample[]) =>
  placeWords({ samples, location: {} } as unknown as InspectResponse);
const none = built(0, 0, 0, 0, 0, 0, 0, 0, 0);

describe("builtSentence", () => {
  it("uses only years with a satellite image", () => {
    // HITEC City: the 1995 value is an estimate, so the sentence says 2000.
    expect(builtSentence(built(0, 0, 0, 0, 27, 53, 53, 53, 53))).toBe(
      "Almost no buildings in 1990. Built up by 2000.",
    );
  });

  it("never rests on a projection", () => {
    expect(builtSentence(built(0, 0, 0, 0, 0, 0, 0, 0, 60))).toBe(
      "No buildings found here, from 1975 to 2020.",
    );
  });

  it("covers early, gradual and slight building", () => {
    expect(builtSentence(built(40, 40, 40, 42, 42, 42, 42, 45, 45))).toBe(
      "Already built up in 1975.",
    );
    expect(builtSentence(built(10, 10, 10, 15, 15, 20, 20, 30, 30))).toBe(
      "More built up since 1975: from 10% to 30% covered by buildings.",
    );
    expect(builtSentence(built(0, 0, 0, 0, 0, 2, 2, 17, 17))).toBe(
      "Almost no buildings in 1975. By 2020, about 17% was covered by them.",
    );
    expect(builtSentence(built(3, 3, 3, 3, 3, 4, 4, 5, 5))).toMatch(/^Only a few buildings/);
  });

  it("is null without data", () => expect(builtSentence([])).toBeNull());
});

describe("placeWords", () => {
  it("leads with water that is gone and gives no cause", () => {
    const w = answer([...water(true, true, false), ...built(0, 0, 0, 0, 0, 0, 30, 40, 40)]);
    expect(w.headline).toBe("There was open water here in 1990–92. None was seen in 2022–24.");
    expect(w.lines[0]).toContain("can't tell which");
    expect(w.lines[1]).toBe("Almost no buildings in 2000. Built up by 2020.");
  });

  it("does not draw a timeline of zeros", () => {
    const w = answer([...water(true, true, true), ...none]);
    expect(w.headline).toBe("Open water, in 1990–92 and still in 2022–24.");
    expect(w.showBuilt).toBe(false);
  });

  it("says out loud what it cannot tell", () => {
    expect(answer([]).headline).toBe("We can't tell what was here.");
    expect(answer(none).lines).toContain("We can't tell whether there used to be water here.");
  });
});

describe("placeName", () => {
  const at = (neighbourhood: string | null, name: string | null = null) =>
    placeName({ neighbourhood, name, lat: 0, lon: 0 } as InspectResponse["location"]);

  it("prefers the named place, then the ward without its number", () => {
    expect(at("Ward 91 Khairatabad", "Hussain Sagar")).toEqual({
      title: "Hussain Sagar",
      above: "Khairatabad",
    });
    expect(at("Ward 104 Kondapur")).toEqual({ title: "Kondapur", above: "Ward 104" });
    expect(at(null).title).toBe("This spot");
  });
});
