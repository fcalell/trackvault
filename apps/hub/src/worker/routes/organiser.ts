import { procedure } from "virtual:slotform-procedure";
import { ApiError } from "@slotform/api/error";
import { z } from "@slotform/api/schema";
import { eq } from "@slotform/db/orm";
import { parseTemplate } from "@trackvault/core/organize";
import { settings } from "../../schema/index.ts";
import organise from "../../server/jobs/organise.ts";
import type { Db } from "../../server/lib/db.ts";
import { rerunPreview } from "../../server/lib/preview-rerun.ts";
import { readSettings } from "../../server/lib/settings.ts";
import { enqueue } from "../../server/services/jobs.ts";
import { jobViewSchema } from "../../shared/channels.ts";

const template = z.string().trim().min(1, "Enter a template").max(300);

function checked(value: string): string {
	try {
		parseTemplate(value);
	} catch (error) {
		throw new ApiError("BAD_REQUEST", {
			message:
				error instanceof Error ? error.message : "The template is not valid",
		});
	}
	return value;
}

function save(db: Db, value: string): void {
	readSettings(db);
	db.update(settings)
		.set({ organiseTemplate: value, updatedAt: new Date() })
		.where(eq(settings.id, 1))
		.run();
}

export const organiser = {
	get: procedure({ auth: true, reads: ["settings"] }).query(
		({ context: { db } }) => ({
			template: readSettings(db).organiseTemplate,
		}),
	),

	// Plans the moves of the whole library under a template and keeps it; the job
	// stores them.
	preview: procedure({ auth: true, writes: ["settings", "previews", "jobs"] })
		.input(z.object({ template }))
		.output(jobViewSchema)
		.mutation(({ input, context: { db } }) => {
			save(db, checked(input.template));
			return rerunPreview(db, organise, {
				mode: "preview",
				template: input.template,
			});
		}),

	apply: procedure({ auth: true, writes: ["tracks", "files", "jobs"] })
		.input(z.object({ template }))
		.output(jobViewSchema)
		.mutation(({ input, context: { db } }) => {
			save(db, checked(input.template));
			return enqueue(db, organise, { mode: "apply", template: input.template });
		}),
};
