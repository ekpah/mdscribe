import { pluginSettings, templateSections } from "@mdscribe/core";
import { documentsPlugin } from "@mdscribe/plugin-documents";
import { notFound } from "next/navigation";

import { PageArea } from "@/app/_components/page-area";
import { getServer } from "@/lib/server";
import { requireUser } from "@/lib/session";

import { AiscribeCase } from "./aiscribe-case";

export const dynamic = "force-dynamic";

export default async function AiscribeTemplatePage({
	params,
}: {
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	await requireUser();
	const { config, templates } = await getServer();
	const template = await templates.get(id);
	if (!template) {
		notFound();
	}
	const list = await templates.list();
	return (
		<PageArea full>
			<AiscribeCase
				sections={templateSections(template.content)}
				maxFileMegabytes={pluginSettings(config, documentsPlugin).maxFileMegabytes}
				template={{ content: template.content, id: template.id, title: template.title }}
				templates={list.map(({ id: entryId, title }) => ({ id: entryId, title }))}
			/>
		</PageArea>
	);
}
