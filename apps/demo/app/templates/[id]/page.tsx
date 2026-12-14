import { serializeTemplate } from "@mdscribe/core";
import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { TemplateView } from "./template-view";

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
		<Shell full session={session}>
			<TemplateView
				admin={isAdmin(session)}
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
		</Shell>
	);
}
