import { basename, join } from "node:path";

import { Hono } from "hono";

import { createApp } from "./app";
import { createServer } from "./setup";

// `bun run build` puts the pages beside the bundled server; in development Vite serves them.
const pages = join(import.meta.dir, "public");

const start = async () => {
	const app = new Hono();
	app.route("/", createApp(await createServer()));
	// Built files carry a hash in their name, so browsers may keep them.
	app.get("/assets/:name", async (c) => {
		const file = Bun.file(join(pages, "assets", basename(c.req.param("name"))));
		return (await file.exists())
			? new Response(file, {
					headers: { "cache-control": "public, max-age=31536000, immutable" },
				})
			: c.notFound();
	});
	// Every other address is a page, which the router in the browser picks.
	app.get(
		"*",
		() =>
			new Response(Bun.file(join(pages, "index.html")), {
				headers: { "cache-control": "no-cache" },
			}),
	);

	const server = Bun.serve({
		fetch: (request, bun) => {
			// A model may think for minutes before its first word; Bun would hang up after 10 seconds.
			bun.timeout(request, 0);
			// better-auth limits sign-ins per address. A proxy names the user's; without one, it is
			// the connection's.
			const address = bun.requestIP(request)?.address;
			if (address && !request.headers.has("x-forwarded-for")) {
				request.headers.set("x-forwarded-for", address);
			}
			return app.fetch(request);
		},
		port: process.env.PORT || 3000,
	});
	console.info(`MDScribe is listening on port ${server.port}.`);
	// As a container's first process, Bun would ignore `docker stop` until it is killed.
	for (const signal of ["SIGINT", "SIGTERM"] as const) {
		process.on(signal, () => process.exit(0));
	}
};

try {
	await start();
} catch (error) {
	// A missing secret or a broken mdscribe.json must not leave a server with failing pages.
	console.error(`MDScribe cannot start.\n${(error as Error).message}`);
	process.exit(1);
}
