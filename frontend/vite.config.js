import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // Backend/monolith
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
      },
      // Gateway dedicado do frontend
      "/gw": {
        target: "http://127.0.0.1:3002",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/gw/, ""),
      },
    },
  },
});
