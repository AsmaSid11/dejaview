/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, "..", "");
  const target = env.VITE_API_PROXY_TARGET || "http://localhost:8000";
  const proxy = {
    "/api": { target, changeOrigin: true },
    "/tiles": { target, changeOrigin: true },
  };
  return {
    plugins: [react(), tailwindcss()],
    envDir: "..",
    server: {
      port: 5173,
      proxy,
    },
    preview: { proxy },
    build: {
      // MapLibre alone is about 1 MB; it loads apart from the panels, after them.
      chunkSizeWarningLimit: 1100,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      css: false,
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
