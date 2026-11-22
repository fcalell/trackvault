import { api } from "@slotform/api";
import { defineConfig } from "@slotform/cli";
import { expo } from "@slotform/expo";
import { nativeUi } from "@slotform/native-ui";
import { query } from "@slotform/query";

// The phone has no backend of its own: it is a client of the hub (`api({ server })`), whose
// router type `.slotform/server.ts` exports and whose schema `slotform generate` copies in. Run
// `slotform generate` in the hub first.
export default defineConfig({
	app: {
		name: "trackvault",
		domain: process.env.TRACKVAULT_DOMAIN ?? "trackvault.localhost",
	},
	plugins: [
		api({ server: "../hub" }),
		query(),
		expo({
			scheme: "trackvault",
			configPlugins: [
				{
					name: "expo-audio",
					options: { microphonePermission: false, recordAudioAndroid: false },
				},
			],
		}),
		nativeUi({ theme: { defaultMode: "dark" } }),
	],
});
