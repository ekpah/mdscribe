"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import { ChevronDown, LoaderCircle, RotateCcw } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { AudioRecording } from "@/app/_components/input-context/types";
import { formatTranscriptTime, getSpeakerTurns } from "@/plugins/audio/transcript-format";
import type { SpeakerTurn } from "@/plugins/audio/transcript-format";
import type { TranscriptTiming } from "@/plugins/audio/transcription-types";

import type { RecordingPlaybackState } from "./recording-playback-row";

interface RecordingTranscriptProps {
	onRetry?: () => void;
	playback: RecordingPlaybackState;
	recording: AudioRecording;
}

interface TurnView extends SpeakerTurn {
	/** Indexes into `words` covering this turn; empty without word timing. */
	wordIndexes: number[];
}

// Speaker styles cycle; labels carry the identity, colour and side only aid scanning.
const SPEAKER_STYLES = [
	{ bubble: "mr-auto bg-solarized-blue/15", label: "text-solarized-blue" },
	{ bubble: "ml-auto bg-solarized-magenta/10", label: "text-solarized-magenta" },
	{ bubble: "mr-auto bg-solarized-green/15", label: "text-solarized-green" },
	{ bubble: "ml-auto bg-solarized-violet/10", label: "text-solarized-violet" },
];

/**
 * One speaker turn as a chat bubble, alternating sides per speaker. Without
 * `speaker` (no diarization) the whole text is one full-width bubble.
 */
export const TranscriptBubble = ({
	children,
	header,
	speaker,
}: {
	children: ReactNode;
	header?: ReactNode;
	/** Index of the speaker by first appearance. */
	speaker?: number;
}) => {
	const style = speaker === undefined ? undefined : SPEAKER_STYLES[speaker % SPEAKER_STYLES.length];
	return (
		<div
			className={cn(
				"rounded-lg px-2.5 py-1.5",
				style ? cn("w-fit max-w-[85%]", style.bubble) : "bg-solarized-base2/60",
			)}
		>
			{header ? (
				<div className={cn("flex items-center gap-1.5 text-xs", style?.label)}>{header}</div>
			) : null}
			{children}
		</div>
	);
};

/** Assigns each timed word to the turn it starts in; turns are chronological. */
const buildTurnViews = (turns: SpeakerTurn[], words: TranscriptTiming[]): TurnView[] => {
	let cursor = 0;
	return turns.map((turn, index) => {
		const nextStart = turns[index + 1]?.start ?? Number.POSITIVE_INFINITY;
		const wordIndexes: number[] = [];
		while (cursor < words.length && (words[cursor]?.start ?? 0) < nextStart) {
			wordIndexes.push(cursor);
			cursor += 1;
		}
		return { ...turn, wordIndexes };
	});
};

/**
 * Long transcripts start folded to about three lines; the toggle appears only when
 * the text is longer. `tail` keeps the newest lines visible while folded,
 * for text that is still growing.
 */
export const TranscriptFold = ({
	children,
	tail = false,
}: {
	children: ReactNode;
	tail?: boolean;
}) => {
	const [expanded, setExpanded] = useState(false);
	const [overflows, setOverflows] = useState(false);
	const frameRef = useRef<HTMLDivElement>(null);
	const contentRef = useRef<HTMLDivElement>(null);
	// The content grows inside a fixed frame while text streams in.
	useLayoutEffect(() => {
		const frame = frameRef.current;
		const content = contentRef.current;
		if (!frame || !content) {
			return;
		}
		const measure = () => {
			setOverflows(content.offsetHeight > frame.clientHeight + 1);
			if (tail && !expanded) {
				frame.scrollTop = frame.scrollHeight;
			}
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(content);
		observer.observe(frame);
		return () => observer.disconnect();
	}, [expanded, tail]);
	return (
		<div>
			<div
				className={cn(
					"text-sm text-solarized-base00 leading-relaxed",
					expanded ? "max-h-[60vh] overflow-y-auto" : "max-h-28 overflow-hidden",
					!expanded &&
						overflows &&
						(tail
							? "[mask-image:linear-gradient(to_bottom,transparent,black_1.5rem)]"
							: "[mask-image:linear-gradient(to_top,transparent,black_1.5rem)]"),
				)}
				ref={frameRef}
			>
				<div className="space-y-1.5" ref={contentRef}>
					{children}
				</div>
			</div>
			{overflows || expanded ? (
				<button
					aria-expanded={expanded}
					className="mt-1 flex items-center gap-1 text-solarized-base01 text-xs hover:text-solarized-blue"
					onClick={() => setExpanded((value) => !value)}
					type="button"
				>
					<ChevronDown
						className={cn("h-3.5 w-3.5 transition-transform", expanded && "rotate-180")}
					/>
					{expanded ? "Einklappen" : "Ganzes Transkript"}
				</button>
			) : null}
		</div>
	);
};

const TranscriptStatus = ({
	error,
	onRetry,
	pending,
}: {
	error?: string;
	onRetry?: () => void;
	pending: boolean;
}) =>
	pending ? (
		<p className="flex items-center gap-2 border-solarized-base2 border-t px-3 py-2 text-solarized-base01 text-xs">
			<LoaderCircle aria-hidden className="h-3.5 w-3.5 animate-spin" />
			Wird transkribiert…
		</p>
	) : (
		<div className="flex items-center gap-2 border-solarized-base2 border-t px-3 py-2 text-xs">
			<p className="min-w-0 flex-1 text-destructive">
				{error ?? "Transkription ist fehlgeschlagen."}
			</p>
			{onRetry ? (
				<Button onClick={onRetry} size="sm" type="button" variant="ghost">
					<RotateCcw className="mr-1 h-3.5 w-3.5" />
					Erneut versuchen
				</Button>
			) : null}
		</div>
	);

/**
 * Dictation transcript below a recording, folded when long: one bubble per
 * speaker turn when diarized, otherwise one bubble. Timed words and turn
 * times play their span on click.
 */
export const RecordingTranscript = ({ onRetry, playback, recording }: RecordingTranscriptProps) => {
	const { transcription, transcriptionError, transcriptionStatus } = recording;
	const words = useMemo(() => transcription?.words ?? [], [transcription]);
	const turns = useMemo(
		() => (transcription ? buildTurnViews(getSpeakerTurns(transcription), words) : []),
		[transcription, words],
	);
	const speakerIndexes = useMemo(() => {
		const indexes = new Map<string, number>();
		for (const { label } of turns) {
			if (label && !indexes.has(label)) {
				indexes.set(label, indexes.size);
			}
		}
		return indexes;
	}, [turns]);

	if (transcriptionStatus === "pending" || transcriptionStatus === "error") {
		return (
			<TranscriptStatus
				error={transcriptionError}
				onRetry={onRetry}
				pending={transcriptionStatus === "pending"}
			/>
		);
	}
	if (transcriptionStatus !== "complete" || !transcription) {
		return null;
	}

	const hasTiming = words.length > 0 || (transcription.segments?.length ?? 0) > 0;
	// Two or more speakers read as a dialog; otherwise the text is one bubble.
	const isDialog = speakerIndexes.size > 1;
	const isActive = (start: number, end: number) =>
		playback.isPlaying && playback.currentTime >= start && playback.currentTime < end;
	const renderTurnText = (turn: TurnView) => (
		<p key={`${turn.start}-${turn.label ?? ""}`}>
			{turn.wordIndexes.length > 0
				? turn.wordIndexes.map((wordIndex, position) => {
						const word = words[wordIndex];
						if (!word) {
							return null;
						}
						// Providers return punctuation as words; like the joined text, it gets no space.
						const isPunctuation = /^[,.!?;:]$/u.test(word.text.trim());
						const separator = position > 0 && !isPunctuation ? " " : null;
						return (
							<span key={wordIndex}>
								{separator}
								<button
									className={cn(
										"rounded-sm px-px hover:bg-solarized-blue/15",
										isPunctuation && "px-0",
										isActive(word.start, word.end) && "bg-solarized-blue/25",
									)}
									onClick={() => playback.playRange(word.start)}
									title={formatTranscriptTime(word.start)}
									type="button"
								>
									{word.text.trim()}
								</button>
							</span>
						);
					})
				: turn.text}
		</p>
	);

	return (
		<div className="border-solarized-base2 border-t px-3 py-2">
			<TranscriptFold>
				{isDialog ? (
					turns.map((turn) => (
						<TranscriptBubble
							header={
								<>
									<span className="font-medium">{turn.label ?? "Unbekannt"}</span>
									{hasTiming ? (
										<button
											className="rounded px-1 font-mono text-solarized-base01 hover:bg-solarized-blue/10 hover:text-solarized-blue"
											onClick={() => playback.playRange(turn.start, turn.end)}
											title="Abschnitt abspielen"
											type="button"
										>
											{formatTranscriptTime(turn.start)}
										</button>
									) : null}
								</>
							}
							key={`${turn.start}-${turn.label ?? ""}`}
							speaker={turn.label ? speakerIndexes.get(turn.label) : undefined}
						>
							{renderTurnText(turn)}
						</TranscriptBubble>
					))
				) : (
					<TranscriptBubble>
						{turns.length > 0 ? (
							turns.map(renderTurnText)
						) : (
							<p className="whitespace-pre-wrap">{transcription.text}</p>
						)}
					</TranscriptBubble>
				)}
			</TranscriptFold>
		</div>
	);
};
