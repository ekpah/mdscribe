"use client";

import type { ReadDocument } from "@mdscribe/plugin-documents";
import { DocumentsPanel } from "@mdscribe/plugin-documents/ui";
import type { DocumentEntry } from "@mdscribe/plugin-documents/ui";
import { createContext, use, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

interface Case {
	background: string;
	clear: () => void;
	entries: DocumentEntry[];
	/** Whether the case holds text or files. */
	filled: boolean;
	setBackground: Dispatch<SetStateAction<string>>;
	setEntries: Dispatch<SetStateAction<DocumentEntry[]>>;
}

const CaseContext = createContext<Case | null>(null);

/**
 * The current case, shared by the start page and AI Scribe, so it stays while the user
 * switches templates. It lives only in this tab's memory: reloading or signing out ends it.
 */
export const CaseProvider = ({ children }: { children: ReactNode }) => {
	const [background, setBackground] = useState("");
	const [entries, setEntries] = useState<DocumentEntry[]>([]);
	const value = useMemo(
		() => ({
			background,
			clear: () => {
				setBackground("");
				setEntries([]);
			},
			entries,
			filled: Boolean(background.trim()) || entries.length > 0,
			setBackground,
			setEntries,
		}),
		[background, entries],
	);
	return <CaseContext value={value}>{children}</CaseContext>;
};

export const useCase = (): Case => {
	const value = use(CaseContext);
	if (!value) {
		throw new Error("useCase needs a CaseProvider");
	}
	return value;
};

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
export const CaseFiles = ({ maxFileMegabytes }: { maxFileMegabytes: number }) => {
	const { entries, setEntries } = useCase();
	return (
		<DocumentsPanel
			entries={entries}
			maxFileMegabytes={maxFileMegabytes}
			onChange={setEntries}
			read={readOnServer}
		/>
	);
};
