import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { scenarioTakesClicks, useMapStore } from "../../store/mapStore";
import type { ScenarioResult } from "../../types";
import { ScenarioResultView } from "./ScenariosPanel";
import { figureCells, scenarioPrompt, scenarioRequest } from "./scenarioUtils";

const state = () => useMapStore.getState().scenario;
const click = (lon: number, lat: number) => useMapStore.getState().addScenarioPoint([lon, lat]);

beforeEach(() =>
  useMapStore.getState().setScenario({
    case: "road_closure",
    points: [],
    lakeId: null,
    epochId: null,
  }),
);

describe("scenario inputs", () => {
  it("asks for each point of a closure, then stops taking clicks", () => {
    expect(scenarioPrompt(state())).toBe("Click the road to close.");
    click(78.41, 17.41);
    click(78.4, 17.4);
    expect(scenarioRequest(state(), "hyderabad")).toBeNull();
    click(78.5, 17.5);
    expect(scenarioRequest(state(), "hyderabad")).toEqual({
      case: "road_closure",
      city_id: "hyderabad",
      closed_at: { lon: 78.41, lat: 17.41 },
      origin: { lon: 78.4, lat: 17.4 },
      destination: { lon: 78.5, lat: 17.5 },
    });
    expect(scenarioPrompt(state())).toBeNull();
    expect(scenarioTakesClicks(state())).toBe(false);
    click(78.6, 17.6);
    expect(state().points).toHaveLength(3);
  });

  it("moves the circle on every click", () => {
    useMapStore.getState().setScenario({ case: "added_green" });
    click(78.4, 17.4);
    click(78.45, 17.45);
    expect(state().points).toEqual([[78.45, 17.45]]);
    expect(scenarioTakesClicks(state())).toBe(true);
  });

  it("leaves map clicks alone while refilling a lake", () => {
    useMapStore.getState().setScenario({ case: "lake_restoration" });
    expect(scenarioTakesClicks(state())).toBe(false);
    expect(scenarioRequest(state(), "hyderabad")).toBeNull();
    useMapStore.getState().setScenario({ lakeId: "w1", epochId: "c1990" });
    expect(scenarioRequest(state(), "hyderabad")).toMatchObject({ lake_id: "w1" });
  });
});

describe("figures", () => {
  it("signs changes and marks what does not exist", () => {
    expect(
      figureCells({ label: "t", unit: "s", now: 930, scenario: 1110, difference: 180 }),
    ).toEqual({ now: "15.5 min", scenario: "18.5 min", change: "+3.0 min" });
    expect(
      figureCells({ label: "a", unit: "m2", now: 672_000, scenario: 336_000, difference: -336_000 })
        .change,
    ).toBe("\u221233.6 ha");
    expect(figureCells({ label: "s", unit: "share", difference: 0.043 }).change).toBe("+4.3 pts");
    expect(figureCells({ label: "t", unit: "s", now: 80 })).toEqual({
      now: "1.3 min",
      scenario: "—",
      change: "—",
    });
    expect(figureCells({ label: "t", unit: "m", difference: 0 }).change).toBe("none");
  });
});

describe("ScenarioResultView", () => {
  const result: ScenarioResult = {
    id: "x",
    city_id: "hyderabad",
    case: "road_closure",
    title: "Road closed",
    statement: "Closing it adds 3.0 min.",
    assumptions: ["Empty roads."],
    inputs: [{ label: "Start", value: "17.4, 78.4" }],
    limitations: ["No traffic."],
    figures: [{ label: "Free-flow time", unit: "s", now: 930, scenario: 1110, difference: 180 }],
    features: { type: "FeatureCollection", features: [{ properties: { kind: "closed" } }] },
    method: "simulated",
    confidence: { level: "low", factors: null, reason: "Simplified scenario." },
    provenance: [],
  };

  it("leads with assumptions, inputs and limits, and is marked simulated and low", () => {
    render(<ScenarioResultView result={result} />);
    const order = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(order).toEqual(["Assumptions", "Inputs", "Not modelled", "Result"]);
    expect(screen.getByText("Simulated")).toBeInTheDocument();
    expect(screen.getByText("Low confidence")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Free-flow time 15.5 min 18.5 min/ })).toBeVisible();
    expect(screen.getByText("Closed")).toBeInTheDocument();
  });
});
