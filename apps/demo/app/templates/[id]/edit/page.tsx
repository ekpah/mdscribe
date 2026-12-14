import { serializeTemplate } from "@mdscribe/core";
import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { TemplateEditor } from "../../template-editor";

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
				id={template.id}
				initial={{
					content: template.content,
					examples: template.examples,
					information: template.information,
					title: template.title,
				}}
			/>
		</Shell>
	);
}
