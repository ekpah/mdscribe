"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useSession } from "@/lib/auth-client";
import {
	deleteDraft,
	deleteItemBlobs,
	isInputContextStoreAvailable,
	loadBlob,
	loadDraft,
	purgeDrafts,
	saveBlobPart,
	saveDraft,
} from "@/lib/input-context-store";
import type { StoredContextFile, StoredRecording } from "@/lib/input-context-store";
import type { RecordingInProgress } from "@/plugins/audio/ui";

import type { AudioRecording, UploadedContextFile } from "./types";

interface LiveRecording extends RecordingInProgress {
	startedAt: number;
}

interface RestoredContext {
	files: UploadedContextFile[];
	recordings: AudioRecording[];
}

const toStoredRecording = (recording: AudioRecording): StoredRecording => ({
	complete: true,
	duration: recording.duration,
	id: recording.id,
	mimeType: recording.mimeType,
	sourceDeviceLabel: recording.sourceDeviceLabel,
	...(recording.transcription ? { transcription: recording.transcription } : {}),
	...(recording.transcriptionStatus ? { transcriptionStatus: recording.transcriptionStatus } : {}),
});

const toStoredFile = ({
	file,
	id,
	ocrResult,
	ocrStatus,
}: UploadedContextFile): StoredContextFile => ({
	id,
	lastModified: file.lastModified,
	mimeType: file.type,
	name: file.name,
	...(ocrResult ? { ocrResult } : {}),
	...(ocrStatus ? { ocrStatus } : {}),
});

const restoreRecording = async (
	userId: string,
	scope: string,
	stored: StoredRecording,
): Promise<AudioRecording | null> => {
	const blob = await loadBlob(userId, scope, stored.id, stored.mimeType);
	if (!blob) {
		return null;
	}
	return {
		blob,
		duration: stored.duration,
		id: stored.id,
		mimeType: stored.mimeType,
		sourceDeviceLabel: stored.complete
			? stored.sourceDeviceLabel
			: `${stored.sourceDeviceLabel} · unterbrochen, wiederhergestellt`,
		// Only finished transcripts are reused; anything else transcribes again.
		...(stored.transcription && stored.transcriptionStatus === "complete"
			? { transcription: stored.transcription, transcriptionStatus: "complete" as const }
			: {}),
		url: URL.createObjectURL(blob),
	};
};

const restoreFile = async (
	userId: string,
	scope: string,
	stored: StoredContextFile,
): Promise<UploadedContextFile | null> => {
	const blob = await loadBlob(userId, scope, stored.id, stored.mimeType);
	if (!blob) {
		return null;
	}
	return {
		file: new File([blob], stored.name, {
			lastModified: stored.lastModified,
			type: stored.mimeType,
		}),
		id: stored.id,
		...(stored.ocrResult ? { ocrResult: stored.ocrResult } : {}),
		// An interrupted OCR request simply runs again.
		...(stored.ocrStatus ? { ocrStatus: stored.ocrStatus } : {}),
	};
};

const describeRestored = ({ files, recordings }: RestoredContext) =>
	[
		recordings.length > 0
			? `${recordings.length} Aufnahme${recordings.length === 1 ? "" : "n"}`
			: "",
		files.length > 0 ? `${files.length} Datei${files.length === 1 ? "" : "en"}` : "",
	]
		.filter(Boolean)
		.join(" und ");

/**
 * Keeps an input context's recordings, transcripts, files and OCR results in
 * IndexedDB on this device, restores them after a reload or crash, and stores
 * recording chunks while dictation is still running.
 *
 * Deletion: removing an item deletes it; sign-out deletes everything; drafts
 * untouched for 24 hours and other users' drafts are purged when a scoped
 * context mounts. See `lib/input-context-store.ts`.
 */
export const useInputContextPersistence = ({
	audioRecordings,
	contextFiles,
	onRestore,
	scope,
}: {
	audioRecordings: AudioRecording[];
	contextFiles: UploadedContextFile[];
	onRestore: (restored: RestoredContext) => void;
	/** Stable per screen, for example the scribe chat ID; undefined disables storage. */
	scope?: string;
}) => {
	const { data: session } = useSession();
	const userId = session?.user?.id;
	const enabled = Boolean(scope && userId && isInputContextStoreAvailable());
	// The restored draft key; mirroring starts only once it matches the current one.
	const [readyKey, setReadyKey] = useState<string | null>(null);
	const draftKey = enabled ? `${userId}:${scope}` : null;
	const ready = draftKey !== null && readyKey === draftKey;
	const storedIdsRef = useRef(new Set<string>());
	const liveRecordingsRef = useRef(new Map<string, LiveRecording>());
	const audioRecordingsRef = useRef(audioRecordings);
	const contextFilesRef = useRef(contextFiles);
	audioRecordingsRef.current = audioRecordings;
	contextFilesRef.current = contextFiles;
	const onRestoreRef = useRef(onRestore);
	onRestoreRef.current = onRestore;
	// Writes run strictly in order so a delete never overtakes the save it follows.
	const queueRef = useRef<Promise<void>>(Promise.resolve());
	const warnedRef = useRef(false);

	const enqueue = useCallback((task: () => Promise<unknown>) => {
		const previous = queueRef.current;
		const run = async () => {
			await previous;
			try {
				await task();
			} catch (error: unknown) {
				console.error("Input context storage failed:", error);
				if (!warnedRef.current) {
					warnedRef.current = true;
					toast.error(
						"Aufnahmen und Dateien konnten nicht lokal gesichert werden. Bitte die Seite geöffnet lassen.",
					);
				}
			}
		};
		queueRef.current = run();
	}, []);

	const writeDraft = useCallback(() => {
		if (!(enabled && scope && userId)) {
			return;
		}
		const now = Date.now();
		const finishedIds = new Set(audioRecordingsRef.current.map(({ id }) => id));
		const live = [...liveRecordingsRef.current.values()]
			.filter(({ id }) => !finishedIds.has(id))
			.map(({ id, mimeType, sourceDeviceLabel, startedAt }): StoredRecording => ({
				complete: false,
				duration: (now - startedAt) / 1000,
				id,
				mimeType,
				sourceDeviceLabel,
			}));
		const recordings = [...audioRecordingsRef.current.map(toStoredRecording), ...live];
		const files = contextFilesRef.current.map(toStoredFile);
		enqueue(() =>
			recordings.length + files.length > 0
				? saveDraft(userId, scope, { files, recordings, updatedAt: now })
				: deleteDraft(userId, scope),
		);
	}, [enabled, enqueue, scope, userId]);

	// Restore once per user and screen; until then nothing is written.
	useEffect(() => {
		storedIdsRef.current = new Set();
		if (!(enabled && scope && userId)) {
			return;
		}
		let cancelled = false;
		(async () => {
			try {
				// Without this, browsers may evict IndexedDB under storage pressure.
				void navigator.storage?.persist?.();
				await purgeDrafts({ keepUserId: userId });
				const draft = await loadDraft(userId, scope);
				const [recordings, files] = await Promise.all([
					Promise.all(
						(draft?.recordings ?? []).map((stored) => restoreRecording(userId, scope, stored)),
					),
					Promise.all((draft?.files ?? []).map((stored) => restoreFile(userId, scope, stored))),
				]);
				if (cancelled) {
					return;
				}
				const restored = {
					files: files.filter((file) => file !== null),
					recordings: recordings.filter((recording) => recording !== null),
				};
				for (const { id } of [...restored.files, ...restored.recordings]) {
					storedIdsRef.current.add(id);
				}
				if (restored.files.length + restored.recordings.length > 0) {
					onRestoreRef.current(restored);
					toast.success(
						`Aus der letzten Sitzung wiederhergestellt: ${describeRestored(restored)}.`,
					);
				}
			} catch (error: unknown) {
				console.error("Input context restore failed:", error);
			} finally {
				if (!cancelled) {
					setReadyKey(`${userId}:${scope}`);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [enabled, scope, userId]);

	// Mirror the current items: store new blobs, delete removed ones, save metadata.
	useEffect(() => {
		if (!(ready && scope && userId)) {
			return;
		}
		const current = new Map<string, Blob>([
			...audioRecordings.map(({ blob, id }): [string, Blob] => [id, blob]),
			...contextFiles.map(({ file, id }): [string, Blob] => [id, file]),
		]);
		for (const id of audioRecordings.map((recording) => recording.id)) {
			liveRecordingsRef.current.delete(id);
		}
		for (const [id, blob] of current) {
			if (!storedIdsRef.current.has(id)) {
				storedIdsRef.current.add(id);
				enqueue(() => saveBlobPart(userId, scope, id, 0, blob));
			}
		}
		for (const id of storedIdsRef.current) {
			if (!(current.has(id) || liveRecordingsRef.current.has(id))) {
				storedIdsRef.current.delete(id);
				enqueue(() => deleteItemBlobs(userId, scope, id));
			}
		}
		writeDraft();
	}, [audioRecordings, contextFiles, enqueue, ready, scope, userId, writeDraft]);

	/** Stores a chunk of a running recording so a crash keeps everything up to it. */
	const persistRecordingChunk = useCallback(
		(recording: RecordingInProgress, sequence: number, chunk: Blob) => {
			if (!(enabled && scope && userId)) {
				return;
			}
			if (!liveRecordingsRef.current.has(recording.id)) {
				liveRecordingsRef.current.set(recording.id, { ...recording, startedAt: Date.now() });
			}
			storedIdsRef.current.add(recording.id);
			enqueue(() => saveBlobPart(userId, scope, recording.id, sequence, chunk));
			writeDraft();
		},
		[enabled, enqueue, scope, userId, writeDraft],
	);

	return { persistRecordingChunk };
};
