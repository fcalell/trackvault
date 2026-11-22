import { eq } from "@slotform/db/orm";
import { settings } from "../../schema/index.ts";
import type { Db } from "./db.ts";

export type SettingsRow = typeof settings.$inferSelect;

// The single settings row, created with its defaults on first use.
export function readSettings(db: Db): SettingsRow {
	const row = db.select().from(settings).where(eq(settings.id, 1)).get();
	if (row) return row;
	db.insert(settings)
		.values({ id: 1, updatedAt: new Date() })
		.onConflictDoNothing()
		.run();
	const created = db.select().from(settings).where(eq(settings.id, 1)).get();
	if (!created) throw new Error("settings row could not be created");
	return created;
}
