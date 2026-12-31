import nimbus, { defineConfig as defineNimbusConfig } from "@cloudflare/nimbus-docs";
import { tableScroll } from "@cloudflare/nimbus-docs/markdown";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

const nimbusConfig = defineNimbusConfig({
  // The landing page and all docs share mdscribe.de; the docs live under /docs
  // (see `base` below), each part under its own path.
  site: "https://mdscribe.de",
  // The site's name: <title>, llms.txt and the header.
  title: "MDScribe",
  description:
    "Write medical letters from templates: the template language markdoc-md, MDScribe Core and MDScribe UI.",
  locale: "en",
  // CHANGE_ME: your repository — shown as the GitHub link in the header.
  github: "https://github.com/ekpah/mdscribe",
  socialImageAlt: "MDScribe documentation",
  // Each part shows only its own pages: the routes in src/pages cut this tree.
  // Header.astro has a tab for each part.
  sidebar: {
    items: [
      { label: "Template language", autogenerate: { collection: "markdoc-md" } },
      { label: "MDScribe", autogenerate: { collection: "mdscribe" } },
    ],
  },
});

export default defineConfig({
  base: "/docs",
  redirects: { "/": "/docs/mdscribe" },
  // nimbus:adapter
  output: "static",
  // Tailwind v4 via its Vite plugin (the integration Astro recommends for
  // Tailwind v4 — replaces the PostCSS plugin, which doesn't build under
  // Astro 7's Vite 8 bundler).
  vite: {
    plugins: [tailwindcss()],
  },
  // Hover-prefetch link targets so full-page navigations feel instant without
  // a client-side router.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: "hover",
  },
  integrations: [
    nimbus(nimbusConfig, {
      // The pages inside UI example frames are not pages to find.
      sitemap: {
        serialize: (page) => (page.url.includes("/ui-preview/") ? undefined : page),
      },
      // Authoring rules are opt-in by design — your repo, your taste. The
      // two below are the load-bearing pair: frontmatter has to validate
      // against the content schema for the page to render properly, and
      // broken internal links are 404s for your readers. Add the others
      // (heading hierarchy, code-block language, style, etc.) when you're
      // ready to enforce them — see `nimbus-docs lint --help`.
      rules: {
        "nimbus/frontmatter-shape": "error",
        "nimbus/internal-link": "error",
      },
      markdown: {
        // Wrap wide tables so they scroll instead of overflowing the page
        // (styled by `.nb-table-scroll` in src/styles/prose.css).
        hastPlugins: [
          tableScroll(),
          // Show `markdoc-md` as the language label, not the borrowed grammar.
          {
            name: "markdoc-md-label",
            element: {
              filter: ["figure", "pre"],
              visit(node) {
                if (node.properties?.["data-nb-lang"] !== "liquid") return;
                return {
                  ...node,
                  properties: {
                    ...node.properties,
                    "data-nb-lang": "markdoc-md",
                    ...(node.properties.dataLanguage ? { dataLanguage: "markdoc-md" } : {}),
                  },
                };
              },
            },
          },
        ],
        // markdoc-md has no Shiki grammar of its own. Its `{% tag %}` syntax is
        // Liquid's, so `markdoc-md` fences highlight with that grammar while the
        // Markdown agents read keeps the `markdoc-md` label.
        mdastPlugins: [
          {
            name: "markdoc-md-fence",
            code(node, ctx) {
              if (node.lang === "markdoc-md") ctx.setField(node, "lang", "liquid");
            },
          },
        ],
        // `## Install {#install}` gives a heading a fixed id. A heading that
        // ends in other `{…}` text, such as `{account_id}` in a .md file, is
        // read as attributes too; remove this to keep it as text.
        features: { headingAttributes: true },
      },
    }),
  ],
});
