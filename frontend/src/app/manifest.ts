import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "TerraBall — Football Analytics",
    short_name: "TerraBall",
    description:
      "Live matches, standings, AI predictions, and fantasy for the top European leagues.",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0d12",
    theme_color: "#16a34a",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
