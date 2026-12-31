import { shownValues } from "@mdscribe/core/case";
import type { TagValues } from "@mdscribe/core/case";
import { documentsPanel } from "@mdscribe/plugin-documents/ui";
import { createContext, use, useMemo, useState } from "react";
import type { ComponentType, ReactNode, SetStateAction } from "react";

import { useSession } from "./session";

/** One file or recording in a plugin's panel; the panel may add its own fields. */
export interface FileEntry {
	error?: string;
	file: File;
	id: string;
	/** What the plugin made of the file on the server; sent along when filling. */
	result?: unknown;
	/** `waiting`: the panel waits for the user, such as to turn a photo upright. */
	status: "complete" | "error" | "pending" | "waiting";
}

type Update<Entry> = (update: (entries: Entry[]) => Entry[]) => void;

/** What the case gives every plugin's panel. */
interface PanelProps<Entry extends FileEntry> {
	entries: Entry[];
	maxFileMegabytes: number;
	onChange: Update<Entry>;
	/** Sends one file to the plugin on the server and resolves to its result. */
	send: (file: File) => Promise<NonNullable<Entry["result"]>>;
}

/** A plugin's panel, as its UI part exports it. */
interface FilePanel<Entry extends FileEntry> {
	description: string;
	icon: ReactNode;
	/** The plugin's id in `mdscribe.json`. */
	id: string;
	Panel: ComponentType<PanelProps<Entry>>;
	title: string;
	/** What entries in `waiting` need, such as "Fotos ausrichten". */
	waiting?: string;
}

const panel = <Entry extends FileEntry>(definition: FilePanel<Entry>) =>
	definition as unknown as FilePanel<FileEntry>;

/** Every plugin panel the demo ships; only those in `mdscribe.json` show. */
const PANELS = [panel(documentsPanel)];

interface Case {
	background: string;
	clear: () => void;
	/** Each plugin's files and recordings, by plugin id. */
	files: Record<string, FileEntry[]>;
	/** Whether the case holds text, files or a letter. */
	filled: boolean;
	/** The letters of the case: what each template's tags hold, by template id. */
	letters: Record<string, TagValues>;
	setBackground: (background: string) => void;
	setFiles: (plugin: string, update: (entries: FileEntry[]) => FileEntry[]) => void;
	setLetter: (templateId: string, action: SetStateAction<TagValues>) => void;
}

const isWritten = (values: TagValues) =>
	Object.values(shownValues(values)).some(({ value }) => value !== "");

const CaseContext = createContext<Case | null>(null);

/**
 * The current case, shared by the start page and every template's page, so it stays while
 * the user switches templates. It lives only in this tab's memory: reloading or signing out
 * ends it. `onClear` must replace this provider with a new one, so a letter still being filled
 * or a file still being read cannot reach the next case.
 */
export const CaseProvider = ({
	children,
	onClear,
}: {
	children: ReactNode;
	onClear: () => void;
}) => {
	const [background, setBackground] = useState("");
	const [files, setAllFiles] = useState<Record<string, FileEntry[]>>({});
	const [letters, setLetters] = useState<Record<string, TagValues>>({});
	const value = useMemo(() => {
		const written = Object.fromEntries(
			Object.entries(letters).filter(([, values]) => isWritten(values)),
		);
		return {
			background,
			clear: onClear,
			files,
			filled:
				Boolean(background.trim()) ||
				Object.values(files).some((entries) => entries.length > 0) ||
				Object.keys(written).length > 0,
			letters: written,
			setBackground,
			setFiles: (plugin: string, update: (entries: FileEntry[]) => FileEntry[]) =>
				setAllFiles((current) => ({ ...current, [plugin]: update(current[plugin] ?? []) })),
			setLetter: (templateId: string, action: SetStateAction<TagValues>) =>
				setLetters((current) => ({
					...current,
					[templateId]: typeof action === "function" ? action(current[templateId] ?? {}) : action,
				})),
		};
	}, [background, files, letters, onClear]);
	return <CaseContext value={value}>{children}</CaseContext>;
};

export const useCase = (): Case => {
	const value = use(CaseContext);
	if (!value) {
		throw new Error("useCase needs a CaseProvider");
	}
	return value;
};

/** What the plugins made of the case's files, by plugin id, as `/api/fill` takes it. */
export const readFiles = (files: Record<string, FileEntry[]>) =>
	Object.fromEntries(
		Object.entries(files).map(([plugin, entries]) => [
			plugin,
			entries.flatMap((entry) => (entry.status === "complete" ? [entry.result] : [])),
		]),
	);

/** Hands one file to a plugin on the server. */
const send = async (plugin: string, file: File): Promise<never> => {
	const body = new FormData();
	body.append("file", file);
	const response = await fetch(`/api/files/${encodeURIComponent(plugin)}`, {
		body,
		method: "POST",
	});
	if (!response.ok) {
		throw new Error((await response.text()) || "Die Datei konnte nicht gelesen werden.");
	}
	return (await response.json()) as never;
};

/** The panels of the plugins in `mdscribe.json`, each showing its part of the case. */
export const usePanels = () => {
	const { plugins } = useSession();
	const { files, setFiles } = useCase();
	return PANELS.flatMap(({ Panel, ...definition }) => {
		const settings = plugins[definition.id];
		if (!settings) {
			return [];
		}
		const entries = files[definition.id] ?? [];
		return [
			{
				...definition,
				entries,
				panel: (
					<Panel
						entries={entries}
						maxFileMegabytes={settings.maxFileMegabytes}
						onChange={(update) => setFiles(definition.id, update)}
						send={(file) => send(definition.id, file)}
					/>
				),
			},
		];
	});
};
