import { serializeTemplate } from "@mdscribe/core";
import { TemplateView } from "@mdscribe/ui";
import { notFound } from "next/navigation";

import { PageArea } from "@/app/_components/page-area";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const session = await requireUser();
	const { templates } = await getServer();
	const template = await templates.get(id);
	if (!template) {
		notFound();
	}
	const list = await templates.list();
	return (
		<PageArea full>
			<TemplateView
				canEdit={isAdmin(session)}
				exportText={serializeTemplate(template)}
				template={{
					content: template.content,
					examples: template.examples,
					id: template.id,
					information: template.information,
					title: template.title,
				}}
				templates={list.map(({ id: entryId, title }) => ({ id: entryId, title }))}
			/>
		</PageArea>
	);
}
