import { serializeTemplate } from "@mdscribe/core";
import { TemplateEditor } from "@mdscribe/ui";
import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { deleteTemplate, saveTemplate } from "../../actions";

export const dynamic = "force-dynamic";

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const session = await requireUser();
	const { templates } = await getServer();
	const template = await templates.get(id);
	if (!template || !isAdmin(session)) {
		notFound();
	}
	return (
		<Shell session={session}>
			<TemplateEditor
				exportText={serializeTemplate(template)}
				initial={{
					content: template.content,
					examples: template.examples,
					information: template.information,
					title: template.title,
				}}
				onDelete={deleteTemplate.bind(null, template.id)}
				onSave={saveTemplate.bind(null, template.id)}
			/>
		</Shell>
	);
}
