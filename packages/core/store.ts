import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import type { Migration } from "kysely/migration";

/**
 * Core's only storage: the template library. It has no owner or visibility,
 * because Core never knows about users; a host that has users decides who may
 * read or change templates before it calls the store.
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

export interface TemplateInput {
	content: string;
	examples: string[];
	information: string;
	title: string;
}

export interface Template extends TemplateInput {
	id: string;
	updatedAt: Date;
}

export interface TemplateSummary {
	id: string;
	title: string;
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

/** Creates or updates Core's tables. Safe to run on every start. */
export const migrateCore = async <Tables>(db: Kysely<Tables>): Promise<void> => {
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

const toRow = (input: TemplateInput) => ({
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
	create: async (input: TemplateInput): Promise<Template> => {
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

	list: async (): Promise<TemplateSummary[]> => {
		const rows = await db
			.selectFrom("mdscribe_template")
			.select(["id", "title", "updated_at"])
			.execute();
		// SQLite sorts bytes, which puts „Ärztebrief“ after „Zuweisung“.
		return rows
			.map((row) => ({ id: row.id, title: row.title, updatedAt: new Date(row.updated_at) }))
			.toSorted((a, b) => a.title.localeCompare(b.title, "de"));
	},

	/** Whether the template existed. */
	remove: async (id: string): Promise<boolean> => {
		const result = await db.deleteFrom("mdscribe_template").where("id", "=", id).executeTakeFirst();
		return result.numDeletedRows > 0n;
	},

	/** The changed template, or null when it does not exist. */
	update: async (id: string, input: TemplateInput): Promise<Template | null> => {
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
