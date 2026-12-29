import { shownValues } from "@mdscribe/core/case";
import type { TagValues } from "@mdscribe/core/case";
import type { ReadDocument } from "@mdscribe/plugin-documents";
import { DocumentsPanel } from "@mdscribe/plugin-documents/ui";
import type { DocumentEntry } from "@mdscribe/plugin-documents/ui";
import { createContext, use, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

import { useSession } from "./session";

interface Case {
	background: string;
	clear: () => void;
	entries: DocumentEntry[];
	/** Whether the case holds text, files or a letter. */
	filled: boolean;
	/** The letters of the case: what each template's tags hold, by template id. */
	letters: Record<string, TagValues>;
	setBackground: Dispatch<SetStateAction<string>>;
	setEntries: Dispatch<SetStateAction<DocumentEntry[]>>;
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
	const [entries, setEntries] = useState<DocumentEntry[]>([]);
	const [letters, setLetters] = useState<Record<string, TagValues>>({});
	const value = useMemo(() => {
		const written = Object.fromEntries(
			Object.entries(letters).filter(([, values]) => isWritten(values)),
		);
		return {
			background,
			clear: onClear,
			entries,
			filled: Boolean(background.trim()) || entries.length > 0 || Object.keys(written).length > 0,
			letters: written,
			setBackground,
			setEntries,
			setLetter: (templateId: string, action: SetStateAction<TagValues>) =>
				setLetters((current) => ({
					...current,
					[templateId]: typeof action === "function" ? action(current[templateId] ?? {}) : action,
				})),
		};
	}, [background, entries, letters, onClear]);
	return <CaseContext value={value}>{children}</CaseContext>;
};

export const useCase = (): Case => {
	const value = use(CaseContext);
	if (!value) {
		throw new Error("useCase needs a CaseProvider");
	}
	return value;
};

/** Reads one file on the server. */
const readOnServer = async (file: File): Promise<ReadDocument> => {
	const body = new FormData();
	body.append("file", file);
	const response = await fetch("/api/documents", { body, method: "POST" });
	if (!response.ok) {
		throw new Error(await response.text());
	}
	return (await response.json()) as ReadDocument;
};

/** The files of the current case. */
export const CaseFiles = () => {
	const { entries, setEntries } = useCase();
	const { maxFileMegabytes } = useSession();
	return (
		<DocumentsPanel
			entries={entries}
			maxFileMegabytes={maxFileMegabytes}
			onChange={setEntries}
			read={readOnServer}
		/>
	);
};
