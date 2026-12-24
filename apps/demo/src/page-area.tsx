import type { ReactNode } from "react";

/** A page with a list or a form, which stays narrow; the letter takes the full width. */
export const PageArea = ({ children }: { children: ReactNode }) => (
	<main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col overflow-y-auto px-4 py-6">
		{children}
	</main>
);
