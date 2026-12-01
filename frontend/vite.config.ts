import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

import tailwindcss from "@tailwindcss/vite";
import { tutorMiddleware } from "./server/tutor.mjs";

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const env = loadEnv(mode, root, ["DEEPSEEK_", "TUTOR_MODEL"]);
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "campus-science-tutor",
        configureServer(server) { server.middlewares.use((req, res, next) => tutorMiddleware(req, res, next, env)); },
        configurePreviewServer(server) { server.middlewares.use((req, res, next) => tutorMiddleware(req, res, next, env)); },
      },
    ],
    build: { rollupOptions: { input: ["index.html", "science/index.html"] } },
    server: {
      host: "127.0.0.1",
      port: 5173,
    },
  };
});
