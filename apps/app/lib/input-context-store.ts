/* oxlint-disable promise/avoid-new -- IndexedDB is event-based; requests are wrapped once here. */
import type { OcrResult } from "@/lib/ocr-types";
import type { TranscriptionResult } from "@/plugins/audio/ui";

/**
 * Device-local drafts of dictation and document context, so a reload, crash
 * or closed tab never loses a recording, transcript or OCR result.
 *
 * Retention: an item is deleted when the user removes it, every draft is
 * deleted on sign-out, and drafts untouched for `INPUT_CONTEXT_RETENTION_MS`
 * are purged on the next app start. Nothing here is sent to the server.
 */
export const INPUT_CONTEXT_RETENTION_MS = 24 * 60 * 60 * 1000;

const DB_NAME = "mdscribe-input-context";
const DB_VERSION = 1;
const DRAFTS = "drafts";
const BLOBS = "blobs";
// Separates key parts; never part of user IDs, scopes or generated item IDs.
const SEPARATOR = "\u0000";

export interface StoredRecording {
	/** False while recording; chunks are already stored and recoverable. */
	complete: boolean;
	duration: number;
	id: string;
	mimeType: string;
	sourceDeviceLabel: string;
	transcription?: TranscriptionResult;
	transcriptionStatus?: "complete" | "error" | "pending" | "skipped";
}

export interface StoredContextFile {
	id: string;
	lastModified: number;
	mimeType: string;
	name: string;
	ocrResult?: OcrResult;
	ocrStatus?: "awaiting-alignment" | "complete" | "error" | "pending" | "skipped";
}

export interface InputContextDraft {
	files: StoredContextFile[];
	recordings: StoredRecording[];
	updatedAt: number;
}

interface DraftRecord extends InputContextDraft {
	key: string;
	userId: string;
}

const getDraftKey = (userId: string, scope: string) => `${userId}${SEPARATOR}${scope}`;

const getBlobKey = (draftKey: string, itemId: string, sequence: number) =>
	// Zero-padded so chunks sort in recording order.
	`${draftKey}${SEPARATOR}${itemId}${SEPARATOR}${sequence.toString().padStart(8, "0")}`;

/** All keys that start with `prefix` (the separator sorts below every other character). */
const prefixRange = (prefix: string) =>
	IDBKeyRange.bound(`${prefix}${SEPARATOR}`, `${prefix}${SEPARATOR}￿`);

const requestToPromise = <T>(request: IDBRequest<T>) =>
	new Promise<T>((resolve, reject) => {
		request.addEventListener("success", () => resolve(request.result));
		request.addEventListener("error", () => reject(request.error));
	});

let databasePromise: Promise<IDBDatabase> | null = null;

const openDatabase = () => {
	databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.addEventListener("upgradeneeded", () => {
			request.result.createObjectStore(DRAFTS, { keyPath: "key" });
			request.result.createObjectStore(BLOBS);
		});
		request.addEventListener("success", () => resolve(request.result));
		request.addEventListener("error", () => {
			databasePromise = null;
			reject(request.error);
		});
	});
	return databasePromise;
};

/** Runs one transaction and resolves when it commits, not when requests succeed. */
const transact = async <T>(
	stores: string[],
	run: (transaction: IDBTransaction) => Promise<T> | T,
): Promise<T> => {
	const database = await openDatabase();
	const transaction = database.transaction(stores, "readwrite");
	const done = new Promise<void>((resolve, reject) => {
		transaction.addEventListener("complete", () => resolve());
		transaction.addEventListener("abort", () => reject(transaction.error));
		transaction.addEventListener("error", () => reject(transaction.error));
	});
	const result = await run(transaction);
	await done;
	return result;
};

export const isInputContextStoreAvailable = () => typeof indexedDB !== "undefined";

export const saveDraft = (userId: string, scope: string, draft: InputContextDraft) => {
	const record: DraftRecord = { ...draft, key: getDraftKey(userId, scope), userId };
	return transact([DRAFTS], (transaction) => {
		transaction.objectStore(DRAFTS).put(record);
	});
};

export const loadDraft = async (userId: string, scope: string) => {
	const record = await transact([DRAFTS], (transaction) =>
		requestToPromise<DraftRecord | undefined>(
			transaction.objectStore(DRAFTS).get(getDraftKey(userId, scope)),
		),
	);
	if (!record) {
		return null;
	}
	const { key: _key, userId: _userId, ...draft } = record;
	return draft;
};

/** Stores one blob part; recordings append chunks while they are captured. */
export const saveBlobPart = (
	userId: string,
	scope: string,
	itemId: string,
	sequence: number,
	blob: Blob,
) =>
	transact([BLOBS], (transaction) => {
		transaction
			.objectStore(BLOBS)
			.put(blob, getBlobKey(getDraftKey(userId, scope), itemId, sequence));
	});

/** Concatenates an item's stored parts in order; null when nothing is stored. */
export const loadBlob = async (userId: string, scope: string, itemId: string, type: string) => {
	const parts = await transact([BLOBS], (transaction) =>
		requestToPromise<Blob[]>(
			transaction
				.objectStore(BLOBS)
				.getAll(prefixRange(`${getDraftKey(userId, scope)}${SEPARATOR}${itemId}`)),
		),
	);
	return parts.length > 0 ? new Blob(parts, { type }) : null;
};

export const deleteItemBlobs = (userId: string, scope: string, itemId: string) =>
	transact([BLOBS], (transaction) => {
		transaction
			.objectStore(BLOBS)
			.delete(prefixRange(`${getDraftKey(userId, scope)}${SEPARATOR}${itemId}`));
	});

const deleteDraftRecords = (transaction: IDBTransaction, keys: string[]) => {
	for (const key of keys) {
		transaction.objectStore(DRAFTS).delete(key);
		transaction.objectStore(BLOBS).delete(prefixRange(key));
	}
};

export const deleteDraft = (userId: string, scope: string) =>
	transact([DRAFTS, BLOBS], (transaction) =>
		deleteDraftRecords(transaction, [getDraftKey(userId, scope)]),
	);

/** Deletes drafts untouched for the retention period, and every other user's drafts. */
export const purgeDrafts = ({
	keepUserId,
	now = Date.now(),
}: {
	keepUserId?: string;
	now?: number;
} = {}) =>
	transact([DRAFTS, BLOBS], async (transaction) => {
		const drafts = await requestToPromise<DraftRecord[]>(transaction.objectStore(DRAFTS).getAll());
		const expired = drafts.filter(
			(draft) => draft.userId !== keepUserId || now - draft.updatedAt > INPUT_CONTEXT_RETENTION_MS,
		);
		deleteDraftRecords(
			transaction,
			expired.map(({ key }) => key),
		);
		return expired.length;
	});

/** Sign-out: nothing of a session may remain on a shared workstation. */
export const clearAllDrafts = () =>
	transact([DRAFTS, BLOBS], (transaction) => {
		transaction.objectStore(DRAFTS).clear();
		transaction.objectStore(BLOBS).clear();
	});

/** Sign-out must not fail because local storage is unavailable or blocked. */
export const clearAllDraftsOnSignOut = async () => {
	if (!isInputContextStoreAvailable()) {
		return;
	}
	try {
		await clearAllDrafts();
	} catch (error: unknown) {
		console.error("Clearing local input context failed:", error);
	}
};
