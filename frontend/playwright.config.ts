import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The real API over a copy of the tracked registries, like a fresh clone: no tiles, no rasters.
const root = resolve(import.meta.dirname, "..");
const work = join(import.meta.dirname, "node_modules", ".tmp", "e2e");
const data = join(work, "data");
// Workers load this file too; only the main process may write, while no server is reading.
if (process.env.TEST_WORKER_INDEX === undefined) {
  mkdirSync(join(data, "runs"), { recursive: true });
  for (const name of readdirSync(join(root, "data")).filter((f) => f.endsWith(".yaml")))
    cpSync(join(root, "data", name), join(data, name));
  cpSync(join(root, "data", "stories"), join(data, "stories"), { recursive: true });
}

const windows = process.platform === "win32";
const python = join(root, "backend", ".venv", windows ? "Scripts/python.exe" : "bin/python");
if (!existsSync(python)) throw new Error("backend/.venv is missing. Run `just setup` first.");

const API = 8031;
const WEB = 5193;
const dist = join(work, "dist");

export default defineConfig({
  testDir: "e2e",
  outputDir: join(work, "results"),
  fullyParallel: true,
  workers: 3,
  // WebGL runs in software here, so a first map can take several seconds.
  expect: { timeout: 20_000 },
  timeout: 60_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${WEB}`,
    trace: "retain-on-failure",
    // Edge ships with Windows, so no browser download is needed there.
    channel: windows ? "msedge" : undefined,
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], channel: windows ? "msedge" : undefined } },
  ],
  webServer: [
    {
      command: `"${python}" -m uvicorn app.main:app --port ${API}`,
      cwd: join(root, "backend"),
      env: { DEJAVIEW_DATA_DIR: data },
      url: `http://127.0.0.1:${API}/api/cities`,
    },
    {
      command: `pnpm exec vite build --outDir "${dist}" --emptyOutDir && pnpm exec vite preview --outDir "${dist}" --port ${WEB} --strictPort`,
      env: { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API}` },
      url: `http://localhost:${WEB}`,
    },
  ],
});
