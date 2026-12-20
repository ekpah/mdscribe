import { serializeCollection } from "@mdscribe/core";
import { ImportTemplates, TemplateLibraryActions } from "@mdscribe/ui";
import Link from "next/link";

import { Shell } from "@/app/_components/shell";
import { getServer } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { importTemplates } from "./actions";

export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
	const session = await requireUser();
	const { templates } = await getServer();
	const list = await templates.list();
	const admin = isAdmin(session);
	const full = await Promise.all(list.map((entry) => templates.get(entry.id)));
	const exportText = serializeCollection(
		{ title: "MDScribe-Vorlagen" },
		full.flatMap((template) => (template ? [template] : [])),
	);

	return (
		<Shell session={session}>
			<div className="mb-5 flex flex-wrap items-center gap-2">
				<h1 className="mr-auto font-semibold text-lg">Vorlagen</h1>
				<TemplateLibraryActions canEdit={admin} count={list.length} exportText={exportText} />
			</div>
			{list.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					Noch keine Vorlagen.{" "}
					{admin
						? "Legen Sie eine an oder importieren Sie eine Sammlung."
						: "Ein Admin legt sie an."}
				</p>
			) : (
				<ul className="divide-y rounded-md border">
					{list.map((template) => (
						<li key={template.id}>
							<Link
								className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/50"
								href={`/templates/${template.id}`}
							>
								<span className="font-medium">{template.title}</span>
								<span className="text-muted-foreground text-xs">
									{template.updatedAt.toLocaleDateString("de-DE")}
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			{admin ? <ImportTemplates onImport={importTemplates} /> : null}
		</Shell>
	);
}
