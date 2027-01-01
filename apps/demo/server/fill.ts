import { z } from "zod";

import type { Server } from "./setup";

const MAX_CHARS = 400_000;

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const value = z.union([scalar, z.array(z.record(z.string().max(200), scalar))]);

const requestSchema = z.object({
	// What each plugin read from files, by plugin id; each plugin checks its own entries.
	files: z.record(z.string().max(100), z.array(z.unknown()).max(50)).default({}),
	background: z.string().max(MAX_CHARS).default(""),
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
 * Answers `/api/fill`: fills a template from the case and streams Core's events as one JSON object per line.
 * Nothing of the case is stored.
 */
export const fillResponse = async (
	{ mdscribe: { fill }, templates }: Pick<Server, "mdscribe" | "templates">,
	request: Request,
): Promise<Response> => {
	const input = requestSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) {
		return new Response("Ungültige Anfrage.", { status: 400 });
	}
	const { background, files, only, templateId, values } = input.data;
	if (
		background.length + JSON.stringify(values).length + JSON.stringify(files).length >
		MAX_CHARS
	) {
		return new Response("Die Eingaben sind zu lang.", { status: 413 });
	}
	if (!background.trim() && !Object.values(files).some((entries) => entries.length > 0)) {
		return new Response("Gib erst Hintergrund ein oder lade ein Dokument hoch.", { status: 400 });
	}
	const template = await templates.get(templateId);
	if (!template) {
		return new Response("Die Vorlage gibt es nicht.", { status: 404 });
	}
	let events: ReturnType<typeof fill>;
	try {
		events = fill({ abortSignal: request.signal, background, files, only, template, values });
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
