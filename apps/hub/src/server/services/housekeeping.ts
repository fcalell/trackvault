import { defineService } from "@slotform/node/server";
import purge from "../jobs/purge.ts";
import { purgeProviderCache } from "../lib/autotag.ts";
import { purgeOldPreviews } from "../lib/previews.ts";
import { ensureRules } from "../lib/rules.ts";
import { readSettings } from "../lib/settings.ts";
import { ensureGenres } from "../lib/taxonomy.ts";
import { enqueue } from "./jobs.ts";

const EVERY_MS = 6 * 3600 * 1000;

// Seeds what a library starts with (the genre taxonomy, the built-in cleanup rules),
// and on a timer deletes what has sat in the quarantine past its days and drops old
// previews.
export default defineService({
	name: "housekeeping",
	async start({ jobContext }) {
		const { db } = await jobContext();
		ensureGenres(db);
		ensureRules(db);
	},
	// The purge is a job, so it waits for the runner: every service has started.
	async ready({ log, jobContext }) {
		const tidy = async (): Promise<void> => {
			try {
				const { db } = await jobContext();
				purgeOldPreviews(db);
				purgeProviderCache(db);
				const days = readSettings(db).quarantineDays;
				if (days > 0)
					enqueue(db, purge, { olderThanDays: days }, { reuse: () => true });
			} catch (error) {
				log.error(
					`housekeeping: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		};
		await tidy();
		const timer = setInterval(tidy, EVERY_MS);
		return () => clearInterval(timer);
	},
});
