import { NextNavigation } from "@mdscribe/ui/next";
import { DesignSystemProvider } from "@repo/design-system/providers";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

export const metadata: Metadata = {
	description: "MDScribe Demo: ärztliche Dokumente aus Vorlagen entwerfen, selbst gehostet.",
	title: "MDScribe Demo",
};

// Inter as in MDScribe; next/font bundles it into the build, so pages load nothing from outside.
const inter = Inter({ display: "swap", subsets: ["latin"], variable: "--font-inter" });

// No analytics or widgets: the demo must work without internet.
export default function RootLayout({ children }: { readonly children: ReactNode }) {
	return (
		<html className={inter.variable} lang="de" suppressHydrationWarning>
			<body className="min-h-dvh bg-background font-sans text-foreground">
				<DesignSystemProvider attribute="class" defaultTheme="light" enableSystem={false}>
					{/* Links between the screens of @mdscribe/ui go through Next's router. */}
					<NextNavigation>{children}</NextNavigation>
				</DesignSystemProvider>
			</body>
		</html>
	);
}
