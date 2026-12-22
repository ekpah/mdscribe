"use client";

import { useCallback, useRef } from "react";

import type {
	InputContextController,
	InputContextTextContext,
	UploadedContextFile,
} from "@/app/_components/input-context/types";
import { useCitationPreview } from "@/app/_components/use-citation-preview";
import { trackEvent } from "@/lib/analytics";
import type { CitationTextSource } from "@/lib/citations/resolvers/types";
import { createMdscribeSource } from "@/lib/citations/source";
import type { OcrResult } from "@/lib/ocr-types";
import { orpc } from "@/lib/orpc";
import { inputName } from "@/orpc/scribe/prompts/template";

import type {
	FillInputsAudioFile,
	FillInputsContextFile,
	FillInputsInputField,
	FillInputsResult,
} from "./inputs/inputs";

const createTextSourceSnapshot = (
	textContext: InputContextTextContext,
): ReadonlyMap<string, CitationTextSource> =>
	new Map(
		Object.entries(textContext)
			.filter((entry): entry is [keyof InputContextTextContext, string] =>
				Boolean(entry[1]?.trim()),
			)
			.map(([id, text]) => [createMdscribeSource("input", id), { label: inputName(id), text }]),
	);

interface CitationSourceSnapshot {
	files: ReadonlyMap<string, File>;
	ocrResults: ReadonlyMap<File, OcrResult>;
	texts: ReadonlyMap<string, CitationTextSource>;
}

/**
 * Fills a template's or document's fields from the case with `scribe.fillInputsStream`,
 * for `useTemplateFields({ onFillInputs })`. Owns the sources the values' citations
 * open: the citation preview it returns resolves them, including OCR boxes.
 */
export const useFillInputs = ({
	contentType,
	controller,
	templateExamples,
	templateInformation,
}: {
	contentType: "document" | "template";
	/** The case input; receives the OCR results of the submitted files. */
	controller: InputContextController;
	templateExamples?: string[];
	templateInformation?: string;
}) => {
	const sourcesRef = useRef<CitationSourceSnapshot>({
		files: new Map(),
		ocrResults: new Map(),
		texts: new Map(),
	});
	// Submission rotates images into new files with new IDs; cite those, not stale state.
	const submittedFilesRef = useRef<readonly UploadedContextFile[]>([]);
	const controllerRef = useRef(controller);
	controllerRef.current = controller;

	const citationPreview = useCitationPreview({
		getSources: useCallback(() => {
			const { files, ocrResults, texts } = sourcesRef.current;
			return { files, getOcrResult: (file: File) => ocrResults.get(file), texts };
		}, []),
	});
	const { prefetch } = citationPreview;

	const fillInputs = useCallback(
		async (
			inputFields: FillInputsInputField[],
			audioFiles: FillInputsAudioFile[],
			textContext: InputContextTextContext,
			contextFiles: FillInputsContextFile[],
			onProgress?: (result: FillInputsResult, stage: "decisions" | "values") => void,
		) => {
			const texts = createTextSourceSnapshot(textContext);
			const submittedFileIds = new Set(contextFiles.map(({ id }) => id));
			const files = new Map(
				submittedFilesRef.current
					.filter(({ id }) => submittedFileIds.has(id))
					.map(({ file, id }) => [id, file]),
			);
			// Citations of early decision-model answers must already be resolvable.
			const rememberSources = ({ ocrResults }: FillInputsResult) => {
				controllerRef.current.setContextFileOcrResults(
					ocrResults,
					contextFiles.map(({ id }) => id),
				);
				sourcesRef.current = {
					files,
					ocrResults: new Map(
						contextFiles.flatMap((contextFile, index) => {
							const file = contextFile.id ? files.get(contextFile.id) : undefined;
							const ocrResult = ocrResults[index] ?? contextFile.ocrResult;
							return file && ocrResult ? [[file, ocrResult] as const] : [];
						}),
					),
					texts,
				};
			};
			let complete: FillInputsResult | undefined;
			const events = await orpc.scribe.fillInputsStream.call({
				audioFiles,
				contextFiles,
				inputFields,
				templateExamples,
				templateInformation,
				textContext,
			});
			for await (const event of events) {
				rememberSources(event);
				if (event.stage === "complete") {
					complete = event;
				} else {
					onProgress?.(event, event.stage);
				}
			}
			if (!complete) {
				throw new Error("Die Antwort ist unvollständig.");
			}
			trackEvent(`${contentType}-filled-with-ai`);
			// Locate document citations right away, so opening one does not wait.
			prefetch(Object.values(complete.suggestions).flatMap(({ citations }) => citations ?? []));
			return complete;
		},
		[contentType, prefetch, templateExamples, templateInformation],
	);

	/** Remembers the files of a submission before filling from it, so citations open them. */
	const setSubmittedFiles = useCallback((files: readonly UploadedContextFile[]) => {
		submittedFilesRef.current = files;
	}, []);

	return { citationPreview, fillInputs, setSubmittedFiles };
};
