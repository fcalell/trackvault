import { eq, sql } from "@slotform/db/orm";
import type { ChannelHandle } from "@slotform/node/server";
import { defineService } from "@slotform/node/server";
import { settings, tracks } from "../../schema/index.ts";
import { libraryChannel } from "../../shared/channels.ts";
import type { Db, Tx } from "../lib/db.ts";
import { readSettings } from "../lib/settings.ts";
import { wakeDevices } from "../lib/sync/wake.ts";

type LibraryChannel = ChannelHandle<(typeof libraryChannel)["server"]>;

let channel: LibraryChannel | null = null;

// More ids than this in one message is a refetch, not a patch.
const MAX_IDS = 5000;

// Bumps the library version inside the writer's transaction and returns it: every
// row the batch touches carries it, so "changed since version N" is one index range.
export function bumpVersion(db: Db, tx: Tx | Db): number {
	readSettings(db);
	const row = tx
		.update(settings)
		.set({
			libraryVersion: sql`${settings.libraryVersion} + 1`,
			updatedAt: new Date(),
		})
		.where(eq(settings.id, 1))
		.returning({ version: settings.libraryVersion })
		.get();
	if (!row) throw new Error("settings row is missing");
	return row.version;
}

// Tells every connected client which tracks a committed batch changed.
export function notifyChanged(
	ids: readonly string[],
	version: number,
	all = false,
): void {
	if (!channel) return;
	if (ids.length === 0 && !all) return;
	// Devices read the manifest and the Rekordbox export on this.
	wakeDevices("all", `library v${version}`);
	const wide = all || ids.length > MAX_IDS;
	channel.broadcast("changed", {
		ids: wide ? [] : [...ids],
		version,
		all: wide,
	});
}

export default defineService({
	name: "library",
	start({ ws, jobContext }) {
		channel = ws.channel(libraryChannel, {
			async onSubscribe(conn) {
				const { db } = await jobContext();
				conn.send("snapshot", { version: readSettings(db).libraryVersion });
			},
		});
		return () => {
			channel = null;
		};
	},
});

// The low-bitrate threshold changed: re-decide the flag of every track in one
// statement. Returns the new library version.
export function applyLowBitrateThreshold(db: Db, kbps: number): number {
	return db.transaction((tx) => {
		const version = bumpVersion(db, tx);
		tx.update(tracks)
			.set({
				issues: sql`(${tracks.issues} & ~1) | (CASE WHEN ${kbps} > 0 AND ${tracks.bitrate} > 0 AND ${tracks.bitrate} < ${kbps} AND (${tracks.issues} & 128) = 0 THEN 1 ELSE 0 END)`,
				version,
			})
			.where(
				sql`(${tracks.issues} & 1) != (CASE WHEN ${kbps} > 0 AND ${tracks.bitrate} > 0 AND ${tracks.bitrate} < ${kbps} AND (${tracks.issues} & 128) = 0 THEN 1 ELSE 0 END)`,
			)
			.run();
		return version;
	});
}
