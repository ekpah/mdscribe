import { SERVICE_LIVE_STREAMS } from "@/providers/live";

import { openMistralStream } from "./mistral";
import type { LiveSession, LiveStream, LiveStreamOptions } from "./socket";

export { PCM16_SAMPLE_RATE } from "./socket";
export type { LiveSession, LiveStream, LiveStreamInput, LiveStreamOptions } from "./socket";

/**
 * Connects to a live session in the provider's own protocol. Runs unchanged
 * in the browser while recording and on the server for whole recordings.
 */
export const openLiveStream = (session: LiveSession, options?: LiveStreamOptions): LiveStream => {
	if (session.protocol === "mistral") {
		return openMistralStream(session.websocketUrl, session.token ?? "", options);
	}
	const open = SERVICE_LIVE_STREAMS[session.protocol];
	if (!open) {
		throw new Error("Live-Transkription wird für diesen Dienst nicht unterstützt.");
	}
	return open(session, options);
};
