import { Libre_Baskerville } from "next/font/google";

/** For large headings. Bundled at build time like Inter, so pages load nothing from outside. */
export const serif = Libre_Baskerville({
	display: "swap",
	style: "italic",
	subsets: ["latin"],
	weight: "400",
});
