/** What the server and the pages agree on. */

export const MIN_PASSWORD_LENGTH = 10;

/** Same rule as better-auth's username plugin, for the form fields. */
export const USERNAME_PATTERN = "[A-Za-z0-9_.]{3,30}";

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
