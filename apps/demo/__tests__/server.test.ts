import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { setPassword } from "../server/accounts";
import { createApp } from "../server/app";
import { createServer } from "../server/setup";
import { accountFields } from "../shared";

const dir = mkdtempSync(join(tmpdir(), "mdscribe-demo-"));
afterAll(() => rmSync(dir, { force: true, recursive: true }));

writeFileSync(
	join(dir, "mdscribe.json"),
	JSON.stringify({
		model: "klinik/medgemma",
		plugins: { documents: { maxFileMegabytes: 1 } },
		providers: { klinik: { baseURL: "http://127.0.0.1:1/v1", type: "openai-compatible" } },
	}),
);

const env = {
	BETTER_AUTH_SECRET: "x".repeat(40),
	MDSCRIBE_ADMIN_PASSWORD: "admin-passwort-1",
	MDSCRIBE_ADMIN_USERNAME: "Admin",
	MDSCRIBE_CONFIG: join(dir, "mdscribe.json"),
	MDSCRIBE_DATA_DIR: join(dir, "data"),
	MDSCRIBE_URL: "http://localhost:3100",
};

type Server = Awaited<ReturnType<typeof createServer>>;

const signIn = async (server: Server, username: string, password: string) => {
	const response = await server.auth.api.signInUsername({
		asResponse: true,
		body: { password, username },
	});
	const cookie = response.headers.get("set-cookie")?.split(";")[0];
	return { cookie, ok: response.ok };
};

const answer = async (response: Response) => [response.status, await response.text()];

const headersFor = (cookie: string | undefined) => new Headers({ cookie: cookie ?? "" });

describe("demo server", () => {
	test("refuses to start without a long secret", async () => {
		await expect(createServer({ ...env, BETTER_AUTH_SECRET: "short" })).rejects.toThrow(
			"BETTER_AUTH_SECRET",
		);
	});

	test("creates the admin from the environment only into an empty database", async () => {
		const server = await createServer(env);
		const again = await createServer({ ...env, MDSCRIBE_ADMIN_USERNAME: "other" });
		const admin = await signIn(again, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		expect(admin.ok).toBe(true);
		const other = await signIn(server, "other", env.MDSCRIBE_ADMIN_PASSWORD);
		expect(other.ok).toBe(false);
		const session = await server.auth.api.getSession({ headers: headersFor(admin.cookie) });
		expect(session?.user.role).toBe("admin");
	});

	test("has no public sign-up", async () => {
		const server = await createServer(env);
		const response = await server.auth.api.signUpEmail({
			asResponse: true,
			body: { email: "self@klinik.test", name: "Self", password: "selbst-passwort-1" },
		});
		expect(response.ok).toBe(false);
		const self = await signIn(server, "self", "selbst-passwort-1");
		expect(self.ok).toBe(false);
	});

	test("lets only admins create users, who sign in with their username only", async () => {
		const server = await createServer(env);
		const admin = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		await server.auth.api.createUser({
			body: { ...accountFields("EMuster"), password: "aerztin-passwort-1", role: "user" },
			headers: headersFor(admin.cookie),
		});
		const doctor = await signIn(server, "emuster", "aerztin-passwort-1");
		expect(doctor.ok).toBe(true);
		// The internal address is not a second way in.
		const byEmail = await server.auth.handler(
			new Request(`${env.MDSCRIBE_URL}/api/auth/sign-in/email`, {
				body: JSON.stringify({
					email: accountFields("emuster").email,
					password: "aerztin-passwort-1",
				}),
				headers: { "content-type": "application/json" },
				method: "POST",
			}),
		);
		expect(byEmail.ok).toBe(false);
		await expect(
			server.auth.api.createUser({
				body: { ...accountFields("emuster"), password: "zweite-passwort-1", role: "user" },
				headers: headersFor(admin.cookie),
			}),
		).rejects.toThrow();
		await expect(
			server.auth.api.createUser({
				body: { ...accountFields("x.admin"), password: "x-passwort-12345", role: "admin" },
				headers: headersFor(doctor.cookie),
			}),
		).rejects.toThrow();
	});

	test("ends a user's sessions when an admin sets a new password", async () => {
		const server = await createServer(env);
		const admin = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		const { user } = await server.auth.api.createUser({
			body: { ...accountFields("hweber"), password: "erstes-passwort-1", role: "user" },
			headers: headersFor(admin.cookie),
		});
		const doctor = await signIn(server, "hweber", "erstes-passwort-1");
		const setUserPassword = (cookie: string | undefined, newPassword: string) =>
			server.auth.api.setUserPassword({
				body: { newPassword, userId: user.id },
				headers: headersFor(cookie),
			});

		// A refused change signs nobody out.
		await expect(setUserPassword(doctor.cookie, "zweites-passwort-1")).rejects.toThrow();
		await expect(setUserPassword(admin.cookie, "kurz")).rejects.toThrow();
		const headers = headersFor(doctor.cookie);
		const kept = await server.auth.api.getSession({ headers });
		expect(kept?.user.username).toBe("hweber");

		await setUserPassword(admin.cookie, "zweites-passwort-1");
		expect(await server.auth.api.getSession({ headers })).toBeNull();
		const own = await server.auth.api.getSession({ headers: headersFor(admin.cookie) });
		expect(own?.user.username).toBe("admin");
		const old = await signIn(server, "hweber", "erstes-passwort-1");
		expect(old.ok).toBe(false);
		const fresh = await signIn(server, "hweber", "zweites-passwort-1");
		expect(fresh.ok).toBe(true);
	});

	test("lets every user read the library, but only admins change it, from its own pages", async () => {
		const server = await createServer(env);
		const app = createApp(server);
		const admin = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		await server.auth.api.createUser({
			body: { ...accountFields("leser"), password: "leser-passwort-1", role: "user" },
			headers: headersFor(admin.cookie),
		});
		const reader = await signIn(server, "leser", "leser-passwort-1");
		const call = (path: string, cookie?: string, init: RequestInit = {}) =>
			app.request(`${env.MDSCRIBE_URL}/api${path}`, {
				...init,
				headers: { "content-type": "application/json", cookie: cookie ?? "", ...init.headers },
			});
		const template = {
			content:
				'Sehr geehrte Kollegen,\n\n{% section id="dx" title="Diagnosen" %}\n{% ai %}Diagnosen{% /ai %}\n{% /section %}\n\nMit Gruß',
			examples: [],
			information: "",
			title: "Ärztebrief",
		};
		const body = JSON.stringify(template);

		for (const path of ["/templates", "/files/documents", "/fill"]) {
			const refused = await call(path, undefined, { body, method: "POST" });
			expect([path, refused.status]).toEqual([path, 401]);
		}
		const forbidden = await call("/templates", reader.cookie, { body, method: "POST" });
		expect(forbidden.status).toBe(403);
		// Another site's form carries the cookie, but not this site's origin.
		const foreign = await call("/templates", admin.cookie, {
			body,
			headers: { "content-type": "text/plain", origin: "https://fremd.example" },
			method: "POST",
		});
		expect(foreign.status).toBe(403);
		const untitled = await call("/templates", admin.cookie, {
			body: JSON.stringify({ ...template, title: " " }),
			method: "POST",
		});
		expect([untitled.status, await untitled.text()]).toEqual([
			400,
			"Die Vorlage braucht einen Titel.",
		]);

		// The editor would delete an unknown tag, and an open section would swallow the rest.
		const broken = await call("/templates", admin.cookie, {
			body: JSON.stringify({
				...template,
				content: 'Hallo {% liste %}a{% /liste %}\n\n{% section id="a" %}\nText',
			}),
			method: "POST",
		});
		expect([broken.status, await broken.text()]).toEqual([
			422,
			"Unbekannter Tag „liste“.\nTag „section“ wird nicht geschlossen.",
		]);

		const created = await call("/templates", admin.cookie, { body, method: "POST" });
		const { id } = (await created.json()) as { id: string };
		for (const method of ["PUT", "DELETE"]) {
			const denied = await call(`/templates/${id}`, reader.cookie, { body, method });
			expect(denied.status).toBe(403);
		}
		const signedOut = await call("/session");
		expect(await signedOut.json()).toBeNull();
		const session = await call("/session", reader.cookie);
		expect(await session.json()).toMatchObject({
			plugins: { documents: { maxFileMegabytes: 1 } },
			templates: [{ ...template, id }],
			user: { isAdmin: false, username: "leser" },
		});
		await call(`/templates/${id}`, admin.cookie, { method: "DELETE" });
		const gone = await call(`/templates/${id}`, admin.cookie, { body, method: "PUT" });
		expect(gone.status).toBe(404);
	});

	test("hands a file only to a plugin in mdscribe.json, within its limit", async () => {
		const server = await createServer(env);
		const app = createApp(server);
		const { cookie } = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		const upload = (plugin: string, file: File) => {
			const body = new FormData();
			body.append("file", file);
			return app.request(`${env.MDSCRIBE_URL}/api/files/${plugin}`, {
				body,
				headers: { cookie: cookie ?? "", origin: env.MDSCRIBE_URL },
				method: "POST",
			});
		};
		const note = new File(["Atemnot seit drei Tagen"], "notiz.txt", { type: "text/plain" });

		expect(await answer(await upload("audio", note))).toEqual([
			404,
			"Das Plugin „audio“ ist hier nicht eingerichtet.",
		]);
		const big = new File([new Uint8Array(1024 * 1024 + 1)], "gross.pdf", {
			type: "application/pdf",
		});
		expect(await answer(await upload("documents", big))).toEqual([
			413,
			"Die Datei ist größer als 1 MB.",
		]);
		// The plugin's own refusal reaches the panel as it wrote it.
		expect(await answer(await upload("documents", note))).toEqual([
			422,
			"Nur PDF-Dateien und Fotos können gelesen werden.",
		]);
	});

	test("resets a forgotten admin password from the command line and ends its sessions", async () => {
		const server = await createServer(env);
		const before = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		await expect(setPassword(server.auth, "admin", "kurz")).rejects.toThrow("mindestens");
		await expect(setPassword(server.auth, "niemand", "neues-passwort-42")).rejects.toThrow(
			"keinen Nutzer",
		);
		await setPassword(server.auth, "ADMIN", "neues-passwort-42");
		expect(await server.auth.api.getSession({ headers: headersFor(before.cookie) })).toBeNull();
		const old = await signIn(server, "admin", env.MDSCRIBE_ADMIN_PASSWORD);
		expect(old.ok).toBe(false);
		const fresh = await signIn(server, "admin", "neues-passwort-42");
		expect(fresh.ok).toBe(true);
	});
});
