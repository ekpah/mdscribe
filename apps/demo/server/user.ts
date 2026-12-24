/**
 * User commands for the machine MDScribe runs on, such as:
 *
 *   docker compose exec mdscribe mdscribe-user create emuster --admin
 *   docker compose exec mdscribe mdscribe-user password emuster
 *
 * In a checkout, `bun run user:create` and `bun run user:password` do the same.
 *
 * The password is asked for on the terminal, so it never appears in the shell history.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { createUser, setPassword } from "./accounts";
import { createServer } from "./setup";

const askPassword = async (): Promise<string> => {
	const terminal = createInterface({
		input: process.stdin,
		// The echo goes nowhere, so the password stays off the screen.
		output: new Writable({ write: (_chunk, _encoding, done) => done() }),
		terminal: process.stdin.isTTY,
	});
	// Reading lines from the iterator keeps both answers when they arrive piped at once.
	const lines = terminal[Symbol.asyncIterator]();
	const ask = async (prompt: string) => {
		process.stdout.write(prompt);
		const line = await lines.next();
		process.stdout.write("\n");
		if (line.done) {
			throw new Error("Kein Passwort eingegeben.");
		}
		return line.value as string;
	};
	try {
		const first = await ask("Neues Passwort: ");
		const second = await ask("Passwort wiederholen: ");
		if (first !== second) {
			throw new Error("Die Passwörter stimmen nicht überein.");
		}
		return first;
	} finally {
		terminal.close();
	}
};

const main = async () => {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { admin: { type: "boolean" } },
	});
	const [command, username] = positionals;
	if (!username || (command !== "create" && command !== "password")) {
		throw new Error("Aufruf: create <Benutzername> [--admin] oder password <Benutzername>");
	}
	const { auth } = await createServer();
	if (command === "create") {
		const user = await createUser(auth, {
			admin: Boolean(values.admin),
			password: await askPassword(),
			username,
		});
		console.info(`${values.admin ? "Admin" : "Nutzer"} ${user.name} angelegt.`);
		return;
	}
	await setPassword(auth, username, await askPassword());
	console.info(`Passwort für ${username} gesetzt; alle Sitzungen sind beendet.`);
};

try {
	await main();
	process.exit(0);
} catch (error) {
	console.error((error as Error).message);
	process.exit(1);
}
