import type { Auth } from "./server";

/**
 * Users sign in with a username and a password; the demo has no e-mail.
 * better-auth still needs a unique address per account, so each account gets one
 * from its username under a reserved domain that never receives mail, and the
 * app never shows it. The username also fills better-auth's required name.
 */
export const accountFields = (username: string) => {
	const normalized = username.trim().toLowerCase();
	return {
		data: { username: normalized },
		email: `${normalized}@nutzer.mdscribe.invalid`,
		name: normalized,
	};
};

/** Same rule as better-auth's username plugin, for the form fields. */
export const USERNAME_PATTERN = "[A-Za-z0-9_.]{3,30}";

/**
 * User commands for whoever runs the server, such as a forgotten admin password.
 * They need shell access to the machine, which already holds the database file.
 */

export const createUser = async (
	auth: Auth,
	input: { admin: boolean; password: string; username: string },
) => {
	const { user } = await auth.api.createUser({
		body: {
			...accountFields(input.username),
			password: input.password,
			role: input.admin ? "admin" : "user",
		},
	});
	return user;
};

/** Sets a new password the way the admin plugin does, then signs the user out everywhere. */
export const setPassword = async (auth: Auth, username: string, password: string) => {
	const context = await auth.$context;
	if (password.length < context.password.config.minPasswordLength) {
		throw new Error(
			`Das Passwort braucht mindestens ${context.password.config.minPasswordLength} Zeichen.`,
		);
	}
	const { data } = accountFields(username);
	const found = await context.adapter.findOne<{ id: string }>({
		model: "user",
		where: [{ field: "username", value: data.username }],
	});
	if (!found) {
		throw new Error(`Es gibt keinen Nutzer ${data.username}.`);
	}
	const hash = await context.password.hash(password);
	const { id } = found;
	const account = await context.internalAdapter.findCredentialAccount(id);
	await (account
		? context.internalAdapter.updatePassword(id, hash)
		: context.internalAdapter.createAccount({
				accountId: id,
				password: hash,
				providerId: "credential",
				userId: id,
			}));
	await context.internalAdapter.deleteUserSessions(id);
};
