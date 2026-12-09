import { describe, expect, test } from "bun:test";

import { formatTranscriptText, getSpeakerTurns } from "@/plugins/audio/transcript-format";
import { locateTranscriptQuote } from "@/plugins/audio/transcript-quote";
import type { TranscriptTiming, TranscriptionResult } from "@/plugins/audio/transcription-types";

/** Builds word timing at 0.5 s per word with optional per-word speakers. */
const timedWords = (text: string, speakers?: string[]): TranscriptTiming[] =>
	text.split(" ").map((word, index) => ({
		end: index * 0.5 + 0.4,
		start: index * 0.5,
		text: word,
		...(speakers?.[index] === undefined ? {} : { speaker: speakers[index] }),
	}));

const consultation: TranscriptionResult = {
	backend: "stt",
	segments: [
		{ end: 2.9, speaker: "speaker_2", start: 0, text: "Rauchen Sie?" },
		{ end: 6.4, speaker: "speaker_1", start: 3, text: "Ja, ich rauche seit zwanzig Jahren." },
		{ end: 9, speaker: "speaker_2", start: 6.5, text: "Wie viele Zigaretten täglich?" },
	],
	text: "Rauchen Sie? Ja, ich rauche seit zwanzig Jahren. Wie viele Zigaretten täglich?",
	words: [
		{ end: 1.2, speaker: "speaker_2", start: 0, text: "Rauchen" },
		{ end: 2.9, speaker: "speaker_2", start: 1.3, text: "Sie?" },
		{ end: 3.4, speaker: "speaker_1", start: 3, text: "Ja," },
		{ end: 3.8, speaker: "speaker_1", start: 3.5, text: "ich" },
		{ end: 4.4, speaker: "speaker_1", start: 3.9, text: "rauche" },
		{ end: 4.8, speaker: "speaker_1", start: 4.5, text: "seit" },
		{ end: 5.6, speaker: "speaker_1", start: 4.9, text: "zwanzig" },
		{ end: 6.4, speaker: "speaker_1", start: 5.7, text: "Jahren." },
		{ end: 7, speaker: "speaker_2", start: 6.5, text: "Wie" },
		{ end: 7.5, speaker: "speaker_2", start: 7.1, text: "viele" },
		{ end: 8.4, speaker: "speaker_2", start: 7.6, text: "Zigaretten" },
		{ end: 9, speaker: "speaker_2", start: 8.5, text: "täglich?" },
	],
};

describe("transcript quote location", () => {
	test("finds a cited quote at word precision", () => {
		expect(locateTranscriptQuote(consultation, "Ich rauche")).toEqual({
			end: 4.4,
			firstUnit: 3,
			lastUnit: 4,
			score: 1,
			start: 3.5,
			unit: "words",
		});
	});

	test("ignores case, punctuation, diacritics and a leading attribution", () => {
		const match = locateTranscriptQuote(consultation, "Sprecher 2: wie viele ZIGARETTEN taglich");
		expect(match).toMatchObject({ end: 9, firstUnit: 8, lastUnit: 11, start: 6.5 });
		expect(locateTranscriptQuote(consultation, "Patient: Ich rauche")).toMatchObject({
			firstUnit: 3,
			lastUnit: 4,
		});
		// The full quote is tried first, so a cited "Ja," keeps its own word.
		expect(locateTranscriptQuote(consultation, "Ja, ich rauche")).toMatchObject({ firstUnit: 2 });
	});

	test("tolerates small ASR or paraphrase differences", () => {
		const match = locateTranscriptQuote(consultation, "ich rauche seit 20 Jahren");
		expect(match).toBeNull();
		const typo = locateTranscriptQuote(consultation, "ich rauch seit zwanzig Jahre");
		expect(typo).toMatchObject({ firstUnit: 3, lastUnit: 7, start: 3.5, unit: "words" });
		expect(typo?.score).toBeLessThan(1);
		expect(typo?.score).toBeGreaterThan(0.75);
	});

	test("rejects quotes that are not in the recording", () => {
		expect(locateTranscriptQuote(consultation, "Der Patient trinkt keinen Alkohol")).toBeNull();
		expect(locateTranscriptQuote(consultation, "ja")).toBeNull();
	});

	test("falls back to segment timing and to nothing without timing", () => {
		const { words: _words, ...segmentsOnly } = consultation;
		expect(locateTranscriptQuote(segmentsOnly, "ich rauche")).toMatchObject({
			end: 6.4,
			start: 3,
			unit: "segments",
		});
		expect(locateTranscriptQuote({}, "ich rauche")).toBeNull();
	});

	test("matches long quotes by head and tail within a long dictation", () => {
		const filler = Array.from({ length: 400 }, (_, index) => `wort${index}`).join(" ");
		const passage =
			"der Patient berichtet über zunehmende Belastungsdyspnoe seit drei Wochen mit nächtlicher Orthopnoe und Beinödemen beidseits sowie einer Gewichtszunahme von vier Kilogramm in zwei Wochen trotz unveränderter Ernährung und regelmäßiger Einnahme aller verordneten Medikamente";
		const words = timedWords(`${filler} ${passage} ${filler}`);
		const match = locateTranscriptQuote({ words }, passage);
		const passageWords = passage.split(" ").length;
		expect(match).toMatchObject({ firstUnit: 400, lastUnit: 400 + passageWords - 1 });
	});
});

describe("transcript formatting", () => {
	test("relabels speakers by first appearance and groups turns", () => {
		expect(getSpeakerTurns(consultation).map(({ label, start }) => [label, start])).toEqual([
			["Sprecher 1", 0],
			["Sprecher 2", 3],
			["Sprecher 1", 6.5],
		]);
		expect(formatTranscriptText(consultation)).toBe(
			"Sprecher 1: Rauchen Sie?\nSprecher 2: Ja, ich rauche seit zwanzig Jahren.\nSprecher 1: Wie viele Zigaretten täglich?",
		);
	});

	test("groups word-level speakers when segments carry none", () => {
		const result: TranscriptionResult = {
			backend: "stt",
			text: "Guten Tag , Herr Doktor",
			words: timedWords("Guten Tag , Herr Doktor", ["A", "A", "A", "B", "B"]),
		};
		expect(formatTranscriptText(result)).toBe("Sprecher 1: Guten Tag,\nSprecher 2: Herr Doktor");
	});

	test("keeps the provider text for one speaker or no diarization", () => {
		const monologue: TranscriptionResult = {
			backend: "stt",
			text: "  Diktat ohne Sprecherwechsel.  ",
			words: timedWords("Diktat ohne Sprecherwechsel.", ["0", "0", "0"]),
		};
		expect(formatTranscriptText(monologue)).toBe("Diktat ohne Sprecherwechsel.");
		expect(formatTranscriptText({ backend: "llm", text: "Nur Text" })).toBe("Nur Text");
	});
});
