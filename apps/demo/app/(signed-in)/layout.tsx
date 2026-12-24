import { SidebarProvider } from "@repo/design-system/components/ui/sidebar";
import type { CSSProperties, ReactNode } from "react";

import { AppSidebar, MobileBar } from "@/app/_components/app-sidebar";
import { CaseProvider } from "@/app/_components/case";
import { getServer, MIN_PASSWORD_LENGTH } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * The frame of every signed-in page: the template list on the left, the page beside it.
 * It stays mounted while users move between pages, so the current case stays too; signing
 * out leaves it, so the case never reaches the next user. Layouts do not run again on
 * navigation: every page checks the session itself.
 */
export default async function SignedInLayout({ children }: { readonly children: ReactNode }) {
	const session = await requireUser();
	const { templates } = await getServer();
	const list = await templates.list();
	return (
		<SidebarProvider className="h-dvh" style={{ "--sidebar-width": "15rem" } as CSSProperties}>
			<CaseProvider>
				<AppSidebar
					isAdmin={isAdmin(session)}
					minPasswordLength={MIN_PASSWORD_LENGTH}
					templates={list.map(({ id, title }) => ({ id, title }))}
					username={session.user.username ?? ""}
				/>
				<div className="flex h-full min-w-0 flex-1 flex-col">
					<MobileBar />
					{children}
				</div>
			</CaseProvider>
		</SidebarProvider>
	);
}
