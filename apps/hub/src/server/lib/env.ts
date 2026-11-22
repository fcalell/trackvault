import { dirname } from "node:path";

// The hub's env vars. On node the env is `process.env`, which Slotform hands over
// as `unknown` (`context.env`, `jobContext().env`): each reader narrows its var here.
const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

function envVar(env: unknown, name: string): string {
	const value = isRecord(env) ? env[name] : undefined;
	if (typeof value !== "string" || value === "")
		throw new Error(`${name} is not set`);
	return value;
}

export const dbFile = (env: unknown): string => envVar(env, "DB_FILE");

// The folder beside the database, where the hub keeps what is not in it
// (waveforms, covers, sync blobs, uploads, the ffmpeg wrapper).
export const dataDir = (env: unknown): string => dirname(dbFile(env));

export const authSecret = (env: unknown): string => envVar(env, "AUTH_SECRET");
