import { randomUUID } from "node:crypto";
import type { JobContext } from "virtual:slotform-procedure";
import { and, desc, eq, gt, inArray, lt } from "@slotform/db/orm";
import type { ChannelHandle, ServiceContext } from "@slotform/node/server";
import { defineService, loadModules } from "@slotform/node/server";
import { batches, jobs } from "../../schema/index.ts";
import { type JobView, jobsChannel } from "../../shared/channels.ts";
import type { Db } from "../lib/db.ts";
import type { AnyJob, JobDefinition } from "../lib/job.ts";

type JobRow = typeof jobs.$inferSelect;
type JobsChannel = ChannelHandle<(typeof jobsChannel)["server"]>;

// The jobs a new subscriber is told about, and how long a finished one is kept.
const SNAPSHOT_SIZE = 100;
const KEEP_FINISHED_MS = 7 * 24 * 3600 * 1000;
// What reaches the channel and the database while a job reports progress.
const BROADCAST_EVERY_MS = 250;
const PERSIST_EVERY_MS = 1000;

interface Live {
	// The database of the `jobContext()` the run was started with.
	db: Db;
	definition: AnyJob;
	abort: AbortController;
	done: number;
	total: number;
	message: string | null;
	dirty: boolean;
	persistedAt: number;
}

const registry = new Map<string, AnyJob>();
const live = new Map<string, Live>();
const perKind = new Map<string, number>();
let channel: JobsChannel | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
// The running service: its log, and the `jobContext` each pump takes. Null once
// stopped, so a wake-up after stop does nothing.
let service: ServiceContext | null = null;
let pumping = false;
let stopping = false;

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

// A finished job names the batch it wrote under its own id, if that changed anything.
function wroteBatch(db: Db, row: JobRow): boolean {
	return (
		row.state !== "queued" &&
		row.state !== "running" &&
		db
			.select({ id: batches.id })
			.from(batches)
			.where(and(eq(batches.id, row.id), gt(batches.count, 0)))
			.get() !== undefined
	);
}

function viewOf(db: Db, row: JobRow): JobView {
	const running = live.get(row.id);
	return {
		id: row.id,
		kind: row.kind,
		state: row.state,
		done: running?.done ?? row.done,
		total: running?.total ?? row.total,
		message: running ? running.message : row.message,
		error: row.error,
		createdAt: row.createdAt.toISOString(),
		startedAt: iso(row.startedAt),
		finishedAt: iso(row.finishedAt),
		batch: wroteBatch(db, row),
	};
}

export function toView(db: Db, row: JobRow): JobView {
	return viewOf(db, row);
}

function readRow(db: Db, id: string): JobRow | undefined {
	return db.select().from(jobs).where(eq(jobs.id, id)).get();
}

function announce(db: Db, id: string): void {
	const row = readRow(db, id);
	if (row) channel?.broadcast("upsert", viewOf(db, row));
}

// Queues a job and wakes the runner. With `reuse`, a queued or running job of
// the kind whose payload it accepts is returned instead of a second one.
export function enqueue<P, R>(
	db: Db,
	definition: JobDefinition<P, R>,
	payload: P,
	options: { reuse?: (existing: P) => boolean } = {},
): JobView {
	if (options.reuse) {
		const active = db
			.select()
			.from(jobs)
			.where(
				and(
					eq(jobs.kind, definition.kind),
					inArray(jobs.state, ["queued", "running"]),
				),
			)
			.all();
		const match = active.find((row) => options.reuse?.(row.payload as P));
		if (match) return viewOf(db, match);
	}
	const row = db
		.insert(jobs)
		.values({
			id: randomUUID(),
			kind: definition.kind,
			payload: payload ?? null,
			createdAt: new Date(),
		})
		.returning()
		.get();
	channel?.broadcast("upsert", viewOf(db, row));
	queueMicrotask(() => void pump());
	return viewOf(db, row);
}

export function recentJobs(db: Db, limit = SNAPSHOT_SIZE): JobView[] {
	return db
		.select()
		.from(jobs)
		.orderBy(desc(jobs.createdAt), desc(jobs.id))
		.limit(limit)
		.all()
		.map((row) => viewOf(db, row));
}

export function getJob(db: Db, id: string): JobView | undefined {
	const row = readRow(db, id);
	return row ? viewOf(db, row) : undefined;
}

// Queues a finished job again with the payload it ran with.
export function retryJob(db: Db, id: string): JobView | undefined {
	const row = readRow(db, id);
	const definition = row && registry.get(row.kind);
	return row && definition ? enqueue(db, definition, row.payload) : undefined;
}

// Cancels a queued job at once, and a running one through its signal.
export function cancelJob(db: Db, id: string): JobView | undefined {
	const running = live.get(id);
	if (running) {
		running.abort.abort();
		return getJob(db, id);
	}
	db.update(jobs)
		.set({ state: "cancelled", finishedAt: new Date() })
		.where(and(eq(jobs.id, id), eq(jobs.state, "queued")))
		.run();
	announce(db, id);
	return getJob(db, id);
}

function persist(id: string, state: Live): void {
	state.db
		.update(jobs)
		.set({ done: state.done, total: state.total, message: state.message })
		.where(eq(jobs.id, id))
		.run();
	state.persistedAt = Date.now();
}

function tick(): void {
	const now = Date.now();
	for (const [id, state] of live) {
		if (!state.dirty) continue;
		state.dirty = false;
		if (now - state.persistedAt >= PERSIST_EVERY_MS) persist(id, state);
		announce(state.db, id);
	}
}

function finish(
	id: string,
	state: Live,
	patch: Partial<typeof jobs.$inferInsert>,
): void {
	state.db
		.update(jobs)
		.set({
			done: state.done,
			total: state.total,
			message: state.message,
			finishedAt: new Date(),
			...patch,
		})
		.where(eq(jobs.id, id))
		.run();
	perKind.set(
		state.definition.kind,
		(perKind.get(state.definition.kind) ?? 1) - 1,
	);
	live.delete(id);
	announce(state.db, id);
	queueMicrotask(() => void pump());
}

// The server is stopping: the row stays running, so the next start resumes it.
function leaveRunning(id: string, state: Live): void {
	persist(id, state);
	perKind.set(
		state.definition.kind,
		(perKind.get(state.definition.kind) ?? 1) - 1,
	);
	live.delete(id);
}

async function execute(
	{ db, env }: JobContext,
	row: JobRow,
	definition: AnyJob,
): Promise<void> {
	const state: Live = {
		db,
		definition,
		abort: new AbortController(),
		done: row.done,
		total: row.total,
		message: row.message,
		dirty: false,
		persistedAt: 0,
	};
	live.set(row.id, state);
	perKind.set(definition.kind, (perKind.get(definition.kind) ?? 0) + 1);
	db.update(jobs)
		.set({
			state: "running",
			attempts: row.attempts + 1,
			startedAt: row.startedAt ?? new Date(),
			error: null,
		})
		.where(eq(jobs.id, row.id))
		.run();
	announce(db, row.id);
	try {
		const result = await definition.run({
			db,
			env,
			id: row.id,
			payload: row.payload,
			signal: state.abort.signal,
			progress(done, total, message) {
				state.done = done;
				if (total !== undefined) state.total = total;
				if (message !== undefined) state.message = message;
				state.dirty = true;
			},
		});
		if (stopping && state.abort.signal.aborted) {
			leaveRunning(row.id, state);
		} else if (state.abort.signal.aborted) {
			finish(row.id, state, { state: "cancelled" });
		} else {
			finish(row.id, state, { state: "done", result: result ?? null });
		}
	} catch (error) {
		if (stopping) {
			leaveRunning(row.id, state);
			return;
		}
		const message = error instanceof Error ? error.message : String(error);
		finish(row.id, state, { state: "failed", error: message });
	}
}

// One pass over the queue is one unit of work: one `jobContext()`, whose db and env
// every job it starts runs with.
async function pump(): Promise<void> {
	if (pumping || stopping || !service) return;
	const { log, jobContext } = service;
	pumping = true;
	try {
		const context = await jobContext();
		const { db } = context;
		const queued = db
			.select()
			.from(jobs)
			.where(eq(jobs.state, "queued"))
			.orderBy(jobs.createdAt, jobs.id)
			.limit(200)
			.all();
		for (const row of queued) {
			const definition = registry.get(row.kind);
			if (!definition) {
				db.update(jobs)
					.set({
						state: "failed",
						error: `unknown job kind: ${row.kind}`,
						finishedAt: new Date(),
					})
					.where(eq(jobs.id, row.id))
					.run();
				announce(db, row.id);
				continue;
			}
			if (row.attempts >= definition.maxAttempts) {
				db.update(jobs)
					.set({
						state: "failed",
						error: `gave up after ${row.attempts} starts`,
						finishedAt: new Date(),
					})
					.where(eq(jobs.id, row.id))
					.run();
				announce(db, row.id);
				continue;
			}
			if ((perKind.get(row.kind) ?? 0) >= definition.concurrency) continue;
			void execute(context, row, definition);
		}
	} catch (error) {
		log.error(
			`jobs: ${error instanceof Error ? error.message : String(error)}`,
		);
	} finally {
		pumping = false;
	}
}

async function loadKinds(): Promise<void> {
	// Loaded here, not at the top: the kinds import this service's `enqueue`.
	const modules = await loadModules(new URL("../jobs/", import.meta.url));
	for (const module of Object.values(modules)) {
		const definition = (module as { default: AnyJob }).default;
		if (!definition?.kind) throw new Error("a job kind has no name");
		if (registry.has(definition.kind))
			throw new Error(`job kind ${definition.kind} is defined twice`);
		registry.set(definition.kind, definition);
	}
}

export default defineService({
	name: "jobs",
	async start(context) {
		const { ws, log, jobContext } = context;
		stopping = false;
		service = context;
		await loadKinds();
		const { db } = await jobContext();
		// Finished jobs age out.
		db.delete(jobs)
			.where(
				and(
					inArray(jobs.state, ["done", "failed", "cancelled"]),
					lt(jobs.finishedAt, new Date(Date.now() - KEEP_FINISHED_MS)),
				),
			)
			.run();
		// A job a stop or a crash left running resumes from the top.
		const resumed = db
			.update(jobs)
			.set({ state: "queued", message: "Resuming" })
			.where(eq(jobs.state, "running"))
			.returning({ id: jobs.id })
			.all().length;
		if (resumed > 0) log.info(`jobs: resuming ${resumed} interrupted`);

		channel = ws.channel(jobsChannel, {
			async onSubscribe(conn) {
				const { db } = await jobContext();
				conn.send("snapshot", { jobs: recentJobs(db) });
			},
		});
		ticker = setInterval(tick, BROADCAST_EVERY_MS);
		queueMicrotask(() => void pump());
		return async () => {
			stopping = true;
			service = null;
			if (ticker) clearInterval(ticker);
			for (const state of live.values()) state.abort.abort();
			// Give running jobs a moment to notice the signal and stop.
			const deadline = Date.now() + 5000;
			while (live.size > 0 && Date.now() < deadline) {
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
			channel = null;
		};
	},
});
