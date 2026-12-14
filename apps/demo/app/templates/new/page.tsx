import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { isAdmin, requireUser } from "@/lib/session";

import { TemplateEditor } from "../template-editor";

export const dynamic = "force-dynamic";

export default async function NewTemplatePage() {
	const session = await requireUser();
	if (!isAdmin(session)) {
		notFound();
	}
	return (
		<Shell session={session}>
			<TemplateEditor
				exportText={null}
				id={null}
				initial={{ content: "", examples: [], information: "", title: "" }}
			/>
		</Shell>
	);
}
