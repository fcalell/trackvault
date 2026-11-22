import type { JobContext } from "virtual:slotform-procedure";

// The hub's database handle: the db plugin's client, which a procedure gets as
// `context.db`, a service from `jobContext()` and a job from its run. `createClient`
// opens each file once per process, so every one of them is the same connection.
export type Db = JobContext["db"];

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
