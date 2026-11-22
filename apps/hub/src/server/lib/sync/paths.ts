import { join } from "node:path";
import { dataDir } from "../env.ts";

const safe = (text: string): string => text.replace(/[^\w-]/g, "_");

// Where the sync keeps what is not in the database: next to it, like the waveforms.
export const blobPath = (env: unknown, hash: string): string =>
	join(dataDir(env), "anlz", safe(hash.slice(0, 2)), safe(hash));

export const uploadPath = (env: unknown, id: string): string =>
	join(dataDir(env), "uploads", `${safe(id)}.part`);
