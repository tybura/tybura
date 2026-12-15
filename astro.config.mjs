import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  site: "https://www.tybura.com",
  integrations: [
    sitemap({
      // /404, /junk/print and /teletext are noindex, keep them out of the sitemap
      filter: (page) => !page.includes("/404") && !page.includes("/junk/print") && !page.includes("/teletext") && !page.includes("/experimental") && !page.includes("/archive"),
      // match the canonicals (no trailing slash except the root) and add lastmod
      serialize: (item) => ({ ...item, url: new URL(item.url).pathname === "/" ? item.url : item.url.replace(/\/$/, ""), lastmod: new Date().toISOString() }),
    }),
  ],
});
