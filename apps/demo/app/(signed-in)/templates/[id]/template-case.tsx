"use client";

import { LetterPage } from "@mdscribe/ui";
import type { TemplateLink } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";

import { CaseFiles, useCase } from "@/app/_components/case";

/** The letter page with the current case: its sources and this template's letter, filled through `/api/fill`. */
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
	const documents = entries.flatMap((entry) => (entry.document ? [entry.document] : []));
	const values = letters[template.id] ?? {};
	// Photos wait until they are turned upright and their OCR is started, as in MDScribe.
	const blocked = [
		entries.some((entry) => entry.status === "awaiting-alignment") &&
			"Erst die Fotos ausrichten und ihre OCR starten.",
		entries.some((entry) => entry.status === "pending") && "Die Dateien werden noch gelesen …",
		!background.trim() &&
			documents.length === 0 &&
			"Gib erst Hintergrund ein oder lade Dateien hoch.",
	].find((reason) => typeof reason === "string");

	return (
		<LetterPage
			background={background}
			blocked={blocked}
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
			requestFill={(only, signal) =>
				fetch("/api/fill", {
					body: JSON.stringify({ background, documents, only, templateId: template.id, values }),
					headers: { "content-type": "application/json" },
					method: "POST",
					signal,
				})
			}
			template={template}
			values={values}
		/>
	);
};
