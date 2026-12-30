import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const hosted = process.env.RUNE_LANES_HOSTED === "1";
const backendProxyEnabled =
  hosted && process.env.VITE_DISABLE_BACKEND_PROXY !== "1";
// The backend reads the same variable.
const backendPort = process.env.PORT ?? "4000";
const deploymentBase = process.env.VITE_BASE_PATH ?? "/";

export default defineConfig({
  base: deploymentBase,
  assetsInclude: ["**/*.glb"],
  publicDir: hosted ? "public" : "arena-public",
  build: !hosted
    ? { rolldownOptions: { input: ["index.html", "arcania.html"] } }
    : {},
  plugins: [
    react(),
    hosted && {
      name: "hosted-rune-lanes",
      transformIndexHtml: {
        order: "pre",
        handler: () => readFileSync("hosted.html", "utf8"),
      },
    },
  ],
  server: {
    port: 5173,
    // The board's models lie beside this folder, in assets/kits.
    fs: { allow: [".."] },
    proxy: backendProxyEnabled
      ? {
          "/api": {
            target: `http://127.0.0.1:${backendPort}`,
            ws: true,
          },
        }
      : undefined,
  },
});
