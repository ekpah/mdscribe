import { ORPCError } from "@orpc/server";
import { z } from "zod";

import { FILL_INPUT_PAYLOAD_LIMITS, formatPayloadBytes } from "@/lib/input-fill-limits";
import { USER_MESSAGES } from "@/lib/user-messages";
import { authed } from "@/orpc";
import { scribeEntitlementsMiddleware } from "@/orpc/middlewares/entitlements";
import { enforceScribeUsageLimit } from "@/orpc/scribe/handlers/usage-limit";
import { resolveTranscriptionSelection } from "@/orpc/scribe/providers";
import {
	transcribeAudioFilesWithPrompt,
	transcribeAudioRecording,
} from "@/plugins/audio/server/transcribe";
import type { TranscriptionResult } from "@/plugins/audio/transcription-types";

/**
 * Transcribes one recording right after dictation with the speech-to-text
 * slot. Returns text plus timing and speakers when the endpoint provides them;
 * the client keeps timing for citation playback and later submits only the
 * finished text for generation.
 *
 * The recording arrives as a multipart file, not base64 JSON, so long
 * dictations stay within memory and request limits.
 */
export const transcribeAudioHandler = authed
	.use(scribeEntitlementsMiddleware)
	.input(
		z.object({
			/** The browser recording, or its WAV copy when the policy asks for WAV. */
			audio: z.instanceof(Blob),
			/** One-based position, only used for the provider filename. */
			index: z.number().int().min(1).max(FILL_INPUT_PAYLOAD_LIMITS.maxAudioFiles).optional(),
		}),
	)
	.handler(async ({ input, context }): Promise<{ result: TranscriptionResult }> => {
		if (input.audio.size === 0) {
			throw new ORPCError("BAD_REQUEST", { message: "Die Aufnahme enthält keine Audiodaten." });
		}
		if (input.audio.size > FILL_INPUT_PAYLOAD_LIMITS.maxTranscriptionAudioBytes) {
			throw new ORPCError("BAD_REQUEST", {
				message: `Die Aufnahme ist zu groß. Maximal ${formatPayloadBytes(FILL_INPUT_PAYLOAD_LIMITS.maxTranscriptionAudioBytes)} pro Aufnahme.`,
			});
		}
		const transcription = await resolveTranscriptionSelection(
			context.db,
			context.session.user.id,
		).catch(() => null);
		if (!transcription) {
			throw new ORPCError("BAD_REQUEST", { message: USER_MESSAGES.audioNotSupported });
		}
		const { entitlements } = await enforceScribeUsageLimit({
			db: context.db,
			entitlements: context.entitlements.scribe,
			isQuotaExempt: transcription.selection.model.credentialSource === "user_byok",
			session: context.session,
		});
		const options = {
			db: context.db,
			resolvedModel: transcription.selection.model,
			userId: context.session.user.id,
			zdr: entitlements.hasActiveSubscription,
		};
		const audio = {
			data: Buffer.from(await input.audio.arrayBuffer()),
			mimeType: input.audio.type || "audio/webm",
		};
		try {
			if (transcription.strategy === "multimodal") {
				const [text = ""] = await transcribeAudioFilesWithPrompt({
					...options,
					audioFiles: [{ data: audio.data.toString("base64"), mimeType: audio.mimeType }],
				});
				return { result: { backend: "llm", text } };
			}
			return {
				result: await transcribeAudioRecording({
					...options,
					audio,
					index: (input.index ?? 1) - 1,
				}),
			};
		} catch (error: unknown) {
			const details = error instanceof Error ? error.message : USER_MESSAGES.unknownError;
			throw new ORPCError("BAD_REQUEST", {
				message: `Die Aufnahme konnte nicht transkribiert werden. (${details})`,
			});
		}
	});
