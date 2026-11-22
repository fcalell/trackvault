import type { ServiceContext } from "@slotform/node/server";
import { defineService } from "@slotform/node/server";
import inbox from "../jobs/inbox.ts";
import type { Db } from "../lib/db.ts";
import { inboxState } from "../lib/inbox/state.ts";
import { readSettings } from "../lib/settings.ts";
import { enqueue } from "./jobs.ts";

// The safety net under the folder watcher (the scanner's), which can miss events.
const RECONCILE_MS = 5 * 60 * 1000;
// Events from one copy settle for this long before the pass they cause.
const DEBOUNCE_MS = 1000;

let timer: ReturnType<typeof setTimeout> | null = null;
let reconcile: ReturnType<typeof setInterval> | null = null;
// The running service: its log, and the `jobContext` each unit of work takes. Null
// once stopped, so a timer that fires late does nothing.
let service: ServiceContext | null = null;

// Queues a pass over the inbox now. A pass already waiting is returned; one already
// running looks again when it finishes (the dirty flag).
export function requestInbox(db: Db) {
	inboxState.dirty = true;
	return enqueue(db, inbox, {}, { reuse: () => true });
}

// The same, after a short quiet: a folder watcher fires once per file of a copy.
export function requestInboxSoon(): void {
	if (timer) clearTimeout(timer);
	timer = setTimeout(async () => {
		timer = null;
		if (!service) return;
		const { log, jobContext } = service;
		try {
			const { db } = await jobContext();
			if (readSettings(db).libraryRoot) requestInbox(db);
		} catch (error) {
			log.error(
				`inbox: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}, DEBOUNCE_MS);
}

// Looks at `<library>/Inbox/` at start and every few minutes; the scanner's watcher
// and the sync uploads ask for a pass when something lands.
export default defineService({
	name: "inbox",
	start(context) {
		service = context;
		const { log, jobContext } = context;
		reconcile = setInterval(async () => {
			try {
				const { db } = await jobContext();
				if (readSettings(db).libraryRoot) requestInbox(db);
			} catch (error) {
				log.error(
					`inbox: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}, RECONCILE_MS);
		return () => {
			service = null;
			if (timer) clearTimeout(timer);
			if (reconcile) clearInterval(reconcile);
			timer = null;
			reconcile = null;
		};
	},
	// The first pass is a job: it waits for the runner, which has started by now.
	async ready({ jobContext }) {
		const { db } = await jobContext();
		if (readSettings(db).libraryRoot) requestInbox(db);
	},
});
