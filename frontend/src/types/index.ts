import type {
  AddedGreenRequest,
  CorridorRequest,
  LakeRestorationRequest,
  Layer,
  RoadClosureRequest,
} from "./generated/contracts";

export type * from "./generated/contracts";

export type LayerIdentity = "current" | "historical" | "environmental" | "simulated" | "neutral";
export type ModuleId = Layer["modules"][number];
export type ScenarioRequest =
  RoadClosureRequest | CorridorRequest | LakeRestorationRequest | AddedGreenRequest;
export type ScenarioCase = ScenarioRequest["case"];
export type CoordFormat = "decimal" | "dms";
