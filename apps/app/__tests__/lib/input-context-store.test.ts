import "fake-indexeddb/auto";
import { beforeEach, expect, test } from "bun:test";

import {
	clearAllDrafts,
	deleteDraft,
	deleteItemBlobs,
	INPUT_CONTEXT_RETENTION_MS,
	loadBlob,
	loadDraft,
	purgeDrafts,
	saveBlobPart,
	saveDraft,
} from "@/lib/input-context-store";

const recording = {
	complete: false,
	duration: 4,
	id: "audio-1",
	mimeType: "audio/webm",
	sourceDeviceLabel: "Mikrofon",
};

const blobText = async (blob: Blob | null) => (blob ? await blob.text() : null);

beforeEach(async () => {
	await clearAllDrafts();
});

test("an interrupted recording is restored from its chunks in order", async () => {
	// Chunks may arrive out of order when writes interleave; keys keep them sorted.
	await saveBlobPart("user", "scribe-er", "audio-1", 1, new Blob(["-zwei"]));
	await saveBlobPart("user", "scribe-er", "audio-1", 0, new Blob(["eins"]));
	await saveBlobPart("user", "scribe-er", "audio-1", 10, new Blob(["-elf"]));
	await saveDraft("user", "scribe-er", {
		files: [],
		recordings: [recording],
		updatedAt: Date.now(),
	});

	expect(await loadDraft("user", "scribe-er")).toMatchObject({ recordings: [recording] });
	const restored = await loadBlob("user", "scribe-er", "audio-1", "audio/webm");
	expect(restored?.type).toBe("audio/webm");
	expect(await blobText(restored)).toBe("eins-zwei-elf");
});

test("drafts are separated by user and screen", async () => {
	await saveBlobPart("user", "scribe-er", "audio-1", 0, new Blob(["er"]));
	await saveBlobPart("user", "scribe-icu", "audio-1", 0, new Blob(["icu"]));
	await saveBlobPart("other", "scribe-er", "audio-1", 0, new Blob(["fremd"]));
	expect(await blobText(await loadBlob("user", "scribe-er", "audio-1", ""))).toBe("er");
	expect(await blobText(await loadBlob("user", "scribe-icu", "audio-1", ""))).toBe("icu");
	expect(await loadDraft("user", "scribe-ambulant")).toBeNull();
});

test("removing an item deletes only its blobs", async () => {
	await saveBlobPart("user", "scribe-er", "audio-1", 0, new Blob(["a"]));
	await saveBlobPart("user", "scribe-er", "audio-10", 0, new Blob(["b"]));
	await deleteItemBlobs("user", "scribe-er", "audio-1");
	expect(await loadBlob("user", "scribe-er", "audio-1", "")).toBeNull();
	// "audio-1" must not match "audio-10" as a prefix.
	expect(await blobText(await loadBlob("user", "scribe-er", "audio-10", ""))).toBe("b");

	await deleteDraft("user", "scribe-er");
	expect(await loadBlob("user", "scribe-er", "audio-10", "")).toBeNull();
});

test("drafts expire after the retention period and other users' drafts are purged", async () => {
	const now = Date.now();
	const draft = { files: [], recordings: [recording] };
	await saveDraft("user", "fresh", { ...draft, updatedAt: now - 60_000 });
	await saveDraft("user", "stale", { ...draft, updatedAt: now - INPUT_CONTEXT_RETENTION_MS - 1 });
	await saveDraft("previous-user", "fresh", { ...draft, updatedAt: now });
	await saveBlobPart("user", "stale", "audio-1", 0, new Blob(["alt"]));

	expect(await purgeDrafts({ keepUserId: "user", now })).toBe(2);
	expect(await loadDraft("user", "fresh")).not.toBeNull();
	expect(await loadDraft("user", "stale")).toBeNull();
	expect(await loadBlob("user", "stale", "audio-1", "")).toBeNull();
	expect(await loadDraft("previous-user", "fresh")).toBeNull();
});

test("sign-out clears every draft and blob", async () => {
	await saveDraft("user", "scribe-er", {
		files: [],
		recordings: [recording],
		updatedAt: Date.now(),
	});
	await saveBlobPart("user", "scribe-er", "audio-1", 0, new Blob(["a"]));
	await clearAllDrafts();
	expect(await loadDraft("user", "scribe-er")).toBeNull();
	expect(await loadBlob("user", "scribe-er", "audio-1", "")).toBeNull();
});
