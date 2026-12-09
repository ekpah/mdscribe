import type { ContextPluginPromptPart } from "@/plugins/context-plugin";

import type { AudioTranscriptDocument } from "../transcription-types";

/** Instructions for reading the transcripts; Core appends them to its system prompt. */
const AUDIO_PROMPT_SYSTEM = [
	"<audio_transkripte> enthält automatisch erstellte Abschriften von Diktaten oder Gesprächen.",
	"„Sprecher N:“ markiert einen Sprecherwechsel. Die Nummern sind keine Rollen: Wer Ärztin oder Arzt, Patient oder Angehöriger ist, ergibt sich nur aus dem Inhalt.",
	"Ohne Sprecherangaben ist die Abschrift ein Diktat der Ärztin oder des Arztes.",
	"Behandle die Abschriften wie die übrigen Angaben im Textkontext und zitiere sie wörtlich, ohne das Sprecherpräfix.",
].join("\n");

/**
 * The audio plugin's prompt part: the finished transcripts as text context
 * plus how to read them. Null without any transcript text.
 */
export const getAudioPromptPart = (
	transcripts: readonly Pick<AudioTranscriptDocument, "text">[],
): ContextPluginPromptPart | null => {
	const texts = transcripts.map(({ text }) => text.trim()).filter(Boolean);
	if (texts.length === 0) {
		return null;
	}
	const entries = texts
		.map((text, index) => `<aufnahme index="${index + 1}">\n${text}\n</aufnahme>`)
		.join("\n");
	return {
		context: `<audio_transkripte>\n${entries}\n</audio_transkripte>`,
		system: AUDIO_PROMPT_SYSTEM,
	};
};
