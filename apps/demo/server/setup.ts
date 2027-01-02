import { join } from "node:path";

import { createMdscribe } from "@mdscribe/core";
import { createTemplateStore, migrateCore, openSqlite } from "@mdscribe/core/store";
import type { CoreTables } from "@mdscribe/core/store";
import { documentsServerPlugin } from "@mdscribe/plugin-documents/server";
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { admin, username } from "better-auth/plugins";
import { sql } from "kysely";
import type { Kysely } from "kysely";

import { MIN_PASSWORD_LENGTH } from "../shared";
import { templateLanguage } from "../template-language";
import { createUser } from "./accounts";

/**
 * Everything the demo's server needs, set up once per process: settings from the
 * environment, `mdscribe.json`, one SQLite file shared by login and templates,
 * migrations, and the first admin. Nothing here is billing, usage or e-mail.
 */

const readSettings = (env: Record<string, string | undefined> = process.env) => {
	const secret = env.BETTER_AUTH_SECRET ?? "";
	if (secret.length < 32) {
		throw new Error(
			"BETTER_AUTH_SECRET must hold at least 32 random characters, e.g. from `openssl rand -base64 32`.",
		);
	}
	const url = env.MDSCRIBE_URL ?? "";
	if (!URL.canParse(url)) {
		throw new Error(
			"MDSCRIBE_URL must be the address users open, e.g. https://mdscribe.klinik.intern",
		);
	}
	return {
		adminPassword: env.MDSCRIBE_ADMIN_PASSWORD || undefined,
		adminUsername: env.MDSCRIBE_ADMIN_USERNAME || undefined,
		configPath: env.MDSCRIBE_CONFIG || "mdscribe.json",
		dataDir: env.MDSCRIBE_DATA_DIR || "data",
		secret,
		url,
	};
};

type Settings = ReturnType<typeof readSettings>;

const createAuth = (db: Kysely<CoreTables>, settings: Settings) =>
	betterAuth({
		baseURL: settings.url,
		// better-auth adds its own tables to the same file and connection.
		database: { db: db as unknown as Kysely<never>, type: "sqlite" },
		// Users sign in with their username; the internal e-mail address is never used.
		disabledPaths: ["/sign-in/email"],
		emailAndPassword: {
			// Admins create every account; there is no e-mail to verify or reset with.
			disableSignUp: true,
			enabled: true,
			minPasswordLength: MIN_PASSWORD_LENGTH,
			revokeSessionsOnPasswordReset: true,
		},
		hooks: {
			// The admin plugin keeps a user signed in when an admin sets a new password. Whoever
			// holds the old one must be out, as with `mdscribe-user password`.
			after: createAuthMiddleware(async ({ body, context, path }) => {
				if (path === "/admin/set-user-password" && !(context.returned instanceof Error)) {
					await context.internalAdapter.deleteUserSessions(body.userId);
				}
			}),
		},
		plugins: [admin(), username()],
		// better-auth limits sign-ins only with NODE_ENV=production; here always, also for `bun run start`.
		rateLimit: { enabled: true },
		secret: settings.secret,
		telemetry: { enabled: false },
	});

export type Auth = ReturnType<typeof createAuth>;

/** Creates the admin from the environment, but only into an empty database. */
const createFirstAdmin = async (auth: Auth, db: Kysely<CoreTables>, settings: Settings) => {
	if (!settings.adminUsername || !settings.adminPassword) {
		return;
	}
	const { rows } = await sql<{ count: number }>`select count(*) as count from "user"`.execute(db);
	if (Number(rows[0]?.count) > 0) {
		return;
	}
	const user = await createUser(auth, {
		admin: true,
		password: settings.adminPassword,
		username: settings.adminUsername,
	});
	console.info(`Created the first admin ${user.name}.`);
};

/** Opens the install described by `env`, for the app, the user commands and tests. */
export const createServer = async (env: Record<string, string | undefined> = process.env) => {
	const settings = readSettings(env);
	const mdscribe = await createMdscribe({
		config: settings.configPath,
		plugins: [documentsServerPlugin],
		templateLanguage,
	});
	const db = openSqlite<CoreTables>(join(settings.dataDir, "mdscribe.db"));
	const auth = createAuth(db, settings);
	// One block, so a user command started beside the server waits instead of migrating twice.
	await migrateCore(db, async () => {
		const { runMigrations } = await getMigrations(auth.options);
		await runMigrations();
		await createFirstAdmin(auth, db, settings);
	});
	return {
		auth,
		db,
		mdscribe,
		origin: new URL(settings.url).origin,
		templates: createTemplateStore(db),
	};
};

export type Server = Awaited<ReturnType<typeof createServer>>;
