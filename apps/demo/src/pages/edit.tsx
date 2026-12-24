import { serializeTemplate } from "@mdscribe/core/exchange";
import { TemplateEditor } from "@mdscribe/ui";

import { PageArea } from "../page-area";
import { deleteTemplate, saveTemplate, useSession } from "../session";
import type { Template } from "../session";

const EMPTY = { content: "", examples: [], information: "", title: "" };

/** Edits a template, or without one writes a new one. */
export const EditPage = ({ template }: { template?: Template }) => {
	const { reload } = useSession();
	return (
		<PageArea>
			<TemplateEditor
				exportText={template ? serializeTemplate(template) : null}
				initial={template ?? EMPTY}
				onDelete={
					template &&
					(async () => {
						await deleteTemplate(template.id);
						await reload();
					})
				}
				onSave={async (values) => {
					const id = await saveTemplate(template?.id ?? null, values);
					await reload();
					return id;
				}}
			/>
		</PageArea>
	);
};
