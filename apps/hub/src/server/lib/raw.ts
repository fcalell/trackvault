import type { SQLiteTable } from "@slotform/db/orm";
import { getTableColumns, getTableName } from "@slotform/db/orm";
import type { Db } from "./db.ts";

export interface Statement {
	run(parameters?: Record<string, unknown>): {
		lastInsertRowid: number | bigint;
		changes: number;
	};
	all(parameters?: Record<string, unknown>): unknown[];
	get(parameters?: Record<string, unknown>): unknown;
}

// What the hub uses of better-sqlite3's connection.
export interface Client {
	prepare(sql: string): Statement;
	exec(sql: string): void;
	// SQLite's online backup: copies the database page by page while the hub keeps
	// reading and writing it.
	backup(
		destination: string,
		options?: {
			progress?: (info: {
				totalPages: number;
				remainingPages: number;
			}) => number;
		},
	): Promise<unknown>;
}

const prepared = new WeakMap<Db, Map<string, Statement>>();

// A statement prepared once per connection: for the hot paths of the jobs.
export function statement(db: Db, sql: string): Statement {
	let statements = prepared.get(db);
	if (!statements) {
		statements = new Map();
		prepared.set(db, statements);
	}
	let found = statements.get(sql);
	if (!found) {
		found = client(db).prepare(sql);
		statements.set(sql, found);
	}
	return found;
}

// The better-sqlite3 connection behind the drizzle handle, for the statements a
// scan runs thousands of times: prepared once, run with named parameters.
export const client = (db: Db): Client =>
	(db as unknown as { $client: Client }).$client;

// An insert into `table` for the hot path, keyed by the table's own property names.
export function inserter<T extends SQLiteTable>(
	table: T,
): (db: Db, row: T["$inferInsert"]) => number {
	const columns = Object.entries(getTableColumns(table));
	const sql = `INSERT INTO "${getTableName(table)}" (${columns.map(([, c]) => `"${c.name}"`).join(", ")}) VALUES (${columns.map(([, c]) => `@${c.name}`).join(", ")})`;
	return (db, row) => {
		const parameters: Record<string, unknown> = {};
		for (const [key, column] of columns) {
			const value = (row as Record<string, unknown>)[key];
			parameters[column.name] =
				value instanceof Date
					? value.getTime()
					: typeof value === "boolean"
						? value
							? 1
							: 0
						: column.dataType === "json" && value != null
							? JSON.stringify(value)
							: (value ?? null);
		}
		return Number(statement(db, sql).run(parameters).lastInsertRowid);
	};
}
