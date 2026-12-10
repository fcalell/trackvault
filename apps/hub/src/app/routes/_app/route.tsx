import { useRead } from "@slotform/query/tanstack-query";
import { Dock } from "@slotform/react-ui/components/dock";
import { Shell, type ShellGroup } from "@slotform/react-ui/components/shell";
import { audioOutput, connectOutput } from "@slotform/react-ui/lib/player";
import type { PlaceSpec } from "@slotform/ui-core/descriptors";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { orpc } from "../../lib/api.ts";
import { useJobEffects } from "../../lib/jobs-effects.ts";
import { useLibraryLive } from "../../lib/library-live.ts";
import { usePlaylistPlaces } from "../../lib/playlists.tsx";
import { NOTHING_WAITING } from "../../ui/attention.ts";

connectOutput(audioOutput());

// A session younger than this is not asked for again on the next navigation.
const SESSION_FRESH_MS = 10_000;

export const Route = createFileRoute("/_app")({
	beforeLoad: async ({ context }) => {
		const { queryClient } = context;
		const session = await queryClient.fetchQuery({
			...orpc.auth.session.queryOptions(),
			staleTime: SESSION_FRESH_MS,
		});
		if (!session) throw redirect({ to: "/sign-in" });
		// The owner's one personal organization, made on the first sign-in. The shell
		// does not wait on it: a failure here leaves the pages drawn, and the next
		// navigation tries again.
		try {
			const organizations = await queryClient.fetchQuery(
				orpc.auth.organization.list.queryOptions(),
			);
			if (organizations.length === 0)
				await orpc.auth.organization.create.call({ name: "TrackVault" });
		} catch {}
	},
	component: App,
});

// The sidebar: the library's places, then a group per job. The Playlists group joins from
// the data, and Set builder stands at its end; the places with work waiting carry a count.
function App() {
	useLibraryLive();
	useJobEffects();
	const playlists = usePlaylistPlaces();
	const waiting =
		useRead(orpc.attention.counts.read().or(NOTHING_WAITING)) ??
		NOTHING_WAITING;
	const places: PlaceSpec[] = [
		{ label: "All tracks", icon: "Library", route: "/library" },
		{ label: "Inbox", icon: "Inbox", route: "/inbox", count: waiting.inbox },
		{ label: "Stats", icon: "ChartColumn", route: "/stats" },
	];
	const groups: ShellGroup[] = [
		{
			label: "Playlists",
			places: playlists.at((each) => [
				...each,
				{ label: "Set builder", icon: "ListOrdered", route: "/sets" },
			]),
		},
		{
			label: "Get music",
			places: [
				{ label: "Soulseek", icon: "Search", route: "/soulseek" },
				{ label: "Wishlist", icon: "Star", route: "/wishlist" },
				{ label: "Downloads", icon: "Download", route: "/downloads" },
			],
		},
		{
			label: "Clean up",
			places: [
				{ label: "Issues", icon: "TriangleAlert", route: "/issues" },
				{
					label: "Duplicates",
					icon: "Copy",
					route: "/duplicates",
					count: waiting.duplicates,
				},
				{ label: "Organiser", icon: "FolderTree", route: "/organiser" },
				{ label: "Rules", icon: "WandSparkles", route: "/rules" },
				{
					label: "Auto-tag review",
					icon: "ClipboardCheck",
					route: "/auto-tag-review",
					count: waiting.review,
				},
			],
		},
		{
			label: "Tags",
			places: [
				{ label: "Genres", icon: "Music", route: "/genres" },
				{ label: "Aliases", icon: "Replace", route: "/aliases" },
				{ label: "Tags", icon: "Tags", route: "/tags" },
			],
		},
		{
			label: "System",
			places: [
				{
					label: "Devices",
					icon: "MonitorSmartphone",
					route: "/devices",
					count: waiting.conflicts,
				},
				{ label: "Jobs", icon: "ListChecks", route: "/jobs" },
				{ label: "History", icon: "History", route: "/history" },
				{ label: "Quarantine", icon: "Archive", route: "/quarantine" },
				{ label: "Backups", icon: "DatabaseBackup", route: "/backups" },
				{ label: "Settings", icon: "Settings", route: "/settings" },
			],
		},
	];
	return (
		<Shell places={places} groups={groups} foot={<Dock />}>
			<Outlet />
		</Shell>
	);
}
