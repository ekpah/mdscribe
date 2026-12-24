import { pluginSettings, serializeTemplate } from "@mdscribe/core";
import { documentsPlugin } from "@mdscribe/plugin-documents";
import { notFound } from "next/navigation";

import { PageArea } from "@/app/_components/page-area";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { TemplateCase } from "./template-case";

export const dynamic = "force-dynamic";

/** The one page for a template: its letter, filled from the current case. */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	const session = await requireUser();
	const { config, templates } = await getServer();
	const template = await templates.get(id);
	if (!template) {
		notFound();
	}
	return (
		<PageArea full>
			<TemplateCase
				canEdit={isAdmin(session)}
				exportText={serializeTemplate(template)}
				maxFileMegabytes={pluginSettings(config, documentsPlugin).maxFileMegabytes}
				template={{ content: template.content, id: template.id, title: template.title }}
			/>
		</PageArea>
	);
}
