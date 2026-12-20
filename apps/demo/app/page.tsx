import { Dashboard } from "@mdscribe/ui";
import { buttonVariants } from "@repo/design-system/components/ui/button";
import { ShieldIcon } from "lucide-react";
import Link from "next/link";

import { Shell } from "@/app/_components/shell";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The start page. The demo stores only accounts and templates. */
export default async function DashboardPage() {
	const session = await requireUser();
	const { config, templates } = await getServer();
	const list = await templates.list();
	const admin = isAdmin(session);

	return (
		<Shell full session={session}>
			<div className="-mx-3 -my-2 flex min-h-0 flex-1 flex-col">
				<Dashboard
					actions={
						admin ? (
							<Link className={buttonVariants({ size: "sm", variant: "outline" })} href="/users">
								<ShieldIcon className="h-4 w-4" />
								Nutzer verwalten
							</Link>
						) : null
					}
					canEdit={admin}
					model={config.model}
					name={session.user.username ?? ""}
					templates={list.map(({ id, title }) => ({ id, title }))}
				/>
			</div>
		</Shell>
	);
}
