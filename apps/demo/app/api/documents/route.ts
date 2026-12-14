import { DocumentReadError, readDocument } from "@mdscribe/plugin-documents/server";

import { getServer } from "@/lib/server";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Reads one uploaded file into text. The file itself is not kept. */
export const POST = async (request: Request): Promise<Response> => {
	const session = await getSession(request.headers);
	if (!session) {
		return new Response("Bitte melden Sie sich an.", { status: 401 });
	}
	const form = await request.formData().catch(() => null);
	const file = form?.get("file");
	if (!(file instanceof File)) {
		return new Response("Keine Datei erhalten.", { status: 400 });
	}
	const { config } = await getServer();
	try {
		const document = await readDocument(
			{ data: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, name: file.name },
			{ config, signal: request.signal },
		);
		return Response.json(document);
	} catch (error) {
		if (error instanceof DocumentReadError) {
			return new Response(error.message, { status: 422 });
		}
		console.error("Reading a document failed", { name: (error as Error).name });
		return new Response("Das Dokument konnte nicht gelesen werden.", { status: 500 });
	}
};
