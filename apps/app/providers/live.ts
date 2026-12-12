import type { LiveSession, LiveStream, LiveStreamOptions } from "@/plugins/audio/live/socket";

import { openCortiStream } from "./corti/live";

/**
 * Browser side of service providers with live dictation, by session protocol.
 * Kept apart from `index.ts` so client bundles never load server adapters.
 */
export const SERVICE_LIVE_STREAMS: Record<
	string,
	(session: LiveSession, options?: LiveStreamOptions) => LiveStream
> = {
	corti: (session, options) => openCortiStream(session.websocketUrl, options),
};
