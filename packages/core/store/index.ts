import { sql } from "kysely";
import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import type { Migration } from "kysely/migration";

import type { ExchangeTemplate } from "../exchange";

/**
 * `@mdscribe/core/store`: an optional SQLite template library for hosts without their own,
 * such as the self-hosted demo. Core itself never reads templates from a database; the host
 * passes them in. The library has no owner or visibility, because Core never knows about
 * users; a host that has users decides who may read or change templates before it calls it.
 */

interface TemplateTable {
	content: string;
	/** JSON array of strings. */
	examples: string;
	id: string;
	information: string;
	title: string;
	/** ISO 8601 timestamp. */
	updated_at: string;
}

export interface CoreTables {
	mdscribe_template: TemplateTable;
}

export interface Template extends ExchangeTemplate {
	id: string;
	updatedAt: Date;
}

const migrations: Record<string, Migration> = {
	"0001_templates": {
		up: async (db) => {
			await db.schema
				.createTable("mdscribe_template")
				.addColumn("id", "text", (column) => column.primaryKey())
				.addColumn("title", "text", (column) => column.notNull())
				.addColumn("content", "text", (column) => column.notNull())
				.addColumn("information", "text", (column) => column.notNull().defaultTo(""))
				.addColumn("examples", "text", (column) => column.notNull().defaultTo("[]"))
				.addColumn("updated_at", "text", (column) => column.notNull())
				.execute();
		},
	},
};

/**
 * Creates or updates Core's tables, then runs `alongside`, such as the host's own migrations,
 * all in one write transaction: a second process starting at the same time waits for it and
 * finds everything done, and a failed start leaves the database as it was. Safe to run on every
 * start. `db` must hold one connection, as `openSqlite` opens it, so `alongside` runs inside
 * the transaction when it uses the same `db`.
 */
export const migrateCore = async <Tables>(
	db: Kysely<Tables>,
	alongside?: () => Promise<void>,
): Promise<void> => {
	// Kysely neither locks nor wraps migrations on SQLite, so two starts would both create tables.
	await sql`begin immediate`.execute(db);
	try {
		await migrateTables(db);
		await alongside?.();
		await sql`commit`.execute(db);
	} catch (error) {
		await sql`rollback`.execute(db);
		throw error;
	}
};

const migrateTables = async <Tables>(db: Kysely<Tables>): Promise<void> => {
	const migrator = new Migrator({
		// Migrations run before the tables exist, so they see an untyped database.
		db: db as unknown as Kysely<unknown>,
		migrationLockTableName: "mdscribe_core_migration_lock",
		migrationTableName: "mdscribe_core_migration",
		provider: { getMigrations: () => Promise.resolve(migrations) },
	});
	const { error } = await migrator.migrateToLatest();
	if (error) {
		throw error;
	}
};

const toRow = (input: ExchangeTemplate) => ({
	content: input.content,
	examples: JSON.stringify(input.examples),
	information: input.information,
	title: input.title.trim(),
	updated_at: new Date().toISOString(),
});

const toTemplate = (row: TemplateTable): Template => ({
	content: row.content,
	examples: JSON.parse(row.examples) as string[],
	id: row.id,
	information: row.information,
	title: row.title,
	updatedAt: new Date(row.updated_at),
});

export const createTemplateStore = (db: Kysely<CoreTables>) => ({
	create: async (input: ExchangeTemplate): Promise<Template> => {
		const row = { ...toRow(input), id: crypto.randomUUID() };
		await db.insertInto("mdscribe_template").values(row).execute();
		return toTemplate(row);
	},

	get: async (id: string): Promise<Template | null> => {
		const row = await db
			.selectFrom("mdscribe_template")
			.selectAll()
			.where("id", "=", id)
			.executeTakeFirst();
		return row ? toTemplate(row) : null;
	},

	list: async (): Promise<Template[]> => {
		const rows = await db.selectFrom("mdscribe_template").selectAll().execute();
		// SQLite sorts bytes, which puts „Ärztebrief“ after „Zuweisung“.
		return rows.map(toTemplate).toSorted((a, b) => a.title.localeCompare(b.title, "de"));
	},

	/** Whether the template existed. */
	remove: async (id: string): Promise<boolean> => {
		const result = await db.deleteFrom("mdscribe_template").where("id", "=", id).executeTakeFirst();
		return result.numDeletedRows > 0n;
	},

	/** The changed template, or null when it does not exist. */
	update: async (id: string, input: ExchangeTemplate): Promise<Template | null> => {
		const values = toRow(input);
		const result = await db
			.updateTable("mdscribe_template")
			.set(values)
			.where("id", "=", id)
			.executeTakeFirst();
		return result.numUpdatedRows > 0n ? toTemplate({ ...values, id }) : null;
	},
});

export type TemplateStore = ReturnType<typeof createTemplateStore>;

export { openSqlite } from "./sqlite";
