// Times the R4 read paths on the seeded db (each panel's budget is 50 ms):
//   DB_FILE=... node scripts/bench-r4.ts [--augment]
// `--augment` gives the synthetic tracks energy, loudness and plays first (the seed
// leaves them empty); run it on a scratch copy.
import { createClient } from "@slotform/db/sqlite";
import * as schema from "../src/schema/index.ts";
import { dbFile } from "../src/server/lib/env.ts";
import { listPage } from "../src/server/lib/library-query.ts";
import { client } from "../src/server/lib/raw.ts";
import { mixTracks, suggestAfter } from "../src/server/lib/sets.ts";
import * as stats from "../src/server/lib/stats.ts";

const db = createClient(dbFile(process.env), schema);
const connection = client(db);

if (process.argv.includes("--augment")) {
	connection.exec(`UPDATE tracks SET energy = 1 + abs(random()) % 10, loudness = -14 + (abs(random()) % 800) / 100.0,
		play_count = CASE WHEN abs(random()) % 10 < 3 THEN 1 + abs(random()) % 40 ELSE 0 END;
		UPDATE tracks SET last_played_at = CASE WHEN play_count > 0 THEN strftime('%s','now')*1000 - (abs(random()) % 700) * 86400000 ELSE NULL END;`);
}
connection.exec("ANALYZE");

const time = async (
	name: string,
	run: () => unknown,
	runs = 5,
): Promise<void> => {
	await run();
	const t = performance.now();
	for (let i = 0; i < runs; i++) await run();
	console.log(
		`${name.padEnd(34)} ${((performance.now() - t) / runs).toFixed(1)} ms`,
	);
};

// Panels are cached by version in the app; here every call is a cold one.
const cold =
	<T>(run: () => T) =>
	() => {
		connection.exec(
			"UPDATE settings SET library_version = library_version + 1",
		);
		return run();
	};
await time(
	"stats totals (cold)",
	cold(() => stats.totals(db)),
);
await time(
	"stats formats (cold)",
	cold(() => stats.formats(db)),
);
await time(
	"stats genres (cold)",
	cold(() => stats.genres(db)),
);
await time(
	"stats bpm histogram (cold)",
	cold(() => stats.bpmHistogram(db)),
);
await time(
	"stats key wheel (cold)",
	cold(() => stats.keyWheel(db)),
);
await time(
	"stats added per month (cold)",
	cold(() => stats.addedPerMonth(db)),
);
await time(
	"stats played (cold)",
	cold(() => stats.played(db)),
);
await time(
	"stats freshness (cold)",
	cold(() => stats.freshness(db)),
);
await time("stats totals (cached)", () => stats.totals(db));

const first = connection
	.prepare(
		"SELECT id FROM tracks WHERE key IS NOT NULL AND bpm IS NOT NULL LIMIT 1",
	)
	.all() as Array<{ id: string }>;
const [current] = mixTracks(
	db,
	first.map((row) => row.id),
);
if (current) {
	await time("suggestions after one track", () =>
		suggestAfter(db, current, [current.id]),
	);
	console.log(
		`  from ${current.bpm} BPM ${current.key}: ${suggestAfter(db, current, [current.id]).length} suggestions`,
	);
}
const version = 1;
for (const sort of ["energy", "loudness"] as const)
	await time(`library window sorted by ${sort}`, () =>
		listPage(
			db,
			{ sort: { column: sort, direction: "desc" }, offset: 20000, limit: 200 },
			version,
		),
	);
await time("library window energy = 7", () =>
	listPage(db, { energy: 7, limit: 200 }, version),
);
await time("library window never played", () =>
	listPage(db, { neverPlayed: true, limit: 200 }, version),
);
