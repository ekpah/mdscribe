import { draft, resolveModel } from "@mdscribe/core";
import { documentsPromptPart } from "@mdscribe/plugin-documents";
import { z } from "zod";

import { getServer } from "@/lib/server";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_CHARS = 400_000;

const requestSchema = z.object({
	background: z.string().max(MAX_CHARS).default(""),
	documents: z
		.array(
			z.object({
				name: z.string().max(300),
				pages: z.array(
					z.object({
						pageNumber: z.number().int().positive(),
						source: z.enum(["ocr", "text"]),
						text: z.string(),
					}),
				),
			}),
		)
		.max(50)
		.default([]),
	// What is already written in the document, by section id (one id for a template without sections).
	sections: z.record(z.string().max(100), z.string().max(MAX_CHARS)).default({}),
	targetSectionId: z.string().max(100).optional(),
	templateId: z.string().min(1),
});

/** Streams a draft as plain text. Nothing of the case is stored. */
export const POST = async (request: Request): Promise<Response> => {
	const session = await getSession(request.headers);
	if (!session) {
		return new Response("Bitte melden Sie sich an.", { status: 401 });
	}
	const input = requestSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) {
		return new Response("Ungültige Anfrage.", { status: 400 });
	}
	const { background, documents, sections, targetSectionId, templateId } = input.data;
	const written = Object.values(sections).join("");
	const documentChars = documents
		.flatMap((document) => document.pages)
		.reduce((sum, page) => sum + page.text.length, 0);
	if (background.length + written.length + documentChars > MAX_CHARS) {
		return new Response("Die Eingaben sind zu lang.", { status: 413 });
	}
	if (!background.trim() && !written.trim() && documentChars === 0) {
		return new Response("Bitte geben Sie Text ein oder laden Sie ein Dokument hoch.", {
			status: 400,
		});
	}
	const { config, templates } = await getServer();
	const template = await templates.get(templateId);
	if (!template) {
		return new Response("Die Vorlage gibt es nicht.", { status: 404 });
	}
	const documentsPart = documentsPromptPart(documents);
	const result = draft({
		abortSignal: request.signal,
		model: resolveModel(config, config.model),
		parts: documentsPart ? [documentsPart] : [],
		// The patient context: what the document holds, section by section, and the Hintergrundinformationen.
		patient: { background, sections },
		targetSectionId,
		template,
	});
	return result.toTextStreamResponse();
};
