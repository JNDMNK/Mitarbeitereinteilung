import type { NextConfig } from "next";
import pkg from "./package.json" with { type: "json" };

const nextConfig: NextConfig = {
  // Ein einzelner Container: minimaler server.js inkl. benötigter node_modules
  output: "standalone",
  poweredByHeader: false,
  // Versionsnummer (package.json) für Anzeige und Update-Prüfung
  env: { APP_VERSION: pkg.version },
  // PDF-Leser für den ERP-Import direkt aus node_modules laden (nicht bündeln)
  serverExternalPackages: ["pdfjs-dist"],
  reactStrictMode: true,
  // Alles liegt hinter dem Login und ist dynamisch -> kein Cache-Components-Modell
  cacheComponents: false,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
