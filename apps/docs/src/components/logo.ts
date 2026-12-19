/**
 * The site's logo, drawn once for every place it appears: the header and the
 * docs layout (Logo.astro) and the social cards (src/pages/og/_card.ts).
 * markdoc-md's mark is a drop of ink. Keep it a single-colour mark; each place
 * fills it with its own text colour.
 */
export const logo = {
  /** The drawing's box; callers size it by height and keep the ratio. */
  width: 24,
  height: 32,
  paths: [
    "M12 1C12 1 2 13.6 2 20.5a10 10 0 0 0 20 0C22 13.6 12 1 12 1Zm-4.6 19.3a1.3 1.3 0 0 1 2.6 0 2.9 2.9 0 0 0 2.9 2.9 1.3 1.3 0 0 1 0 2.6 5.5 5.5 0 0 1-5.5-5.5Z",
  ],
};
