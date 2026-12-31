/**
 * MDScribe's wordmark, defined once for every place it appears: the header and
 * the docs layout (Logo.astro) and the social cards (src/pages/og/_card.ts).
 * It matches the app's logo in apps/app/public/logo.tsx.
 */
export const logo = {
  name: "MDScribe",
  grey: "md",
  blue: "scribe",
  /** Solarized base01. Logo.astro repeats it as a class, with base1 for dark mode. */
  greyColor: "#586e75",
  /** Solarized blue. */
  blueColor: "#268bd2",
};
