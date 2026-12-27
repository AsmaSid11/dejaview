// Generate TypeScript contracts from the JSON Schema exported by scripts/export_schemas.py.
//   node scripts/gen-types.mjs          write src/types/generated/contracts.ts
//   node scripts/gen-types.mjs --check  exit 1 if the committed file is stale
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";
import prettier from "prettier";

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, "../src/types/generated");
const schemaPath = resolve(dir, "contracts.schema.json");
const outPath = resolve(dir, "contracts.ts");

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
const banner =
  "/* Generated from backend/app/schemas via `just schemas`. Do not edit by hand. */";
const raw = await compile(schema, "DejaViewContracts", {
  bannerComment: banner,
  additionalProperties: false,
  unreachableDefinitions: true,
  declareExternallyReferenced: true,
  strictIndexSignatures: true,
  format: false,
});
const config = (await prettier.resolveConfig(outPath)) ?? {};
const output = await prettier.format(raw, { ...config, parser: "typescript" });

if (process.argv.includes("--check")) {
  const current = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
  if (current !== output) {
    console.error("src/types/generated/contracts.ts is stale. Run `just schemas`.");
    process.exit(1);
  }
  console.log("TypeScript contracts are up to date.");
} else {
  writeFileSync(outPath, output);
  console.log("Wrote src/types/generated/contracts.ts");
}
