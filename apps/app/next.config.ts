import { resolve } from "node:path";

import { createJiti } from "jiti";
import type { NextConfig } from "next";

const jiti = createJiti(import.meta.url);

export type { NextConfig };

// Import env here to validate during build. Using jiti@^1 we can import .ts files :)
jiti.import("./env.ts");

const getOrbPortalHostname = (): string | undefined => {
	if (process.env.MDSCRIBE_ORB_PREVIEW !== "1" || !process.env.PUBLIC_URL) {
		return undefined;
	}

	try {
		const url = new URL(process.env.PUBLIC_URL);
		if (
			url.protocol !== "https:" ||
			!url.hostname.endsWith(".onamp.dev") ||
			url.username ||
			url.password ||
			url.pathname !== "/" ||
			url.search ||
			url.hash
		) {
			return undefined;
		}
		return url.hostname;
	} catch {
		return undefined;
	}
};

const orbPortalHostname = getOrbPortalHostname();

export const config: NextConfig = {
	allowedDevOrigins: orbPortalHostname ? [orbPortalHostname] : undefined,
	devIndicators: orbPortalHostname ? false : undefined,
	// Keep production review snapshots separate from on-demand dev output.
	distDir: orbPortalHostname && process.env.NODE_ENV === "production" ? ".next/preview" : ".next",

	// PERF: Optimize barrel-file imports (15-70% faster dev boot, 28% faster builds).
	// Next.js already optimizes a built-in list (lucide-react, recharts, date-fns, …),
	// so only list barrels that aren't covered by that default.
	experimental: {
		optimizePackageImports: ["@repo/design-system", "@base-ui/react", "react-aria-components"],
		// Remote previews pay for every byte; retain normal local dev and build defaults.
		...(orbPortalHostname && process.env.NODE_ENV === "development"
			? { turbopackMinify: true }
			: {}),
	},

	headers() {
		// Orb previews must be embeddable in Amp; everything else refuses framing.
		const frameHeader = orbPortalHostname
			? {
					key: "Content-Security-Policy",
					value: "frame-ancestors 'self' https://ampcode.com https://*.ampcode.com",
				}
			: { key: "X-Frame-Options", value: "deny" };
		return [
			{
				headers: [
					frameHeader,
					// HSTS Preload: https://hstspreload.org/
					{
						key: "Strict-Transport-Security",
						value: "max-age=63072000; includeSubDomains; preload",
					},
					{ key: "X-Download-Options", value: "noopen" },
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "X-XSS-Protection", value: "1" },
				],
				source: "/(.*)",
			},
		];
	},

	images: {
		formats: ["image/avif", "image/webp"],
	},

	logging: {
		browserToTerminal: true,
	},

	// Tell Next.js where the monorepo root is so standalone output preserves
	// the correct directory structure (apps/app/server.js).
	output: "standalone",

	// Prisma is pulled in only as an unused optional peer of better-auth's
	// prisma adapter (we use the Drizzle adapter). Nothing imports it, so it is
	// already traced out of the standalone build — exclude it explicitly so the
	// ~75MB can never sneak into the production image.
	outputFileTracingExcludes: {
		"*": ["**/node_modules/@prisma/**", "**/node_modules/prisma/**"],
	},
	// LiteParse loads a platform-specific N-API addon and PDFium at runtime.
	outputFileTracingIncludes: {
		"/*": [
			"../../node_modules/@llamaindex/liteparse*/**/*",
			"../../node_modules/privatemode-ai/dist/**/*",
		],
	},
	outputFileTracingRoot: resolve(import.meta.dirname, "../../"),
	serverExternalPackages: ["@llamaindex/liteparse", "privatemode-ai"],

	// Skip type-checking during Docker builds — this runs in CI instead.
	// Prevents OOM kills on memory-constrained build servers.
	typescript: {
		ignoreBuildErrors: !!process.env.SKIP_ENV_VALIDATION,
	},
};

const nextConfig: NextConfig = { ...config };

export default nextConfig;
