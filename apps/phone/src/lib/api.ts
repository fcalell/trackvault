import { createClient } from "@slotform/api/client";
import { createApiQueryUtils } from "@slotform/query/tanstack-query";
import type { AppRouter } from "../../.slotform/server";
import { authClient } from "./auth";
import { hub } from "./hub";

// The hub's router type (`slotform generate` writes `.slotform/server.ts` from the `server`
// option of `api()`): no hub code enters the bundle. After a hub route changes, run
// `pnpm --filter hub check-types` first (the phone depends on `hub` in the workspace, so
// `pnpm check` builds the hub before the phone).
export type { AppRouter };

/** The hub's address, or a refusal: no request leaves before the sign-in chose one. */
export function hubUrl(): string {
	const { url } = hub();
	if (!url) throw new Error("No hub address is set.");
	return url;
}

// Built once; the address and the device key are read on every request, so the hub the
// sign-in chose (or a new one) needs no new client.
export const client = createClient<AppRouter>({
	url: () => `${hubUrl()}/rpc`,
	// The device key once there is one; before it, the email-code session the sign-in holds,
	// which it trades for a key (lib/sign-in.tsx).
	headers: async (): Promise<Record<string, string>> => {
		const { key } = hub();
		if (key) return { authorization: `Bearer ${key}` };
		const cookie = await authClient.getCookie();
		return cookie ? { cookie } : {};
	},
	credentials: "omit",
});

export const orpc = createApiQueryUtils(client);
