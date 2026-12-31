import { docsCollection, partialsCollection } from "@cloudflare/nimbus-docs/content";
// `z` re-exported from `astro:content` is deprecated; import it from
// `astro/zod` (the pattern nimbus-docs' own schema helpers document).
import { z } from "astro/zod";
import { defineCollection } from "astro:content";

const schemaFields = {
  // Nimbus docs are agent-friendly by default. Set `audience: human`
  // to flag a page that's written primarily for human readers.
  audience: z.literal("human").optional(),
};

export const collections = {
  // Each is served by its folder in src/pages. Nimbus only serves a collection called
  // `docs` at the root, so there is none.
  "markdoc-md": defineCollection(docsCollection({ base: "markdoc-md", schemaFields })),
  mdscribe: defineCollection(docsCollection({ base: "mdscribe", schemaFields })),
  partials: defineCollection(partialsCollection()),
};
