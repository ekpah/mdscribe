import { TemplateEditor } from "@mdscribe/ui";
import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { isAdmin, requireUser } from "@/lib/session";

import { saveTemplate } from "../actions";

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
				initial={{ content: "", examples: [], information: "", title: "" }}
				onSave={saveTemplate.bind(null, null)}
			/>
		</Shell>
	);
}
