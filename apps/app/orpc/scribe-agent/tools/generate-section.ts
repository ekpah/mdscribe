import { call } from "@orpc/server";
import { tool } from "ai";
import { z } from "zod";

import { splitSectionOutput } from "@/features/template-tags/section/sections";
import { scribeAgentGenerateSectionHandler } from "@/orpc/scribe-agent/generate-section";

import { findSection, runTracedTool } from "./shared";
import type { AgentToolDeps, SectionToolResult } from "./shared";

// The agent's notes are the target's input; every written section, including the target's draft, is context.
const buildSectionFormData = (deps: AgentToolDeps, sectionId: string, notes: string) => ({
	background: deps.background,
	notes,
	sections: Object.fromEntries(
		deps.sections
			.filter((section) => section.content.trim().length > 0)
			.map((section) => [section.id, section.content]),
	),
	targetSectionId: sectionId,
});

const getPreparedAttachmentText = (deps: AgentToolDeps): string | undefined => {
	const { fileTextContext, usedFilePreprocessing } = deps.preparedMedia;
	return usedFilePreprocessing && fileTextContext ? fileTextContext : undefined;
};

/**
 * Generates a full letter section through the normal non-streaming scribe
 * procedure. Transcripts go along unchanged, so scribe generation adds the
 * audio plugin's prompt part itself; file text extracted for the agent is
 * reused, and otherwise files are forwarded for the generation model.
 */
export const createGenerateSectionTool = (deps: AgentToolDeps) =>
	tool({
		description:
			"Erstellt einen kompletten Abschnitt des Arztbriefs neu mit der Vorlage des Briefs. Langsam und kostenintensiv: nur für ausdrücklich gewünschte vollständige Neugenerierungen oder umfangreiche, zusammenhängende neue Informationen nutzen. Für einzelne Angaben oder lokale Änderungen editSection verwenden.",
		execute: ({ notes, sectionId }): Promise<SectionToolResult> =>
			runTracedTool({
				deps,
				execute: async (toolObservationId) => {
					const section = findSection(deps, sectionId);
					if (!section) {
						return { error: `Unbekannter Abschnitt: ${sectionId}`, ok: false };
					}
					const result = await call(
						scribeAgentGenerateSectionHandler,
						{
							audioFiles: deps.audioFiles,
							contextFiles: deps.preparedMedia.usedFilePreprocessing ? [] : deps.contextFiles,
							formData: buildSectionFormData(deps, sectionId, notes),
							preparedAttachmentText: getPreparedAttachmentText(deps),
							templateId: deps.templateId,
							traceContext: {
								agentRunId: deps.agentRunId,
								agentSectionId: sectionId,
								parentObservationId: toolObservationId,
								traceId: deps.traceId,
							},
						},
						{ context: { db: deps.db, session: deps.session } },
					);
					// The model answers in the section frame; fall back to the bare text.
					const content = splitSectionOutput(result.text)[sectionId] ?? result.text.trim();
					return { content, ok: true, sectionId };
				},
				inputData: { notes, sectionId },
				name: "generateSection",
				sectionId,
			}),
		inputSchema: z.object({
			notes: z.string().describe("Die rohen Notizen / klinischen Informationen für den Abschnitt."),
			sectionId: z.string().describe("Die ID des zu generierenden Abschnitts."),
		}),
	});
