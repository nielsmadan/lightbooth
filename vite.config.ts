import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const target = `http://127.0.0.1:${process.env.LIGHTBOOTH_DEV_PORT ?? 7480}`;
const login = process.env.LIGHTBOOTH_DEV_LOGIN;
const webPort = process.env.PORT ? Number(process.env.PORT) : undefined;

export default defineConfig({
  root: "src/web",
  plugins: [react()],
  build: {
    outDir: "../../lib/web",
    emptyOutDir: true,
    rolldownOptions: { output: { comments: { legal: true } } },
  },
  server: {
    ...(webPort ? { port: webPort } : {}),
    proxy: {
      "/api/": {
        target,
        headers: login ? { "Tailscale-User-Login": login } : {},
      },
    },
  },
});
