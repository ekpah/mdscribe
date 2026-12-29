import { pluginSettings } from "@mdscribe/core";
import { documentsPlugin } from "@mdscribe/plugin-documents";
import { DocumentReadError, readDocument } from "@mdscribe/plugin-documents/server";
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { sql } from "kysely";
import { z } from "zod";

import { fillResponse } from "./fill";
import type { Server } from "./setup";

const templateSchema = z.object({
	content: z.string().max(200_000),
	examples: z.array(z.string().max(50_000)).max(20),
	information: z.string().max(50_000),
	title: z.string().trim().min(1, "Die Vorlage braucht einen Titel.").max(200),
});

/** The template a request sends; one the editor or `fill` would not understand is refused. */
const readTemplate = async ({ checkTemplate }: Server["mdscribe"], request: Request) => {
	const input = templateSchema.safeParse(await request.json().catch(() => null));
	if (!input.success) {
		throw new HTTPException(400, { message: input.error.issues[0]?.message });
	}
	const problems = checkTemplate(input.data.content);
	if (problems.length > 0) {
		throw new HTTPException(422, { message: problems.join("\n") });
	}
	return input.data;
};

/** The demo's API: sign-in, the shared template library, reading files and filling letters. */
export const createApp = (server: Server) => {
	const { auth, db, mdscribe, origin, templates } = server;

	const signedIn = createMiddleware<{ Variables: { admin: boolean } }>(async (c, next) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) {
			return c.text("Bitte melde dich an.", 401);
		}
		c.set("admin", session.user.role === "admin");
		return next();
	});
	/** Only admins change the shared template library. */
	const admin = createMiddleware<{ Variables: { admin: boolean } }>((c, next) =>
		c.get("admin") ? next() : Promise.resolve(c.text("Nur Admins dürfen das.", 403)),
	);

	const app = new Hono().basePath("/api");
	app.onError((cause, c) => {
		if (cause instanceof HTTPException) {
			return cause.getResponse();
		}
		console.error("Request failed", c.req.method, c.req.path, cause);
		return c.text("Das hat nicht geklappt.", 500);
	});
	app.use(csrf({ origin }));

	app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

	app.get("/health", async (c) => {
		try {
			await sql`select 1`.execute(db);
			return c.json({ status: "ok" });
		} catch (error) {
			console.error("Healthcheck failed", error);
			return c.json({ status: "error" }, 503);
		}
	});

	/** What every page needs: who is signed in, the template library and the limits; or `null`. */
	app.get("/session", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		return c.json(
			session && {
				maxFileMegabytes: pluginSettings(mdscribe.config, documentsPlugin).maxFileMegabytes,
				templates: await templates.list(),
				user: {
					id: session.user.id,
					isAdmin: session.user.role === "admin",
					username: session.user.username ?? session.user.name,
				},
			},
		);
	});
	app.post("/templates", signedIn, admin, async (c) =>
		c.json(await templates.create(await readTemplate(mdscribe, c.req.raw))),
	);
	app.put("/templates/:id", signedIn, admin, async (c) => {
		const template = await readTemplate(mdscribe, c.req.raw);
		const saved = await templates.update(c.req.param("id"), template);
		return saved ? c.json(saved) : c.text("Die Vorlage gibt es nicht mehr.", 404);
	});
	app.delete("/templates/:id", signedIn, admin, async (c) => {
		await templates.remove(c.req.param("id"));
		return c.body(null, 204);
	});

	/** Reads one uploaded file into text. The file itself is not kept. */
	app.post("/documents", signedIn, async (c) => {
		const form = await c.req.raw.formData().catch(() => null);
		const file = form?.get("file");
		if (!(file instanceof File)) {
			return c.text("Keine Datei erhalten.", 400);
		}
		try {
			return c.json(
				await readDocument(
					{ data: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, name: file.name },
					{ config: mdscribe.config, signal: c.req.raw.signal },
				),
			);
		} catch (error) {
			if (error instanceof DocumentReadError) {
				return c.text(error.message, 422);
			}
			// Only the kind of error: its message may hold document text.
			console.error("Reading a document failed", { name: (error as Error).name });
			return c.text("Das Dokument konnte nicht gelesen werden.", 500);
		}
	});

	app.post("/fill", signedIn, (c) => fillResponse(server, c.req.raw));

	app.all("*", (c) => c.text("Nicht gefunden.", 404));
	return app;
};
