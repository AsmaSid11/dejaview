import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { useMapStore } from "../../store/mapStore";
import type { Layer } from "../../types";
import { LayerList } from "./LayerList";

function layer(partial: Partial<Layer>): Layer {
  return {
    id: "water",
    city_id: "hyderabad",
    label: "Water",
    description: "Lakes",
    group: "basemap",
    identity: "current",
    modules: ["time-machine"],
    source: { kind: "pmtiles-vector", path: "tiles/hyderabad.pmtiles" },
    style_layers: ["water-fill"],
    legend: [],
    default_visible: true,
    available: true,
    unavailable_reason: null,
    provenance: [],
    ...partial,
  };
}

describe("LayerList", () => {
  beforeEach(() => useMapStore.setState({ visibility: {}, selection: null }));

  it("gives available layers a working switch", async () => {
    render(<LayerList layers={[layer({})]} moduleId="time-machine" />);
    const toggle = screen.getByRole("switch", { name: "Show Water" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await userEvent.click(toggle);
    expect(useMapStore.getState().visibility.water).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("renders unavailable layers as text with the reason and no switch", () => {
    render(
      <LayerList
        layers={[
          layer({
            id: "lake-ftl",
            label: "FTL",
            group: "overlay",
            available: false,
            source: null,
            unavailable_reason: "Blocked. No open licence.",
          }),
          layer({
            id: "ghsl",
            label: "Built-up",
            group: "overlay",
            available: false,
            source: null,
            unavailable_reason: "Not ingested yet.",
          }),
        ]}
        moduleId="time-machine"
      />,
    );
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
    expect(screen.getByTestId("unavailable-lake-ftl")).toHaveTextContent("Blocked");
    expect(screen.getByTestId("unavailable-lake-ftl")).toHaveTextContent("No open licence.");
    expect(screen.getByTestId("unavailable-ghsl")).toHaveTextContent("Not built");
  });

  it("only lists layers that belong to the module", () => {
    render(
      <LayerList
        layers={[layer({}), layer({ id: "heat", label: "Heat", modules: ["invisible-city"] })]}
        moduleId="time-machine"
      />,
    );
    expect(screen.queryByText("Heat")).not.toBeInTheDocument();
  });

  it("clears a feature selection when its layer is hidden", async () => {
    useMapStore.setState({
      selection: {
        kind: "feature",
        lngLat: [78.4, 17.4],
        layerId: "water",
        layerLabel: "Water",
        sourceLayer: "water",
        featureId: 1,
        name: "Hussain Sagar",
        tags: {},
        provenance: [],
      },
    });
    render(<LayerList layers={[layer({})]} moduleId="time-machine" />);
    await userEvent.click(screen.getByRole("switch", { name: "Show Water" }));
    expect(useMapStore.getState().selection).toBeNull();
  });
});
