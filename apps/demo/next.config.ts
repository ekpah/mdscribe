import { resolve } from "node:path";

import type { NextConfig } from "next";

const config: NextConfig = {
	// The image runs the standalone server; the monorepo root keeps workspace paths intact.
	output: "standalone",
	outputFileTracingRoot: resolve(import.meta.dirname, "../../"),
	// LiteParse loads a platform-specific N-API addon and PDFium at runtime.
	outputFileTracingIncludes: {
		"/*": ["../../node_modules/@llamaindex/liteparse*/**/*"],
	},
	serverExternalPackages: ["@llamaindex/liteparse", "sharp"],
	// Types are checked in CI, not during the image build.
	typescript: { ignoreBuildErrors: !!process.env.SKIP_ENV_VALIDATION },
};

export default config;
