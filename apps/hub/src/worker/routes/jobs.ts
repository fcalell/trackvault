import { procedure } from "virtual:slotform-procedure";
import { ApiError } from "@slotform/api/error";
import { z } from "@slotform/api/schema";
import { eq } from "@slotform/db/orm";
import { jobs as jobsTable } from "../../schema/index.ts";
import {
	cancelJob,
	getJob,
	recentJobs,
	retryJob,
} from "../../server/services/jobs.ts";
import { jobViewSchema } from "../../shared/channels.ts";

export const jobs = {
	list: procedure({ auth: true, reads: ["jobs"] })
		.input(
			z
				.object({ limit: z.number().int().min(1).max(500).default(100) })
				.default({ limit: 100 }),
		)
		.output(z.array(jobViewSchema))
		.query(({ input, context: { db } }) => recentJobs(db, input.limit)),

	get: procedure({ auth: true, reads: ["jobs"] })
		.input(z.object({ id: z.string() }))
		.output(jobViewSchema)
		.query(({ input, context: { db } }) => {
			const job = getJob(db, input.id);
			if (!job) throw new ApiError("NOT_FOUND");
			return job;
		}),

	// What a finished job returned (counts, a note such as "needs ffmpeg").
	result: procedure({ auth: true, reads: ["jobs"] })
		.input(z.object({ id: z.string() }))
		.query(({ input, context: { db } }) => {
			const row = db
				.select()
				.from(jobsTable)
				.where(eq(jobsTable.id, input.id))
				.get();
			if (!row) throw new ApiError("NOT_FOUND");
			return { kind: row.kind, result: (row.result ?? null) as unknown };
		}),

	// Runs a finished job again with the payload it had.
	retry: procedure({ auth: true, writes: ["jobs"] })
		.input(z.object({ id: z.string() }))
		.output(jobViewSchema)
		.mutation(({ input, context: { db } }) => {
			const job = retryJob(db, input.id);
			if (!job) throw new ApiError("NOT_FOUND");
			return job;
		}),

	cancel: procedure({ auth: true, writes: ["jobs"] })
		.input(z.object({ id: z.string() }))
		.output(jobViewSchema)
		.mutation(({ input, context: { db } }) => {
			const job = cancelJob(db, input.id);
			if (!job) throw new ApiError("NOT_FOUND");
			return job;
		}),
};
