import type { ExchangeTemplate } from "@mdscribe/core/exchange";
import { createAuthClient } from "better-auth/client";
import { adminClient, usernameClient } from "better-auth/client/plugins";
import { createContext, use } from "react";

// Same origin as the page, so no base URL is needed.
export const authClient = createAuthClient({ plugins: [adminClient(), usernameClient()] });

export interface Template extends ExchangeTemplate {
	id: string;
	/** ISO 8601. */
	updatedAt: string;
}

/** What the server sends a signed-in user: the plugins, the shared template library and the user. */
export interface SessionData {
	/** The plugins in `mdscribe.json`, by id. */
	plugins: Record<string, { maxFileMegabytes: number }>;
	templates: Template[];
	user: { id: string; isAdmin: boolean; username: string };
}

interface Session extends SessionData {
	/** Asks the server again, such as after a template changed or the user signed out. */
	reload: () => Promise<void>;
}

export const SessionContext = createContext<Session | null>(null);

export const useSession = (): Session => {
	const session = use(SessionContext);
	if (!session) {
		throw new Error("useSession needs a signed-in user");
	}
	return session;
};

const request = async (path: string, init?: RequestInit) => {
	const response = await fetch(`/api${path}`, init);
	if (!response.ok) {
		throw new Error(await response.text());
	}
	return response;
};

/** The session, or `null` when nobody is signed in. */
export const loadSession = async () => {
	const response = await request("/session");
	return (await response.json()) as SessionData | null;
};

/** Creates a template, or changes it when `id` is set. Returns its id. */
export const saveTemplate = async (id: string | null, values: ExchangeTemplate) => {
	const response = await request(id ? `/templates/${encodeURIComponent(id)}` : "/templates", {
		body: JSON.stringify(values),
		headers: { "content-type": "application/json" },
		method: id ? "PUT" : "POST",
	});
	return ((await response.json()) as Template).id;
};

export const deleteTemplate = (id: string) =>
	request(`/templates/${encodeURIComponent(id)}`, { method: "DELETE" });
