import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/pantools/",
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/core"] },
  worker: { format: "es" },
  plugins: [
    VitePWA({
      manifest: {
        start_url: "/pantools/",
        scope: "/pantools/",
        name: "Pantools",
        short_name: "Pantools",
        display: "standalone",
        theme_color: "#6254ed",
        background_color: "#f6f7fc",
        icons: [192, 512].map((size) => ({
          src: size + ".png",
          sizes: size + "x" + size,
          type: "image/png",
        })),
      },
      workbox: {
        globIgnores: ["**/ort-wasm-*", "**/speech.worker-*"],
        runtimeCaching: [
          {
            urlPattern: /\/(ort-wasm-|speech\.worker-)/,
            handler: "CacheFirst",
            options: {
              cacheName: "pantools-speech",
              expiration: { maxEntries: 6 },
            },
          },
        ],
        globPatterns: ["**/*.{html,css,js,wasm,png,svg,woff2,txt}"],
        maximumFileSizeToCacheInBytes: 40000000,
      },
    }),
  ],
});
