import { procedure } from "virtual:slotform-procedure";
import { z } from "@slotform/api/schema";
import {
	addedPerMonth,
	bpmHistogram,
	formats,
	freshness,
	genres,
	keyWheel,
	played,
	totals,
} from "../../server/lib/stats.ts";

const count = z.number();
const played_ = z.object({
	id: z.string(),
	title: z.string().nullable(),
	artist: z.string().nullable(),
	playCount: count,
	lastPlayedAt: z.number().nullable(),
});

// The Stats place: one cheap aggregate per panel, cached by library version.
export const stats = {
	totals: procedure({ auth: true, reads: ["tracks"] })
		.output(
			z.object({
				tracks: count,
				durationMs: count,
				size: count,
				artists: count,
				neverPlayed: count,
			}),
		)
		.query(({ context: { db } }) => totals(db)),
	formats: procedure({ auth: true, reads: ["tracks"] })
		.output(z.array(z.object({ format: z.string(), codec: z.string(), count })))
		.query(({ context: { db } }) => formats(db)),
	genres: procedure({ auth: true, reads: ["tracks"] })
		.output(
			z.object({
				top: z.array(z.object({ genre: z.string(), count })),
				untagged: count,
			}),
		)
		.query(({ context: { db } }) => genres(db)),
	bpm: procedure({ auth: true, reads: ["tracks"] })
		.output(z.array(z.object({ bin: count, count })))
		.query(({ context: { db } }) => bpmHistogram(db)),
	keys: procedure({ auth: true, reads: ["tracks"] })
		.output(z.array(z.object({ key: z.string(), count })))
		.query(({ context: { db } }) => keyWheel(db)),
	added: procedure({ auth: true, reads: ["tracks"] })
		.output(z.array(z.object({ month: z.string(), count })))
		.query(({ context: { db } }) => addedPerMonth(db)),
	played: procedure({ auth: true, reads: ["tracks"] })
		.output(z.object({ most: z.array(played_), least: z.array(played_) }))
		.query(({ context: { db } }) => played(db)),
	freshness: procedure({ auth: true, reads: ["tracks"] })
		.output(z.array(z.object({ bucket: z.string(), count })))
		.query(({ context: { db } }) => freshness(db)),
};
