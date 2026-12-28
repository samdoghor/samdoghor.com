import { defineConfig, loadEnv } from "vite";
import { reactRouter } from "@react-router/dev/vite";
import { createSpotifyMiddleware } from "./server/spotify.js";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [{
    name: "spotify-local",
    configureServer(server) {
      const { root } = server.config;
      const env = loadEnv(mode, root, "SPOTIFY_");
      server.middlewares.use(createSpotifyMiddleware({
        clientId: env.SPOTIFY_CLIENT_ID,
        clientSecret: env.SPOTIFY_CLIENT_SECRET,
        root,
      }));
    },
  }, reactRouter()],
  optimizeDeps: {
    include: ["three"], // Tell Vite to optimize the "three" package
  },
  ssr: {
    noExternal: ["react-icons", "react-ts-typewriter", "react-helmet-async"],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    // watch: {
    //   usePolling: true,
    // },
  },
}));
