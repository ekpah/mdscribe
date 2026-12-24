import { serializeTemplate } from "@mdscribe/core/exchange";
import { LetterPage as Letter } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";

import { CaseFiles, useCase } from "../case";
import { useSession } from "../session";
import type { Template } from "../session";

/**
 * The one page for a template: its letter with the current case's sources, filled through
 * `/api/fill`.
 */
export const LetterPage = ({ template }: { template: Template }) => {
	const { isAdmin } = useSession().user;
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
		<main className="flex min-h-0 w-full flex-1 flex-col px-3 py-2">
			<Letter
				background={background}
				blocked={blocked}
				canEdit={isAdmin}
				exportText={serializeTemplate(template)}
				onBackgroundChange={setBackground}
				onValuesChange={(action) => setLetter(template.id, action)}
				panels={[
					{
						description: "Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.",
						filled: entries.length > 0,
						icon: <Paperclip aria-hidden className="size-3.5" />,
						id: "files",
						panel: <CaseFiles />,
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
		</main>
	);
};
