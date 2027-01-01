import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";

import { Kysely, SqliteDialect } from "kysely";

// Kysely only passes values it compiled from the query.
const values = (parameters: readonly unknown[]) => parameters as SQLInputValue[];

/**
 * Opens a SQLite file as a Kysely database. It uses `node:sqlite`, which both
 * Node and Bun provide, so no native module has to be compiled for the target machine. `:memory:` opens a database for tests.
 */
export const openSqlite = <Tables>(filename: string): Kysely<Tables> => {
	if (filename !== ":memory:") {
		mkdirSync(dirname(filename), { recursive: true });
	}
	const database = new DatabaseSync(filename);
	// The timeout waits for a short write lock instead of failing; it comes first, because
	// switching a new file to WAL takes a lock too. WAL lets the page server read while a
	// request writes.
	database.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
	return new Kysely<Tables>({
		dialect: new SqliteDialect({
			database: {
				close: () => database.close(),
				prepare: (sql) => {
					const statement = database.prepare(sql);
					return {
						all: (parameters) => statement.all(...values(parameters)),
						iterate: (parameters) => statement.iterate(...values(parameters)),
						reader: statement.columns().length > 0,
						run: (parameters) => statement.run(...values(parameters)),
					};
				},
			},
		}),
	});
};
