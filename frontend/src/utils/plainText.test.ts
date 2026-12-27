import { describe, expect, it } from "vitest";
import { plainText, splitWard } from "./plainText";

describe("plainText", () => {
  it("spells out units and approximate years without touching figures", () => {
    expect(plainText("would add 63 ha to the 75 ha seen in c. 2023.")).toBe(
      "would add 63 hectares to the 75 hectares seen around 2023.",
    );
    expect(plainText("2,023 ha, c. 2005; 1.5 km² has harbour")).toBe(
      "2,023 hectares, around 2005; 1.5 km² has harbour",
    );
  });

  it("splits ward numbers from names", () => {
    expect(splitWard("Ward 104 Kondapur")).toEqual({ title: "Kondapur", ward: "Ward 104" });
    expect(splitWard("Charminar")).toEqual({ title: "Charminar", ward: null });
  });
});
