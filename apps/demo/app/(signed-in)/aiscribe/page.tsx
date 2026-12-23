import Link from "next/link";
import { redirect } from "next/navigation";

import { PageArea } from "@/app/_components/page-area";
import { getServer } from "@/lib/server";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Opens AI Scribe with the first template; the breadcrumb switches to the others. */
export default async function AiscribePage() {
	await requireUser();
	const { templates } = await getServer();
	const [first] = await templates.list();
	if (first) {
		redirect(`/aiscribe/${first.id}`);
	}
	return (
		<PageArea>
			<p className="text-muted-foreground text-sm">
				Es gibt noch keine Vorlagen. Ein Admin legt sie unter{" "}
				<Link className="underline" href="/templates">
					Vorlagen
				</Link>{" "}
				an oder importiert sie.
			</p>
		</PageArea>
	);
}
