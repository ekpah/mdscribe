"use client";

import type { ReadDocument } from "@mdscribe/plugin-documents";
import { DocumentsPanel } from "@mdscribe/plugin-documents/ui";
import type { DocumentEntry } from "@mdscribe/plugin-documents/ui";
import type { LetterValues } from "@mdscribe/ui";
import { createContext, use, useMemo, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

interface Case {
	background: string;
	clear: () => void;
	entries: DocumentEntry[];
	/** Whether the case holds text, files or a letter. */
	filled: boolean;
	/** The letters of the case: what each template's tags hold, by template id. */
	letters: Record<string, LetterValues>;
	setBackground: Dispatch<SetStateAction<string>>;
	setEntries: Dispatch<SetStateAction<DocumentEntry[]>>;
	setLetter: (templateId: string, action: SetStateAction<LetterValues>) => void;
}

const isWritten = (values: LetterValues | undefined) =>
	Object.values(values ?? {}).some(
		(value) => value !== "" && value !== undefined && value !== null,
	);

const CaseContext = createContext<Case | null>(null);

/**
 * The current case, shared by the start page and every template's page, so it stays while
 * the user switches templates. It lives only in this tab's memory: reloading or signing out
 * ends it.
 */
export const CaseProvider = ({ children }: { children: ReactNode }) => {
	const [background, setBackground] = useState("");
	const [entries, setEntries] = useState<DocumentEntry[]>([]);
	const [letters, setLetters] = useState<Record<string, LetterValues>>({});
	const value = useMemo(() => {
		const written = Object.fromEntries(
			Object.entries(letters).filter(([, values]) => isWritten(values)),
		);
		return {
			background,
			clear: () => {
				setBackground("");
				setEntries([]);
				setLetters({});
			},
			entries,
			filled: Boolean(background.trim()) || entries.length > 0 || Object.keys(written).length > 0,
			letters: written,
			setBackground,
			setEntries,
			setLetter: (templateId: string, action: SetStateAction<LetterValues>) =>
				setLetters((current) => ({
					...current,
					[templateId]: typeof action === "function" ? action(current[templateId] ?? {}) : action,
				})),
		};
	}, [background, entries, letters]);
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
