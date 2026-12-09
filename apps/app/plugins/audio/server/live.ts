import { ORPCError } from "@orpc/server";
import { and, eq, isNull, sql, usageEvent } from "@repo/database";
import type { Database } from "@repo/database";
import { z } from "zod";

import { AI_SCRIBE_STT_EVENT_NAME } from "@/lib/usage-event-names";
import { buildUsageEventData } from "@/lib/usage-logging";
import { USER_MESSAGES } from "@/lib/user-messages";
import { authed } from "@/orpc";
import { scribeEntitlementsMiddleware } from "@/orpc/middlewares/entitlements";
import { enforceScribeUsageLimit } from "@/orpc/scribe/handlers/usage-limit";
import { resolveTranscriptionSelection } from "@/orpc/scribe/providers";

const resolveLiveTranscription = async (db: Database, userId: string) => {
	const transcription = await resolveTranscriptionSelection(db, userId).catch(() => null);
	const model = transcription?.selection.model;
	if (!model?.liveTranscription) {
		throw new ORPCError("BAD_REQUEST", { message: USER_MESSAGES.audioNotSupported });
	}
	return { live: model.liveTranscription, model };
};

/**
 * Opens a real-time transcription session for one recording with the
 * configured realtime model. The browser streams the microphone to the
 * returned URL in the provider's protocol; no audio or transcript passes
 * through MDScribe. Its token only opens that stream, never the provider's
 * account (Corti refuses it on its REST API, Mistral scopes it to one model).
 *
 * The session's usage event is its server-side record: `id` names it, it
 * holds the provider session to delete, and ending the session adds the
 * streamed seconds as measured here.
 */
export const startLiveTranscriptionHandler = authed
	.use(scribeEntitlementsMiddleware)
	.handler(async ({ context }) => {
		const { live, model } = await resolveLiveTranscription(context.db, context.session.user.id);
		const { entitlements } = await enforceScribeUsageLimit({
			db: context.db,
			entitlements: context.entitlements.scribe,
			isQuotaExempt: model.credentialSource === "user_byok",
			session: context.session,
		});
		const session = await live.start().catch((error: unknown) => {
			const details = error instanceof Error ? error.message : USER_MESSAGES.unknownError;
			throw new ORPCError("BAD_REQUEST", {
				message: `Die Live-Transkription konnte nicht gestartet werden. (${details})`,
			});
		});
		const id = crypto.randomUUID();
		// Awaited, not deferred: ending the session looks this event up.
		await context.db.insert(usageEvent).values(
			buildUsageEventData({
				id,
				metadata: {
					credentialSource: model.credentialSource,
					endpoint: "stt:live",
					promptLabel: "stt:live",
					promptName: "stt:live",
					providerProtocol: model.providerProtocol,
					...(session.protocol === "corti" ? { sessionId: session.sessionId } : {}),
					strategy: "direct",
					// No transcript reaches the server, so there is nothing to redact.
					zdrEnabled: entitlements.hasActiveSubscription,
				},
				model: model.modelName,
				name: AI_SCRIBE_STT_EVENT_NAME,
				userId: context.session.user.id,
			}),
		);
		return { ...session, id };
	});

/**
 * Ends the caller's own live session once the browser has its transcript or
 * gave up: records how long it streamed and deletes what it left at the
 * provider. Unknown, foreign or already ended sessions change nothing.
 */
export const endLiveTranscriptionHandler = authed
	.input(z.object({ id: z.guid() }))
	.handler(async ({ context, input }) => {
		const [ended] = await context.db
			.update(usageEvent)
			.set({
				metadata: sql`${usageEvent.metadata} || jsonb_build_object('audioSeconds', round(extract(epoch from now() - ${usageEvent.timestamp}))::int)`,
			})
			.where(
				and(
					eq(usageEvent.id, input.id),
					eq(usageEvent.userId, context.session.user.id),
					eq(usageEvent.name, AI_SCRIBE_STT_EVENT_NAME),
					sql`${usageEvent.metadata}->>'promptName' = 'stt:live'`,
					isNull(sql`${usageEvent.metadata}->>'audioSeconds'`),
				),
			)
			.returning({ metadata: usageEvent.metadata });
		const sessionId = (ended?.metadata as { sessionId?: unknown } | null | undefined)?.sessionId;
		if (typeof sessionId === "string") {
			const { live } = await resolveLiveTranscription(context.db, context.session.user.id);
			await live.end?.(sessionId);
		}
		return { ok: true };
	});
