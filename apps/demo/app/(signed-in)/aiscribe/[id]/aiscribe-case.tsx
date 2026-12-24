"use client";

import type { TemplateSection } from "@mdscribe/core/sections";
import { AiscribeEditor } from "@mdscribe/ui";
import type { DraftRequest, TemplateLink } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";

import { CaseFiles, useCase } from "@/app/_components/case";

/** AI Scribe for the current case, with the documents plugin's tab; drafts come from `/api/draft`. */
export const AiscribeCase = ({
	maxFileMegabytes,
	sections,
	template,
	templates,
}: {
	maxFileMegabytes: number;
	sections: TemplateSection[];
	template: TemplateLink & { content: string };
	templates: TemplateLink[];
}) => {
	const { background, entries, setBackground } = useCase();
	const documents = entries.flatMap((entry) => (entry.document ? [entry.document] : []));
	// Photos wait until they are turned upright and their OCR is started, as in MDScribe.
	const unaligned = entries.some((entry) => entry.status === "awaiting-alignment");

	return (
		<AiscribeEditor
			background={background}
			blocked={unaligned ? "Erst die Fotos ausrichten und ihre OCR starten" : undefined}
			busy={entries.some((entry) => entry.status === "pending")}
			hasSources={documents.length > 0}
			onBackgroundChange={setBackground}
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
			requestDraft={(request: DraftRequest, signal) =>
				fetch("/api/draft", {
					body: JSON.stringify({ ...request, documents, templateId: template.id }),
					headers: { "content-type": "application/json" },
					method: "POST",
					signal,
				})
			}
			sections={sections}
			template={template}
			templates={templates}
		/>
	);
};
