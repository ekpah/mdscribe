import { fill, resolveModel } from "@mdscribe/core";
import { documentsPromptPart } from "@mdscribe/plugin-documents";
import { z } from "zod";

import { getServer } from "@/lib/server";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_CHARS = 400_000;

const value = z.union([z.string(), z.number(), z.boolean()]);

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
	only: z.array(z.string().max(200)).max(500).optional(),
	templateId: z.string().min(1),
	// What each tag holds, by origin; the letter's own `ai` texts included.
	values: z
		.record(
			z.string().max(200),
			z.object({ ai: value.optional(), manual: value.optional(), source: value.optional() }),
		)
		.default({}),
});

/**
 * Fills a template from the case and streams Core's events as one JSON object per line.
 * Nothing of the case is stored.
 */
export const POST = async (request: Request): Promise<Response> => {
	const session = await getSession(request.headers);
	if (!session) {
		return new Response("Bitte melde dich an.", { status: 401 });
	}
	const input = requestSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) {
		return new Response("Ungültige Anfrage.", { status: 400 });
	}
	const { background, documents, only, templateId, values } = input.data;
	const documentChars = documents
		.flatMap((document) => document.pages)
		.reduce((sum, page) => sum + page.text.length, 0);
	if (background.length + JSON.stringify(values).length + documentChars > MAX_CHARS) {
		return new Response("Die Eingaben sind zu lang.", { status: 413 });
	}
	if (!background.trim() && documentChars === 0) {
		return new Response("Gib erst Hintergrund ein oder lade ein Dokument hoch.", { status: 400 });
	}
	const { config, templates } = await getServer();
	const template = await templates.get(templateId);
	if (!template) {
		return new Response("Die Vorlage gibt es nicht.", { status: 404 });
	}
	const documentsPart = documentsPromptPart(documents);
	let events: ReturnType<typeof fill>;
	try {
		events = fill({
			abortSignal: request.signal,
			case: { background, values },
			model: resolveModel(config, config.model),
			only,
			parts: documentsPart ? [documentsPart] : [],
			template,
		});
	} catch (error) {
		return new Response(error instanceof Error ? error.message : "Ungültige Anfrage.", {
			status: 400,
		});
	}
	const encoder = new TextEncoder();
	return new Response(
		new ReadableStream({
			async pull(controller) {
				const next = await events.next();
				if (next.done) {
					controller.close();
				} else {
					controller.enqueue(encoder.encode(`${JSON.stringify(next.value)}\n`));
				}
			},
			async cancel() {
				await events.return();
			},
		}),
		{ headers: { "content-type": "application/x-ndjson" } },
	);
};
