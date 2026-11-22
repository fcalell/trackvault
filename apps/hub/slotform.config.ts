import { api } from "@slotform/api";
import { auth } from "@slotform/auth";
import { defineConfig } from "@slotform/cli";
import { db } from "@slotform/db";
import { node } from "@slotform/node";
import { query } from "@slotform/query";
import { react } from "@slotform/react";
import { reactUi } from "@slotform/react-ui";
import { screens } from "@slotform/screens";
import { vite } from "@slotform/vite";

export default defineConfig({
	app: {
		name: "trackvault",
		// The hub's stable HTTPS name (a tailnet name in production, e.g.
		// trackvault.<tailnet>.ts.net): passkeys bind to it. Set TRACKVAULT_DOMAIN
		// where `slotform build` or `slotform generate` runs; dev works on localhost.
		domain: process.env.TRACKVAULT_DOMAIN ?? "trackvault.localhost",
	},
	plugins: [
		node(),
		db({ dialect: "sqlite", path: "./data/trackvault.sqlite" }),
		auth({
			cookies: { prefix: "trackvault" },
			// Only the owner's first account may sign up; any later one needs an invitation.
			signUp: "first",
			// One owner. Passkeys after the first sign-in, email codes to get in.
			passkey: {},
			// One personal organization: the MCP server of a later phase needs one.
			organization: true,
			// Agents on the Rekordbox machines call /sync and /ws with a device key.
			devices: true,
			// Claude and other MCP clients connect as the owner (src/worker/mcp.ts lists
			// the procedures they may call).
			mcp: true,
			// The phone signs in with an email code too: trust its deep-link scheme.
			expo: { scheme: "trackvault" },
		}),
		api(),
		query(),
		vite(),
		react({ title: "TrackVault", icon: "/mark.svg" }),
		reactUi({ theme: { defaultMode: "dark" } }),
		screens(),
	],
});
