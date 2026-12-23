import { cn } from "@repo/design-system/lib/utils";
import type { ReactNode } from "react";

/**
 * The area beside the sidebar. Working pages (a template, AI Scribe) take the full width
 * like in MDScribe; lists stay narrow.
 */
export const PageArea = ({ children, full = false }: { children: ReactNode; full?: boolean }) => (
	<main
		className={cn(
			"flex min-h-0 w-full flex-1 flex-col",
			full ? "px-3 py-2" : "mx-auto max-w-6xl overflow-y-auto px-4 py-6",
		)}
	>
		{children}
	</main>
);
