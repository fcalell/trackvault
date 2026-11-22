import { preload } from "@slotform/query/preload";
import { Form } from "@slotform/react-ui/components/form";
import { Pane } from "@slotform/react-ui/components/pane";
import { createFileRoute } from "@tanstack/react-router";
import { orpc } from "../../lib/api.ts";

export const Route = createFileRoute("/_app/settings/import")({
	loader: ({ context }) =>
		Promise.all([preload(context.queryClient, orpc.imports.spotify.read())]),
	component: ImportSettings,
});

function ImportSettings() {
	const spotify = orpc.imports.spotify.read();
	return (
		<Pane
			title="Playlist import"
			record={{
				description:
					"Spotify playlists need your own app's client id and secret (developer.spotify.com/dashboard).",
			}}
		>
			<Form
				act={orpc.imports.updateSpotify}
				commit="field"
				values={spotify.at((each) => ({
					spotifyClientId: each.spotifyClientId ?? "",
					spotifyClientSecret: each.spotifyClientSecret ?? undefined,
				}))}
				submit={{ done: "Saved" }}
				fields={{
					spotifyClientId: { label: "Spotify client id" },
					spotifyClientSecret: {
						label: "Spotify client secret",
						control: "secret",
						description: "From your Spotify app.",
					},
				}}
			/>
		</Pane>
	);
}
