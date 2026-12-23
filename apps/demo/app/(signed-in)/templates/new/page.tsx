import { TemplateEditor } from "@mdscribe/ui";
import { notFound } from "next/navigation";

import { PageArea } from "@/app/_components/page-area";
import { isAdmin, requireUser } from "@/lib/session";

import { saveTemplate } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewTemplatePage() {
	const session = await requireUser();
	if (!isAdmin(session)) {
		notFound();
	}
	return (
		<PageArea>
			<TemplateEditor
				exportText={null}
				initial={{ content: "", examples: [], information: "", title: "" }}
				onSave={saveTemplate.bind(null, null)}
			/>
		</PageArea>
	);
}
