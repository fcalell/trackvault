import { preload } from "@slotform/query/preload";
import { useMutation, useRead } from "@slotform/query/tanstack-query";
import { ActionBar } from "@slotform/react-ui/components/action-bar";
import { Pane } from "@slotform/react-ui/components/pane";
import { Section } from "@slotform/react-ui/components/section";
import { Table } from "@slotform/react-ui/components/table";
import { sheetOf } from "@slotform/react-ui/lib/act";
import type { Picked, TableColumn } from "@slotform/ui-core/descriptors";
import { createFileRoute, Outlet, useParams } from "@tanstack/react-router";
import { useState } from "react";
import type { PlaylistRow } from "../../../shared/library.ts";
import { orpc } from "../../lib/api.ts";
import { useChosen } from "../../lib/chosen.ts";
import { AddTracks, SmartPreview } from "../../lib/playlists.tsx";
import { ListSource, useListPlay } from "../../lib/queue.ts";
import { namedBatch } from "../../ui/batch.ts";
import { count, span } from "../../ui/figures.ts";
import { TRACK_COLUMNS } from "../../ui/track.ts";
import { SMART_FIELDS } from "./playlists.index.tsx";

export const Route = createFileRoute("/_app/playlists/$playlistId")({
	loader: ({ context, params }) =>
		preload(
			context.queryClient,
			orpc.playlists.get.read({ id: params.playlistId }),
		),
	component: Playlist,
});

// A manual playlist numbers its rows after the title, which stays the row's name.
const MANUAL_COLUMNS: TableColumn<PlaylistRow>[] = [
	...TRACK_COLUMNS.slice(0, 1),
	{ key: "position", label: "#", kind: "number", cell: (row) => row.position },
	...TRACK_COLUMNS.slice(1),
];

// One playlist as a library table over it, a track opening beside it. A manual playlist
// numbers its tracks, takes more from a search, reorders (drag a row, or Alt with the
// arrow keys) and takes tracks out; a smart one fills itself from its rule and has no
// selection acts.
function Playlist() {
	const { playlistId } = Route.useParams();
	const open = useParams({ strict: false }).trackId;
	const playlist = orpc.playlists.get.read({ id: playlistId });
	const tracks = orpc.playlists.tracks.window({ playlistId });
	const kind = useRead(playlist.at((each) => each.kind));
	const reorder = useMutation(orpc.playlists.reorder.mutationOptions());
	const removeTracks = useMutation(
		orpc.playlists.removeTracks.mutationOptions(),
	);
	const remove = useMutation(orpc.playlists.remove.mutationOptions());
	const [picked, setPicked] = useState<Picked<{ playlistId: string }>>({
		ids: [],
	});
	const { chosen, blocked: nothing } = useChosen(
		tracks,
		picked,
		setPicked,
		{ playlistId },
		"tracks",
	);
	const { act, playing } = useListPlay(tracks);
	const manual = kind === "manual";
	const shared = {
		label: "Tracks",
		items: tracks,
		row: {
			id: (row: PlaylistRow) => row.id,
			href: (row: PlaylistRow) => `/playlists/${playlistId}/${row.id}`,
			act,
		},
		selected: open,
		current: playing,
		drag: { kind: "track" },
	};

	const addTracks = {
		label: "Add tracks",
		sheet: sheetOf({
			title: "Add tracks",
			description:
				"Search the library and add tracks to the end of the playlist.",
			submit: { label: "Done" },
			children: <AddTracks playlistId={playlistId} />,
		}),
	};
	const editRule = {
		label: "Edit rule",
		sheet: sheetOf({
			title: "Edit rule",
			form: {
				act: orpc.playlists.updateSmart,
				given: { id: playlistId },
				values: playlist.at((each) => ({
					match: each.rule?.match ?? ("all" as const),
					conditions: each.rule?.conditions ?? [],
					sortBy: each.rule?.sortBy,
					descending: each.rule?.descending,
					limit: each.rule?.limit,
				})),
				fields: {
					match: SMART_FIELDS.match,
					conditions: SMART_FIELDS.conditions,
					sortBy: SMART_FIELDS.sortBy,
					descending: SMART_FIELDS.descending,
					limit: SMART_FIELDS.limit,
				},
				after: (input) => <SmartPreview rule={input} />,
				submit: { label: "Save", done: "Rule saved" },
			},
		}),
	};

	return (
		<ListSource value={tracks}>
			<Pane
				noun="playlist"
				read={playlist}
				acts={[
					...(manual ? [{ icon: "Plus" as const, ...addTracks }] : []),
					{
						icon: "Pencil",
						label: "Rename",
						sheet: sheetOf({
							title: "Rename playlist",
							form: {
								act: orpc.playlists.rename,
								given: { id: playlistId },
								values: playlist.at((each) => ({ name: each.name })),
								fields: { name: { label: "Name" } },
								submit: { label: "Rename", done: "Renamed" },
							},
						}),
					},
					...(kind === "smart"
						? [{ icon: "WandSparkles" as const, ...editRule }]
						: []),
					{
						icon: "Trash2",
						label: "Delete playlist",
						confirm: {
							title: "Delete this playlist?",
							sentence:
								"The playlist is deleted; its tracks stay in the library. Undo the batch in History.",
						},
						onAct: () => remove.mutateAsync({ id: playlistId }),
						done: "Playlist deleted",
						to: "/playlists",
					},
				]}
				foot={
					manual ? (
						<ActionBar
							chosen={chosen}
							acts={[
								{
									label: "Remove from playlist",
									destructive: true,
									blocked: nothing,
									confirm: {
										title: "Remove the chosen tracks?",
										sentence:
											"They leave this playlist and stay in the library. Undo the batch in History.",
									},
									onAct: async () =>
										namedBatch(
											await removeTracks.mutateAsync({
												playlistId,
												tracks: picked,
											}),
											"Removed from the playlist",
											"They were not in the playlist",
										),
								},
							]}
						/>
					) : undefined
				}
			>
				<Section
					items={playlist.at((each) => [
						{
							key: "kind",
							label: "Kind",
							title: each.kind === "smart" ? "Smart playlist" : "Playlist",
						},
						{
							key: "tracks",
							label: "Tracks",
							title:
								each.tracks === 1 ? "1 track" : `${count(each.tracks)} tracks`,
							line: span(each.durationMs),
						},
					])}
				/>
				{manual ? (
					<Table
						{...shared}
						columns={MANUAL_COLUMNS}
						reorder={{
							onMove: (
								id: string,
								to: { after: string | null; before: string | null },
							) =>
								reorder.mutateAsync({
									playlistId,
									trackId: id,
									after: to.after,
									before: to.before,
								}),
							done: "Playlist reordered",
						}}
						choose={{ picked, onPick: setPicked }}
						empty={{
							sentence: "This playlist has no track yet.",
							act: addTracks,
						}}
					/>
				) : (
					<Table
						{...shared}
						columns={TRACK_COLUMNS}
						empty={{
							sentence: "No track in the library matches this rule.",
							act: editRule,
						}}
					/>
				)}
			</Pane>
			<Outlet />
		</ListSource>
	);
}
