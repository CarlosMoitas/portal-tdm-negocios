import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Compatibilidade: algumas telas ainda chamam o gateway via /api/tdod
      "/api/tdod": {
        target: "http://localhost:3000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/tdod/, "/gw/api/tdod"),
      },
      // Backend/monolith
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      // Gateway montado dentro do monólito
      "/gw": {
        target: "http://127.0.0.1:3000",
        changeOrigin: true,
      },
    },
  },
});
