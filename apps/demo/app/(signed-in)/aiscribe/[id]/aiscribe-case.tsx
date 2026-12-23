"use client";

import type { TemplateSection } from "@mdscribe/core/sections";
import type { ReadDocument } from "@mdscribe/plugin-documents";
import { DocumentsPanel } from "@mdscribe/plugin-documents/ui";
import type { DocumentEntry } from "@mdscribe/plugin-documents/ui";
import { AiscribeEditor } from "@mdscribe/ui";
import type { DraftRequest, TemplateLink } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";
import { useState } from "react";

const readOnServer = async (file: File): Promise<ReadDocument> => {
	const body = new FormData();
	body.append("file", file);
	const response = await fetch("/api/documents", { body, method: "POST" });
	if (!response.ok) {
		throw new Error(await response.text());
	}
	return (await response.json()) as ReadDocument;
};

/** AI Scribe with the documents plugin's tab; drafts come from `/api/draft`. */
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
	const [entries, setEntries] = useState<DocumentEntry[]>([]);
	const documents = entries.flatMap((entry) => (entry.document ? [entry.document] : []));
	// Photos wait until they are turned upright and their OCR is started, as in MDScribe.
	const unaligned = entries.some((entry) => entry.status === "awaiting-alignment");

	return (
		<AiscribeEditor
			blocked={unaligned ? "Erst die Fotos ausrichten und ihre OCR starten" : undefined}
			busy={entries.some((entry) => entry.status === "pending")}
			hasSources={documents.length > 0}
			panels={[
				{
					description: "Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.",
					filled: entries.length > 0,
					icon: <Paperclip aria-hidden className="size-4" />,
					id: "files",
					label: "Dateien hinzufügen",
					panel: (
						<DocumentsPanel
							entries={entries}
							maxFileMegabytes={maxFileMegabytes}
							onChange={setEntries}
							read={readOnServer}
						/>
					),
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
