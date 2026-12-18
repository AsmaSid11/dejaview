import type { Layer } from "./generated/contracts";

export type * from "./generated/contracts";

export type LayerIdentity = "current" | "historical" | "environmental" | "simulated" | "neutral";
export type ModuleId = Layer["modules"][number];
export type CoordFormat = "decimal" | "dms";
