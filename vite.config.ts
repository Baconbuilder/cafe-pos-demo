import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    cloudflare(),
    VitePWA({
      // Ask before switching to a new version, so an update never interrupts an order.
      registerType: "prompt",
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Cafe POS",
        short_name: "POS",
        lang: "zh-TW",
        display: "standalone",
        orientation: "any",
        background_color: "#f4f2ef",
        theme_color: "#2f3a3a",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        navigateFallback: "/index.html",
        // Never cache the sync API.
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
