import { cn } from "@repo/design-system/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

import type { Session } from "@/lib/session";
import { isAdmin } from "@/lib/session";

import { SignOutButton } from "./sign-out-button";

/**
 * The frame of every signed-in page: navigation on top, the page below. Working pages
 * (a template, AI Scribe) take the full width like in MDScribe; lists stay narrow.
 */
export const Shell = ({
	children,
	full = false,
	session,
}: {
	children: ReactNode;
	full?: boolean;
	session: Session;
}) => (
	<div className="flex h-dvh flex-col">
		<header className="shrink-0 border-b">
			<nav className="flex items-center gap-6 px-4 py-3">
				<Link className="font-bold text-2xl tracking-tight" href="/">
					md<span className="text-solarized-blue">scribe</span>
				</Link>
				<Link className="text-muted-foreground hover:text-foreground" href="/templates">
					Vorlagen
				</Link>
				<Link className="text-muted-foreground hover:text-foreground" href="/aiscribe">
					AI Scribe
				</Link>
				{isAdmin(session) ? (
					<Link className="text-muted-foreground hover:text-foreground" href="/users">
						Nutzer
					</Link>
				) : null}
				<span className="ml-auto truncate text-muted-foreground text-sm">
					{session.user.username}
				</span>
				<SignOutButton />
			</nav>
		</header>
		<main
			className={cn(
				"flex min-h-0 w-full flex-1 flex-col",
				full ? "px-3 py-2" : "mx-auto max-w-6xl overflow-y-auto px-4 py-6",
			)}
		>
			{children}
		</main>
	</div>
);
