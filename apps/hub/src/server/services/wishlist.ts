import { defineService } from "@slotform/node/server";
import wishlist from "../jobs/wishlist.ts";
import { slskdConfigured } from "../lib/slskd.ts";
import { dueWants } from "../lib/wishlist.ts";
import { enqueue } from "./jobs.ts";

const EVERY_MS = 60_000;

let timer: ReturnType<typeof setInterval> | null = null;

// Once a minute: when Soulseek is set up and a want is due, queue a wishlist run (core's
// retry schedule decides what is due; a run already queued or running is reused).
export default defineService({
	name: "wishlist",
	start({ log, jobContext }) {
		timer = setInterval(async () => {
			try {
				const { db } = await jobContext();
				if (slskdConfigured(db) && dueWants(db, 1).length > 0)
					enqueue(db, wishlist, {}, { reuse: (existing) => !existing.wantIds });
			} catch (error) {
				log.error(
					`wishlist: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}, EVERY_MS);
		return () => {
			if (timer) clearInterval(timer);
			timer = null;
		};
	},
});
