import { openCortiStream } from "./corti";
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
		return openMistralStream(session.websocketUrl, session.token, options);
	}
	return openCortiStream(session.websocketUrl, options);
};
