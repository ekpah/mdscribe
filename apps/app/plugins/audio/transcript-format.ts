import type { TranscriptTiming, TranscriptionResult } from "@/plugins/audio/transcription-types";

export interface SpeakerTurn {
	end: number;
	/** Display label such as "Sprecher 1"; absent without diarization. */
	label?: string;
	start: number;
	text: string;
}

/** Joins timed units, attaching punctuation that providers return as separate words. */
export const joinUnitTexts = (units: TranscriptTiming[]): string =>
	units
		.map(({ text }) => text.trim())
		.filter(Boolean)
		.join(" ")
		.replaceAll(/\s+([,.!?;:])/gu, "$1");

/** Prefer segments for readable turns; fall back to words when only they carry speakers. */
const getTurnUnits = (result: TranscriptionResult): TranscriptTiming[] => {
	const { segments = [], words = [] } = result;
	if (segments.some(({ speaker }) => speaker !== undefined)) {
		return segments;
	}
	if (words.some(({ speaker }) => speaker !== undefined)) {
		return words;
	}
	return segments.length > 0 ? segments : words;
};

/**
 * Groups timed units into consecutive speaker turns. Provider speaker IDs are
 * relabelled by first appearance, so "speaker_3" may become "Sprecher 1".
 * Units without a speaker continue the previous turn.
 */
export const getSpeakerTurns = (result: TranscriptionResult): SpeakerTurn[] => {
	const units = getTurnUnits(result);
	const labels = new Map<string, string>();
	for (const { speaker } of units) {
		if (speaker !== undefined && !labels.has(speaker)) {
			labels.set(speaker, `Sprecher ${labels.size + 1}`);
		}
	}
	const turns: (SpeakerTurn & { units: TranscriptTiming[] })[] = [];
	for (const unit of units) {
		const label = unit.speaker === undefined ? undefined : labels.get(unit.speaker);
		const current = turns.at(-1);
		if (current && (label === undefined || label === current.label)) {
			current.units.push(unit);
			current.end = Math.max(current.end, unit.end);
			continue;
		}
		turns.push({ end: unit.end, label, start: unit.start, text: "", units: [unit] });
	}
	return turns
		.map(({ units: turnUnits, ...turn }) => ({ ...turn, text: joinUnitTexts(turnUnits) }))
		.filter(({ text }) => text);
};

/**
 * The finished transcript string sent to generation: speaker-attributed when
 * the provider diarized more than one speaker, otherwise the provider text.
 * Timestamps are deliberately omitted; the model cites words, not times.
 */
export const formatTranscriptText = (result: TranscriptionResult): string => {
	const turns = getSpeakerTurns(result);
	const speakers = new Set(turns.map(({ label }) => label).filter(Boolean));
	if (speakers.size < 2) {
		return result.text.trim();
	}
	return turns.map(({ label, text }) => (label ? `${label}: ${text}` : text)).join("\n");
};

export const formatTranscriptTime = (seconds: number): string => {
	const total = Math.max(0, Math.floor(seconds));
	return `${Math.floor(total / 60)}:${(total % 60).toString().padStart(2, "0")}`;
};
