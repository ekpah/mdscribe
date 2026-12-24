"use client";

import { LetterPage } from "@mdscribe/ui";
import type { TemplateLink } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";

import { CaseFiles, useCase } from "@/app/_components/case";

/** The letter page with the current case: its sources and this template's letter. */
export const TemplateCase = ({
	canEdit,
	exportText,
	maxFileMegabytes,
	template,
}: {
	canEdit: boolean;
	exportText: string;
	maxFileMegabytes: number;
	template: TemplateLink & { content: string };
}) => {
	const { background, entries, letters, setBackground, setLetter } = useCase();
	return (
		<LetterPage
			background={background}
			canEdit={canEdit}
			exportText={exportText}
			onBackgroundChange={setBackground}
			onValuesChange={(action) => setLetter(template.id, action)}
			panels={[
				{
					description: "Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.",
					filled: entries.length > 0,
					icon: <Paperclip aria-hidden className="size-4" />,
					id: "files",
					label: "Dateien hinzufügen",
					panel: <CaseFiles maxFileMegabytes={maxFileMegabytes} />,
					title: "Dateien",
				},
			]}
			template={template}
			values={letters[template.id] ?? {}}
		/>
	);
};
