import { TemplateLibrary } from "@mdscribe/ui";

import { PageArea } from "../page-area";
import { saveTemplate, useSession } from "../session";

/** The shared template library. */
export const TemplatesPage = () => {
	const { reload, templates, user } = useSession();
	return (
		<PageArea>
			<TemplateLibrary
				canEdit={user.isAdmin}
				onImport={async (template) => {
					await saveTemplate(null, template);
					await reload();
				}}
				templates={templates}
			/>
		</PageArea>
	);
};
