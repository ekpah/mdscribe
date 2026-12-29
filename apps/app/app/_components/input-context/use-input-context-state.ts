"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { blobToBase64 } from "@/app/_components/inputs/audio-submission";
import { FILL_INPUT_PAYLOAD_LIMITS } from "@/lib/input-fill-limits";
import type { OcrResult, RawContextDocument } from "@/lib/ocr-types";
import { orpc } from "@/lib/orpc";
import {
	createTranscriptionWav,
	formatTranscriptText,
	startLiveTranscription,
} from "@/plugins/audio/ui";
import type { LiveTranscription } from "@/plugins/audio/ui";

import {
	addAudioFilesToValue,
	addContextFilesToValue,
	createUploadedContextFile,
	readFileIntoMemory,
	rotateImageFile,
} from "./files";
import {
	getTextContextCharacterCount,
	getTextContextFieldCount,
	toSubmittedTextContext,
} from "./inputs/text/text-input";
import type {
	AudioRecording,
	InputContextAudioInput,
	InputContextController,
	InputContextFile,
	InputContextSubmission,
	InputContextTextContext,
	UploadedContextFile,
} from "./types";

interface UseInputContextStateOptions {
	/** Agent panels use the agent model's document capability. */
	agent?: boolean;
	maxRecordings?: number;
}

type DocumentInputPolicy = Awaited<ReturnType<typeof orpc.scribe.documentInputPolicy.call>>;

const fileToContextFile = async (uploaded: UploadedContextFile): Promise<RawContextDocument> => ({
	data: await blobToBase64(uploaded.file),
	id: uploaded.id,
	mimeType: uploaded.file.type || "application/octet-stream",
	name: uploaded.file.name,
	...(uploaded.ocrStatus === "complete" && uploaded.ocrResult
		? { ocrResult: uploaded.ocrResult }
		: {}),
	size: uploaded.file.size,
});

const getTranscriptName = (index: number) => `Aufnahme ${index + 1}`;

export const useInputContextState = ({
	agent = false,
	maxRecordings = 10,
}: UseInputContextStateOptions = {}): InputContextController => {
	const [audioRecordings, setAudioRecordingsState] = useState<AudioRecording[]>([]);
	const [contextFiles, setContextFiles] = useState<UploadedContextFile[]>([]);
	const [caseId, setCaseId] = useState(0);
	const currentCaseIdRef = useRef(caseId);
	const [ocrConfigured, setOcrConfigured] = useState(false);
	const [transcriptionConfigured, setTranscriptionConfigured] = useState(false);
	// Text of the recording being made, while its live session returns it.
	const [liveText, setLiveText] = useState<string | null>(null);
	const liveSessionsRef = useRef(new Map<string, LiveTranscription>());
	// What the configured realtime model takes; null transcribes each recording on stop.
	const transcriptionLiveRef = useRef<DocumentInputPolicy["transcriptionLive"]>(null);
	// Async transcription callbacks read and write the latest recordings.
	const audioRecordingsRef = useRef(audioRecordings);
	const transcriptionPromisesRef = useRef(new Map<string, Promise<void>>());
	// Async OCR callbacks read and write the latest files without stale closures.
	const contextFilesRef = useRef(contextFiles);
	const ocrPromisesRef = useRef(new Map<string, Promise<void>>());
	// One policy request per session instead of one per file; submission refreshes it.
	const policyRef = useRef<Promise<DocumentInputPolicy> | null>(null);
	const loadPolicy = useCallback((refresh = false) => {
		if (refresh || !policyRef.current) {
			policyRef.current = (async () => {
				try {
					const policy = await orpc.scribe.documentInputPolicy.call();
					setOcrConfigured(policy.ocrConfigured);
					setTranscriptionConfigured(policy.transcriptionConfigured);
					transcriptionLiveRef.current = policy.transcriptionLive;
					return policy;
				} catch (error: unknown) {
					policyRef.current = null;
					throw error;
				}
			})();
		}
		return policyRef.current;
	}, []);
	// The microphone shows only once the policy reports a transcription engine.
	// Public template previews have no session: their policy request fails and
	// they stay without a microphone.
	useEffect(() => {
		loadPolicy().catch(() => null);
	}, [loadPolicy]);
	useEffect(() => {
		if (contextFiles.length === 0) {
			return;
		}
		(async () => {
			try {
				await loadPolicy();
			} catch {
				toast.error("Dokumenten-Einstellungen konnten nicht geladen werden.");
			}
		})();
	}, [contextFiles.length, loadPolicy]);
	// Callbacks belong to the case they were created in: what still runs when a new case
	// starts, such as a recording being stopped or a file being read, cannot reach it.
	const commitContextFiles = useCallback(
		(next: UploadedContextFile[]) => {
			if (currentCaseIdRef.current === caseId) {
				contextFilesRef.current = next;
				setContextFiles(next);
			}
		},
		[caseId],
	);
	const updateContextFile = useCallback(
		(id: string, patch: Partial<UploadedContextFile>) =>
			commitContextFiles(
				contextFilesRef.current.map((file) => (file.id === id ? { ...file, ...patch } : file)),
			),
		[commitContextFiles],
	);
	const [textContext, setTextContextState] = useState<InputContextTextContext>({});
	const effectiveMaxRecordings = Math.min(maxRecordings, FILL_INPUT_PAYLOAD_LIMITS.maxAudioFiles);

	const textContextFieldCount = getTextContextFieldCount(textContext);
	const hasTextContext = textContextFieldCount > 0;
	const hasAudioRecordings = audioRecordings.length > 0;
	const hasContextFiles = contextFiles.length > 0;
	const hasPendingOcr = contextFiles.some((file) => file.ocrStatus === "pending");
	const hasAnyContext = hasAudioRecordings || hasTextContext || hasContextFiles;

	const commitAudioRecordings = useCallback(
		(next: AudioRecording[]) => {
			if (currentCaseIdRef.current === caseId) {
				audioRecordingsRef.current = next;
				setAudioRecordingsState(next);
			}
		},
		[caseId],
	);
	const updateAudioRecording = useCallback(
		(id: string, patch: Partial<AudioRecording>) =>
			commitAudioRecordings(
				audioRecordingsRef.current.map((recording) =>
					recording.id === id ? { ...recording, ...patch } : recording,
				),
			),
		[commitAudioRecordings],
	);
	/**
	 * Recorders pass back copies of the list; transcription state is owned here,
	 * so a stale copy must not overwrite a result that arrived meanwhile.
	 */
	const setAudioRecordings = useCallback(
		(next: AudioRecording[]) => {
			const current = new Map(
				audioRecordingsRef.current.map((recording) => [recording.id, recording]),
			);
			commitAudioRecordings(
				next.map((recording) => {
					const known = current.get(recording.id);
					return known
						? {
								...recording,
								transcription: known.transcription,
								transcriptionError: known.transcriptionError,
								transcriptionStatus: known.transcriptionStatus,
							}
						: { ...recording, transcriptionStatus: recording.transcriptionStatus ?? "pending" };
				}),
			);
		},
		[commitAudioRecordings],
	);

	const addAudioFiles = useCallback(
		(files: File[]) => {
			if (!transcriptionConfigured) {
				return false;
			}
			const result = addAudioFilesToValue({
				currentRecordings: audioRecordingsRef.current,
				files,
				maxRecordings: effectiveMaxRecordings,
			});
			if (!result.ok) {
				if (result.message) {
					toast.error(result.message);
				}
				return false;
			}

			setAudioRecordings(result.recordings);
			return true;
		},
		[effectiveMaxRecordings, setAudioRecordings, transcriptionConfigured],
	);

	const runTranscription = useCallback(
		(recording: AudioRecording) => {
			if (transcriptionPromisesRef.current.has(recording.id)) {
				return;
			}
			const live = liveSessionsRef.current.get(recording.id);
			liveSessionsRef.current.delete(recording.id);
			const promise = (async () => {
				try {
					if (live) {
						try {
							updateAudioRecording(recording.id, {
								transcription: await live.finish(),
								transcriptionError: undefined,
								transcriptionStatus: "complete",
							});
							return;
						} catch {
							// The live session failed; transcribe the whole recording instead.
						} finally {
							setLiveText(null);
						}
					}
					const policy = await loadPolicy();
					if (!policy.transcriptionConfigured) {
						updateAudioRecording(recording.id, { transcriptionStatus: "skipped" });
						return;
					}
					const index = audioRecordingsRef.current.findIndex(({ id }) => id === recording.id);
					// Upload the compact browser recording unless the endpoint needs WAV.
					const { result } = await orpc.scribe.transcribeAudio.call({
						audio:
							policy.transcriptionAudioFormat === "wav"
								? await createTranscriptionWav(recording.blob)
								: recording.blob,
						index: Math.max(0, index) + 1,
					});
					updateAudioRecording(recording.id, {
						transcription: result,
						transcriptionError: undefined,
						transcriptionStatus: "complete",
					});
				} catch (error: unknown) {
					updateAudioRecording(recording.id, {
						transcriptionError:
							error instanceof Error ? error.message : "Transkription ist fehlgeschlagen.",
						transcriptionStatus: "error",
					});
				} finally {
					transcriptionPromisesRef.current.delete(recording.id);
				}
			})();
			transcriptionPromisesRef.current.set(recording.id, promise);
		},
		[loadPolicy, updateAudioRecording],
	);

	useEffect(() => {
		for (const recording of audioRecordings) {
			if (recording.transcriptionStatus === "pending") {
				runTranscription(recording);
			}
		}
	}, [audioRecordings, runTranscription]);

	// Recordings live only in this tab's memory, so closing or reloading it would lose them.
	useEffect(() => {
		if (!hasAudioRecordings) {
			return;
		}
		const warnBeforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		window.addEventListener("beforeunload", warnBeforeUnload);
		return () => window.removeEventListener("beforeunload", warnBeforeUnload);
	}, [hasAudioRecordings]);

	/** With a realtime model, a recording streams to it from its first moment. */
	const handleRecordingStart = useCallback((recordingId: string, stream: MediaStream) => {
		const input = transcriptionLiveRef.current;
		setLiveText(input ? "" : null);
		if (input) {
			liveSessionsRef.current.set(
				recordingId,
				startLiveTranscription({ input, onText: setLiveText, stream }),
			);
		}
	}, []);

	const handleRecordingChunk = useCallback((recordingId: string, chunk: Blob) => {
		liveSessionsRef.current.get(recordingId)?.send(chunk);
	}, []);

	const retryAudioTranscription = useCallback(
		(id: string) =>
			updateAudioRecording(id, { transcriptionError: undefined, transcriptionStatus: "pending" }),
		[updateAudioRecording],
	);

	// Safari can invalidate a picked file later, e.g. a temporary Photos copy, so a
	// delayed read fails with "The I/O read operation failed.". Copy the bytes now;
	// OCR, rotation and submission then read the in-memory copy.
	const keepFileReadable = useCallback(
		async (uploaded: UploadedContextFile) => {
			try {
				updateContextFile(uploaded.id, { file: await readFileIntoMemory(uploaded.file) });
			} catch {
				updateContextFile(uploaded.id, {
					ocrError: "Die Datei konnte nicht gelesen werden. Bitte erneut hinzufügen.",
					ocrStatus: "error",
				});
			}
		},
		[updateContextFile],
	);

	const addContextFiles = useCallback(
		(files: File[]) => {
			const result = addContextFilesToValue({
				currentFiles: contextFilesRef.current,
				files,
			});
			if (!result.ok) {
				if (result.message) {
					toast.error(result.message);
				}
				return false;
			}

			const added = result.files.slice(contextFilesRef.current.length);
			commitContextFiles(result.files);
			for (const uploaded of added) {
				void keepFileReadable(uploaded);
			}
			return true;
		},
		[commitContextFiles, keepFileReadable],
	);

	const runOcr = useCallback(
		(uploaded: UploadedContextFile) => {
			if (ocrPromisesRef.current.has(uploaded.id)) {
				return;
			}
			const promise = (async () => {
				try {
					const policy = await loadPolicy();
					if (!policy.ocrConfigured) {
						updateContextFile(uploaded.id, { ocrStatus: "skipped" });
						return;
					}
					const file = await fileToContextFile(uploaded);
					const { result } = await orpc.scribe.extractContextFile.call({ file });
					updateContextFile(uploaded.id, {
						ocrError: undefined,
						ocrResult: result,
						ocrStatus: "complete",
					});
				} catch (error: unknown) {
					updateContextFile(uploaded.id, {
						ocrError: error instanceof Error ? error.message : "OCR ist fehlgeschlagen.",
						ocrStatus: "error",
					});
				} finally {
					ocrPromisesRef.current.delete(uploaded.id);
				}
			})();
			ocrPromisesRef.current.set(uploaded.id, promise);
		},
		[loadPolicy, updateContextFile],
	);

	useEffect(() => {
		for (const file of contextFiles) {
			if (file.ocrStatus === "pending") {
				runOcr(file);
			}
		}
	}, [contextFiles, runOcr]);

	const replaceContextFiles = useCallback(
		(files: UploadedContextFile[]) =>
			commitContextFiles(
				files.map((file) =>
					file.ocrStatus
						? file
						: { ...file, ocrStatus: createUploadedContextFile(file.file).ocrStatus },
				),
			),
		[commitContextFiles],
	);

	const retryContextFileOcr = useCallback(
		(id: string) => updateContextFile(id, { ocrError: undefined, ocrStatus: "pending" }),
		[updateContextFile],
	);

	const rotateContextFile = useCallback(
		async (id: string, turn: 0 | 90 | 180 | 270) => {
			const current = contextFilesRef.current.find((file) => file.id === id);
			if (!current) {
				return null;
			}
			try {
				// A new id keeps a still-running OCR request for the old orientation from
				// overwriting the rotated file's result.
				const rotated = {
					...createUploadedContextFile(await rotateImageFile(current.file, turn)),
					ocrStatus: "pending" as const,
				};
				commitContextFiles(
					contextFilesRef.current.map((file) => (file.id === id ? rotated : file)),
				);
				return rotated;
			} catch (error: unknown) {
				toast.error(
					error instanceof Error ? error.message : "Das Bild konnte nicht gedreht werden.",
				);
				return null;
			}
		},
		[commitContextFiles],
	);

	const setTextContext = useCallback((nextTextContext: InputContextTextContext) => {
		if (
			getTextContextCharacterCount(nextTextContext) >
			FILL_INPUT_PAYLOAD_LIMITS.maxTextContextCharacters
		) {
			toast.error(
				`Textkontext ist zu lang. Maximal ${FILL_INPUT_PAYLOAD_LIMITS.maxTextContextCharacters.toLocaleString("de-DE")} Zeichen möglich.`,
			);
			return;
		}

		setTextContextState(nextTextContext);
	}, []);

	const setContextFileOcrResults = useCallback(
		(results: OcrResult[], fileIds?: (string | undefined)[]) =>
			commitContextFiles(
				contextFilesRef.current.map((contextFile, index) => {
					const result = results[fileIds ? fileIds.indexOf(contextFile.id) : index];
					return result
						? { ...contextFile, ocrResult: result, ocrStatus: "complete" }
						: contextFile;
				}),
			),
		[commitContextFiles],
	);

	// The state owns the recordings' object URLs: they outlive the audio panel, which
	// unmounts on every page change, and end with the state or a new case.
	useEffect(
		() => () => {
			for (const recording of audioRecordingsRef.current) {
				URL.revokeObjectURL(recording.url);
			}
			for (const live of liveSessionsRef.current.values()) {
				live.close();
			}
		},
		[],
	);

	const clear = useCallback(() => {
		for (const recording of audioRecordingsRef.current) {
			URL.revokeObjectURL(recording.url);
		}
		for (const live of liveSessionsRef.current.values()) {
			live.close();
		}
		liveSessionsRef.current.clear();
		setLiveText(null);
		commitAudioRecordings([]);
		commitContextFiles([]);
		setTextContextState({});
		currentCaseIdRef.current += 1;
		setCaseId(currentCaseIdRef.current);
	}, [commitAudioRecordings, commitContextFiles]);

	/** Waits for dictation transcripts; generation then receives text instead of audio. */
	const prepareTranscriptSubmission = useCallback(async (): Promise<InputContextAudioInput[]> => {
		await Promise.all(transcriptionPromisesRef.current.values());
		// A submit can happen before the recording effect has started its requests.
		for (const recording of audioRecordingsRef.current) {
			if (
				recording.transcriptionStatus !== "error" &&
				(recording.transcriptionStatus !== "complete" || !recording.transcription)
			) {
				updateAudioRecording(recording.id, { transcriptionStatus: "pending" });
				runTranscription(recording);
			}
		}
		await Promise.all(transcriptionPromisesRef.current.values());
		return audioRecordingsRef.current
			.map((recording, index) => {
				if (recording.transcriptionStatus !== "complete" || !recording.transcription) {
					throw new Error(
						`Die Transkription von Aufnahme ${index + 1} ist nicht abgeschlossen. Bitte erneut versuchen.`,
					);
				}
				return {
					id: recording.id,
					kind: "transcript" as const,
					name: getTranscriptName(index),
					text: formatTranscriptText(recording.transcription),
				};
			})
			.filter(({ text }) => text);
	}, [runTranscription, updateAudioRecording]);

	const prepareSubmission = useCallback(async (): Promise<InputContextSubmission> => {
		// Freeze membership before any await. Files added during preparation belong
		// to the next submission, not to this submission's OCR or citation snapshot.
		let submissionFiles = [...contextFilesRef.current];
		const policy: DocumentInputPolicy | undefined =
			submissionFiles.length > 0 || audioRecordingsRef.current.length > 0
				? await loadPolicy(true)
				: undefined;
		if (policy && submissionFiles.length > 0) {
			submissionFiles = await Promise.all(
				submissionFiles.map(async (file) => {
					if (!file.viewRotation) {
						return file;
					}
					// Use the same byte conversion and fresh identity as explicit OCR.
					const rotated = await rotateContextFile(file.id, file.viewRotation);
					if (!rotated) {
						throw new Error(`Das Bild „${file.file.name}“ konnte nicht gedreht werden.`);
					}
					return rotated;
				}),
			);
			if (policy.ocrConfigured) {
				// Submission accepts the current image orientation. Start every missing
				// result before waiting; runOcr reuses requests already in flight.
				for (const snapshot of submissionFiles) {
					const file =
						contextFilesRef.current.find((current) => current.id === snapshot.id) ?? snapshot;
					if (file.ocrStatus !== "error" && (file.ocrStatus !== "complete" || !file.ocrResult)) {
						updateContextFile(file.id, { ocrStatus: "pending" });
						runOcr(file);
					}
				}
				await Promise.all(submissionFiles.map((file) => ocrPromisesRef.current.get(file.id)));
			} else if (!(agent ? policy.agentSupportsDocuments : policy.supportsDocuments)) {
				throw new Error(
					"Bitte ein Dokumenten-Modell oder ein Vision-fähiges Modell konfigurieren.",
				);
			}
		}
		const latestContextFiles = submissionFiles.map(
			(file) => contextFilesRef.current.find((current) => current.id === file.id) ?? file,
		);
		// Drafting requests carry only the audio plugin's transcripts, never recordings.
		// Without an engine the microphone is hidden; this covers one removed since.
		if (audioRecordingsRef.current.length > 0 && !policy?.transcriptionConfigured) {
			throw new Error(
				"Aufnahmen können nicht transkribiert werden. Bitte ein Spracherkennungsmodell oder ein audiofähiges Standardmodell konfigurieren.",
			);
		}
		const audioFiles = await prepareTranscriptSubmission();

		const submittedContextFiles: InputContextFile[] = policy?.ocrConfigured
			? latestContextFiles.map((file) => {
					if (file.ocrStatus !== "complete" || !file.ocrResult) {
						throw new Error(
							`OCR für „${file.file.name}“ ist nicht abgeschlossen. Bitte erneut versuchen.`,
						);
					}
					return {
						id: file.id,
						kind: "ocr" as const,
						name: file.file.name,
						ocrResult: file.ocrResult,
					};
				})
			: await Promise.all(latestContextFiles.map(fileToContextFile));

		return {
			audioFiles,
			contextFiles: submittedContextFiles,
			preparedContextFiles: latestContextFiles,
			textContext: toSubmittedTextContext(textContext),
		};
	}, [
		agent,
		loadPolicy,
		prepareTranscriptSubmission,
		rotateContextFile,
		runOcr,
		textContext,
		updateContextFile,
	]);

	return {
		addAudioFiles,
		addContextFiles,
		audioAvailable: transcriptionConfigured || hasAudioRecordings,
		audioRecordings,
		caseId,
		clear,
		contextFiles,
		effectiveMaxRecordings,
		hasAnyContext,
		hasAudioRecordings,
		hasContextFiles,
		hasPendingOcr,
		hasTextContext,
		handleRecordingChunk,
		handleRecordingStart,
		liveText,
		ocrConfigured,
		prepareSubmission,
		retryAudioTranscription,
		retryContextFileOcr,
		rotateContextFile,
		setAudioRecordings,
		setContextFileOcrResults,
		setContextFiles: replaceContextFiles,
		setTextContext,
		textContext,
		transcriptionConfigured,
	};
};
