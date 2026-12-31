import { UserError } from "@mdscribe/core";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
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

/** A plugin's file limit: its own `maxFileMegabytes` setting, else this default. */
const DEFAULT_FILE_MEGABYTES = 20;

/** Room for the multipart headers around the file. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

/** The demo's API: sign-in, the shared template library, plugins' files and filling letters. */
export const createApp = (server: Server) => {
	const { auth, db, mdscribe, origin, templates } = server;

	/** What each plugin in `mdscribe.json` tells its panel: its file limit. */
	const plugins = Object.fromEntries(
		Object.entries(mdscribe.config.plugins).map(([id, settings]) => {
			const limit = (settings as { maxFileMegabytes?: unknown } | undefined)?.maxFileMegabytes;
			return [id, { maxFileMegabytes: typeof limit === "number" ? limit : DEFAULT_FILE_MEGABYTES }];
		}),
	);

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

	/** What every page needs: who is signed in, the template library and the plugins; or `null`. */
	app.get("/session", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		return c.json(
			session && {
				plugins,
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

	/**
	 * Hands one file from a plugin's panel to that plugin, which turns it into what the case keeps,
	 * such as a document's text. Neither the file nor the result is stored.
	 */
	app.post(
		"/files/:plugin",
		signedIn,
		(c, next) => {
			const limit = plugins[c.req.param("plugin")]?.maxFileMegabytes;
			if (limit === undefined) {
				return Promise.resolve(
					c.text(`Das Plugin „${c.req.param("plugin")}“ ist hier nicht eingerichtet.`, 404),
				);
			}
			return bodyLimit({
				maxSize: limit * 1024 * 1024 + FORM_OVERHEAD_BYTES,
				onError: (context) => context.text(`Die Datei ist größer als ${limit} MB.`, 413),
			})(c, next);
		},
		async (c) => {
			const plugin = c.req.param("plugin");
			const limit = plugins[plugin]?.maxFileMegabytes ?? 0;
			const form = await c.req.raw.formData().catch(() => null);
			const file = form?.get("file");
			if (!(file instanceof File)) {
				return c.text("Keine Datei erhalten.", 400);
			}
			if (file.size > limit * 1024 * 1024) {
				return c.text(`Die Datei ist größer als ${limit} MB.`, 413);
			}
			try {
				return c.json(
					await mdscribe.readFile({
						file: {
							data: new Uint8Array(await file.arrayBuffer()),
							mimeType: file.type,
							name: file.name,
						},
						plugin,
						signal: c.req.raw.signal,
					}),
				);
			} catch (error) {
				if (error instanceof UserError) {
					return c.text(error.message, 422);
				}
				// Only the kind of error: its message may hold the file's content.
				console.error("Reading a file failed", { name: (error as Error).name, plugin });
				return c.text("Die Datei konnte nicht gelesen werden.", 500);
			}
		},
	);

	app.post("/fill", signedIn, (c) => fillResponse(server, c.req.raw));

	app.all("*", (c) => c.text("Nicht gefunden.", 404));
	return app;
};
