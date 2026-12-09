import { ORPCError } from "@orpc/server";
import { aiDefaults, aiModel, aiProvider, eq } from "@repo/database";
import { z } from "zod";

import { FILL_INPUT_PAYLOAD_LIMITS, getBase64DecodedByteLength } from "@/lib/input-fill-limits";
import { authed } from "@/orpc";
import { scribeEntitlementsMiddleware } from "@/orpc/middlewares/entitlements";
import { extractContextFiles } from "@/orpc/scribe/handlers/context-file-input";
import { enforceScribeUsageLimit } from "@/orpc/scribe/handlers/usage-limit";
import { resolveOcrSelection } from "@/orpc/scribe/providers";
import { getLiveTranscriptionInput, getTranscriptionAudioFormat } from "@/plugins/audio/server";

const isSupported = (mimeType: string) =>
	mimeType === "application/pdf" || mimeType.startsWith("image/");

export const contextFileUploadSchema = z.object({
	data: z.string().max(Math.ceil((FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes * 4) / 3) + 1024),
	mimeType: z.string(),
	name: z.string().max(1024),
	size: z.number().nonnegative(),
});

export const documentInputPolicyHandler = authed.handler(async ({ context }) => {
	const [defaults] = await context.db
		.select({
			agentSupportsDocuments: aiDefaults.defaultAgentSupportsDocuments,
			ocrModelId: aiDefaults.defaultFileImageModelId,
			speechToTextMode: aiDefaults.defaultSpeechToTextMode,
			speechToTextBaseUrl: aiProvider.baseUrl,
			speechToTextModelId: aiModel.modelId,
			speechToTextProtocol: aiProvider.protocol,
			standardSupportsAgent: aiDefaults.defaultStandardSupportsAgent,
			standardSupportsAudio: aiDefaults.defaultStandardSupportsAudio,
			supportsDocuments: aiDefaults.defaultStandardSupportsDocuments,
		})
		.from(aiDefaults)
		.leftJoin(aiModel, eq(aiModel.id, aiDefaults.defaultSpeechToTextModelId))
		.leftJoin(aiProvider, eq(aiProvider.id, aiModel.providerId))
		.where(eq(aiDefaults.id, "global"));
	const supportsDocuments = defaults?.supportsDocuments ?? false;
	// Without the slot, an audio-capable standard model transcribes as a prompted chat model on WAV.
	let transcriptionAudioFormat: "original" | "wav" | null = defaults?.standardSupportsAudio
		? "wav"
		: null;
	if (defaults?.speechToTextModelId && defaults.speechToTextProtocol) {
		transcriptionAudioFormat = getTranscriptionAudioFormat({
			modelId: defaults.speechToTextModelId,
			protocol: defaults.speechToTextProtocol,
			strategy: defaults.speechToTextMode === "multimodal" ? "multimodal" : "direct",
		});
	}
	return {
		// Mirrors resolveAgentGenerationStrategy: the agent uses the standard model when it covers agents.
		agentSupportsDocuments: defaults?.standardSupportsAgent
			? supportsDocuments
			: (defaults?.agentSupportsDocuments ?? false),
		ocrConfigured: Boolean(defaults?.ocrModelId),
		supportsDocuments,
		// Which recording to upload when transcribing right after dictation; null without an engine.
		transcriptionAudioFormat,
		transcriptionConfigured: Boolean(
			defaults?.speechToTextModelId || defaults?.standardSupportsAudio,
		),
		// Realtime models stream while dictating, in this format; null transcribes on stop.
		transcriptionLive:
			defaults?.speechToTextModelId && defaults.speechToTextProtocol
				? getLiveTranscriptionInput({
						baseUrl: defaults.speechToTextBaseUrl,
						modelId: defaults.speechToTextModelId,
						protocol: defaults.speechToTextProtocol,
					})
				: null,
	};
});

export const extractContextFileHandler = authed
	.use(scribeEntitlementsMiddleware)
	.input(z.object({ file: contextFileUploadSchema }))
	.handler(async ({ input, context }) => {
		const bytes = getBase64DecodedByteLength(input.file.data);
		if (!isSupported(input.file.mimeType) || bytes === 0) {
			throw new ORPCError("BAD_REQUEST", {
				message: "Nur Bilder und PDF-Dateien können analysiert werden.",
			});
		}
		if (bytes > FILL_INPUT_PAYLOAD_LIMITS.maxContextFileBytes) {
			throw new ORPCError("BAD_REQUEST", { message: "Die Datei ist zu groß." });
		}
		const selection = await resolveOcrSelection(context.db, context.session.user.id);
		const { entitlements } = await enforceScribeUsageLimit({
			db: context.db,
			entitlements: context.entitlements.scribe,
			isQuotaExempt: selection.model.credentialSource === "user_byok",
			session: context.session,
		});
		const extracted = await extractContextFiles({
			contextFiles: [input.file],
			db: context.db,
			modelSelection: selection,
			userId: context.session.user.id,
			zdr: entitlements.hasActiveSubscription,
		});
		const [result] = extracted.ocrResults;
		if (!result) {
			throw new ORPCError("BAD_REQUEST", { message: "OCR lieferte kein Ergebnis." });
		}
		return { result };
	});
