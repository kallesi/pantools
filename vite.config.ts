import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  preview: { allowedHosts: [".preview.chatgpt.site"] },
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/core"] },
  plugins: [
    VitePWA({
      manifest: {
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
        globPatterns: ["**/*.{html,css,js,wasm,png,svg,woff2}"],
        maximumFileSizeToCacheInBytes: 40000000,
      },
    }),
  ],
});
