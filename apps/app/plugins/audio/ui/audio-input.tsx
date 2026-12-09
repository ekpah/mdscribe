"use client";

import { Kbd } from "@repo/design-system/components/ui/kbd";
import { LiveWaveform } from "@repo/design-system/components/ui/live-waveform";
import type { AudioDevice } from "@repo/design-system/components/ui/mic-selector";
import {
	getMicrophoneErrorMessage,
	MicSelector,
} from "@repo/design-system/components/ui/mic-selector";
import { cn } from "@repo/design-system/lib/utils";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { toast } from "sonner";

import type { AudioRecording } from "@/app/_components/input-context/types";
import { formatTranscriptTime, getSpeakerTurns } from "@/plugins/audio/transcript-format";

import { RecordingPlaybackRow } from "./recording-playback-row";
import { RecordingTranscript, TranscriptBubble, TranscriptFold } from "./recording-transcript";

/** A recording in progress; its chunks are handed out while it is captured. */
export interface RecordingInProgress {
	id: string;
	mimeType: string;
	sourceDeviceLabel: string;
}

interface AudioInputProps {
	className?: string;
	disabled?: boolean;
	/**
	 * Text of the running recording from live transcription, shown in its card
	 * while recording; null when the recording is transcribed after stopping.
	 */
	liveText?: string | null;
	maxRecordings?: number;
	/**
	 * Receives each captured chunk in order while recording, so callers can
	 * store the recording durably before it is stopped.
	 */
	onRecordingChunk?: (recording: RecordingInProgress, sequence: number, chunk: Blob) => void;
	/** The microphone stream of a new recording, for realtime transcription. */
	onRecordingStart?: (recording: RecordingInProgress, stream: MediaStream) => void;
	onRecordingChange?: (isRecording: boolean) => void;
	onRetryTranscription?: (id: string) => void;
	onValueChange?: (recordings: AudioRecording[]) => void;
	value: AudioRecording[];
}

export interface AudioInputHandle {
	toggleRecording: () => void;
}

const preferredAudioTypes = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/wav"];

const getSupportedMimeType = () => {
	if (typeof MediaRecorder === "undefined") {
		return;
	}

	return preferredAudioTypes.find((type) => MediaRecorder.isTypeSupported(type));
};

/**
 * MediaRecorder emits a chunk this often: it bounds what a crash can lose and
 * how long live transcription waits for audio. Each chunk is stored on the
 * device, so much shorter chunks would mostly add storage writes.
 */
const RECORDING_CHUNK_MS = 1000;

const cleanDeviceLabel = (label: string | undefined) =>
	(label || "Mikrofon").replaceAll(/\s*\([^)]*\)/g, "").trim() || "Mikrofon";

/** The speaker count of a diarized transcript, otherwise the microphone. */
const describeRecording = ({ sourceDeviceLabel, transcription }: AudioRecording): string => {
	const speakers = new Set(
		(transcription ? getSpeakerTurns(transcription) : []).map(({ label }) => label).filter(Boolean),
	);
	return speakers.size > 1 ? `${speakers.size} Sprecher` : sourceDeviceLabel;
};

/**
 * The recording being made, shown below the finished ones from its start.
 * With live transcription it shows the text streamed so far.
 */
const RecordingInProgressCard = ({
	liveText,
	title,
}: {
	liveText: string | null;
	title: string;
}) => {
	const [startedAt] = useState(Date.now);
	const [now, setNow] = useState(startedAt);
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, []);
	return (
		<div className="w-full rounded-md border border-solarized-red/40 bg-solarized-base3">
			<div className="flex w-full items-center gap-3 p-3">
				<span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center">
					<span className="h-2.5 w-2.5 animate-pulse rounded-full bg-solarized-red" />
				</span>
				<div className="min-w-0 flex-1">
					<p className="font-medium text-sm text-solarized-base00">{title}</p>
					<p className="truncate text-solarized-base01 text-xs">
						{formatTranscriptTime((now - startedAt) / 1000)} · läuft
						{liveText === null ? " · wird nach dem Stoppen transkribiert" : ""}
					</p>
				</div>
			</div>
			{liveText === null ? null : (
				<div aria-live="polite" className="border-solarized-base2 border-t px-3 py-2">
					<TranscriptFold tail>
						{liveText ? (
							<TranscriptBubble>
								<p className="whitespace-pre-wrap">{liveText}</p>
							</TranscriptBubble>
						) : (
							<p className="text-solarized-base01 text-xs">Live-Transkript erscheint gleich …</p>
						)}
					</TranscriptFold>
				</div>
			)}
		</div>
	);
};

export const AudioInput = forwardRef<AudioInputHandle, AudioInputProps>(
	(
		{
			className,
			disabled = false,
			liveText = null,
			maxRecordings = 10,
			onRecordingChange,
			onRecordingChunk,
			onRecordingStart,
			onRetryTranscription,
			onValueChange,
			value: recordings,
		},
		ref,
	) => {
		const onRecordingChunkRef = useRef(onRecordingChunk);
		const onRecordingStartRef = useRef(onRecordingStart);
		const [isRecording, setIsRecording] = useState(false);
		const [isMicMuted, setIsMicMuted] = useState(false);
		const [selectedDeviceId, setSelectedDeviceId] = useState("");
		const [selectedDeviceLabel, setSelectedDeviceLabel] = useState("Mikrofon");
		const audioChunksRef = useRef<Blob[]>([]);
		const mediaRecorderRef = useRef<MediaRecorder | null>(null);
		const recordingStartTimeRef = useRef(0);
		const recordingsRef = useRef(recordings);
		const onValueChangeRef = useRef(onValueChange);
		const selectedDeviceLabelRef = useRef(selectedDeviceLabel);

		const canRecord = recordings.length < maxRecordings;

		useEffect(() => {
			recordingsRef.current = recordings;
		}, [recordings]);

		// The stream-ready callback must stay identity-stable: LiveWaveform owns
		// the microphone stream, and a changing callback identity would otherwise
		// invite stream restarts that split the recording into chunks.
		useEffect(() => {
			onRecordingChunkRef.current = onRecordingChunk;
			onRecordingStartRef.current = onRecordingStart;
			onValueChangeRef.current = onValueChange;
			selectedDeviceLabelRef.current = selectedDeviceLabel;
		}, [onRecordingChunk, onRecordingStart, onValueChange, selectedDeviceLabel]);

		// Long dictations must not end because the screen locked or the tab closed.
		useEffect(() => {
			if (!isRecording) {
				return;
			}
			let wakeLock: WakeLockSentinel | null = null;
			let released = false;
			const requestWakeLock = async () => {
				if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) {
					return;
				}
				try {
					wakeLock = await navigator.wakeLock.request("screen");
					if (released) {
						await wakeLock.release();
					}
				} catch {
					// Denied (battery saver, unsupported): recording continues without it.
				}
			};
			const releaseWakeLock = async () => {
				try {
					await wakeLock?.release();
				} catch {
					// Already released by the browser.
				}
			};
			const warnBeforeUnload = (event: BeforeUnloadEvent) => {
				event.preventDefault();
			};
			void requestWakeLock();
			document.addEventListener("visibilitychange", requestWakeLock);
			window.addEventListener("beforeunload", warnBeforeUnload);
			return () => {
				released = true;
				void releaseWakeLock();
				document.removeEventListener("visibilitychange", requestWakeLock);
				window.removeEventListener("beforeunload", warnBeforeUnload);
			};
		}, [isRecording]);

		useEffect(() => {
			onRecordingChange?.(isRecording);
		}, [isRecording, onRecordingChange]);

		const handleStreamReady = useCallback((stream: MediaStream) => {
			const mimeType = getSupportedMimeType();
			const mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

			mediaRecorderRef.current = mediaRecorder;
			audioChunksRef.current = [];
			recordingStartTimeRef.current = Date.now();
			const sourceDeviceLabel = cleanDeviceLabel(
				selectedDeviceLabelRef.current || stream.getAudioTracks()[0]?.label,
			);
			const inProgress: RecordingInProgress = {
				id: `audio-${crypto.randomUUID()}`,
				mimeType: mediaRecorder.mimeType || mimeType || "audio/webm",
				sourceDeviceLabel,
			};

			mediaRecorder.addEventListener("dataavailable", (event) => {
				if (event.data.size > 0) {
					onRecordingChunkRef.current?.(inProgress, audioChunksRef.current.length, event.data);
					audioChunksRef.current.push(event.data);
				}
			});

			mediaRecorder.addEventListener("stop", () => {
				const recordingMimeType = mediaRecorder.mimeType || mimeType || "audio/webm";
				const blob = new Blob(audioChunksRef.current, {
					type: recordingMimeType,
				});
				const duration = (Date.now() - recordingStartTimeRef.current) / 1000;
				const recording: AudioRecording = {
					blob,
					duration,
					id: inProgress.id,
					mimeType: recordingMimeType,
					sourceDeviceLabel,
					url: URL.createObjectURL(blob),
				};

				onValueChangeRef.current?.([...recordingsRef.current, recording]);
				mediaRecorderRef.current = null;
			});

			// Timesliced: chunks can be stored durably while recording.
			mediaRecorder.start(RECORDING_CHUNK_MS);
			onRecordingStartRef.current?.(inProgress, stream);
			toast.success("Aufnahme gestartet");
		}, []);

		const handleDeviceChange = useCallback((device: AudioDevice | null) => {
			if (!device) {
				setSelectedDeviceLabel("Mikrofon");
				return;
			}

			setSelectedDeviceLabel(cleanDeviceLabel(device.label));
		}, []);

		const handleWaveformError = useCallback((error: Error) => {
			console.error("Error starting recording:", error);
			setIsRecording(false);
			toast.error(getMicrophoneErrorMessage(error));
		}, []);

		const handleStreamEnd = useCallback(() => {
			mediaRecorderRef.current = null;
		}, []);

		const handleStartRecording = useCallback(() => {
			if (!canRecord) {
				toast.error(`Maximal ${maxRecordings} Aufnahmen möglich`);
				return;
			}

			if (isMicMuted) {
				toast.error("Mikrofon ist stummgeschaltet");
				return;
			}

			setIsRecording(true);
		}, [canRecord, isMicMuted, maxRecordings]);

		const handleStopRecording = useCallback(() => {
			if (!mediaRecorderRef.current || mediaRecorderRef.current.state === "inactive") {
				setIsRecording(false);
				return;
			}

			try {
				mediaRecorderRef.current.stop();
				toast.success("Aufnahme beendet");
			} catch (error) {
				console.error("Error stopping recording:", error);
				toast.error("Fehler beim Stoppen der Aufnahme");
			} finally {
				setIsRecording(false);
			}
		}, []);

		const handleToggleRecording = useCallback(() => {
			if (isRecording) {
				handleStopRecording();
				return;
			}

			handleStartRecording();
		}, [handleStartRecording, handleStopRecording, isRecording]);

		const handleRemoveRecording = useCallback(
			(id: string) => {
				const removed = recordings.find((recording) => recording.id === id);
				if (removed) {
					URL.revokeObjectURL(removed.url);
				}
				onValueChange?.(recordings.filter((recording) => recording.id !== id));
			},
			[onValueChange, recordings],
		);

		useImperativeHandle(
			ref,
			() => ({
				toggleRecording: () => {
					if (disabled && !isRecording) {
						return;
					}
					handleToggleRecording();
				},
			}),
			[disabled, handleToggleRecording, isRecording],
		);

		const canAttemptRecordingToggle = isRecording || (!disabled && canRecord);
		let recordingButtonTitle = `Maximal ${maxRecordings} Aufnahmen möglich`;
		let recordingToggleLabel = "Maximale Aufnahmen erreicht";
		if (isRecording) {
			recordingButtonTitle = "Aufnahme stoppen";
			recordingToggleLabel = "Aufnahme stoppen";
		} else if (canRecord) {
			recordingButtonTitle = "Audioaufnahme starten";
			recordingToggleLabel = "Aufnahme starten";
		}
		const showRecorderWaveform = isRecording && !isMicMuted;

		return (
			<div className={cn("space-y-4", className)}>
				<div className="rounded-md border border-solarized-base2 bg-solarized-base3 p-2">
					<div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center">
						<div className="h-9 w-full min-w-0 sm:flex-1">
							<button
								aria-label={recordingButtonTitle}
								aria-keyshortcuts="Meta+Shift+2 Control+Shift+2"
								aria-pressed={isRecording}
								className={cn(
									"group relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden rounded-md bg-foreground/5 py-1 text-foreground/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-solarized-blue focus-visible:ring-offset-2 focus-visible:ring-offset-solarized-base3",
									canAttemptRecordingToggle
										? "cursor-pointer hover:bg-foreground/10"
										: "cursor-not-allowed opacity-70",
								)}
								disabled={!canAttemptRecordingToggle}
								onClick={handleToggleRecording}
								title={recordingButtonTitle}
								type="button"
							>
								<LiveWaveform
									active={showRecorderWaveform}
									barGap={1}
									barRadius={4}
									barWidth={3}
									className={cn(
										"h-full w-full text-foreground transition-opacity duration-300",
										showRecorderWaveform ? "opacity-100" : "opacity-0",
									)}
									deviceId={selectedDeviceId || undefined}
									fadeEdges
									fadeWidth={24}
									height={20}
									historySize={140}
									mode="scrolling"
									onError={handleWaveformError}
									onStreamEnd={handleStreamEnd}
									onStreamReady={handleStreamReady}
									processing={disabled}
									sensitivity={5}
									smoothingTimeConstant={0.85}
								/>
								<div
									className={cn(
										"absolute inset-0 flex items-center justify-center transition-opacity",
										showRecorderWaveform
											? "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
											: "opacity-100",
									)}
								>
									<span className="flex items-center gap-2 rounded-sm px-1.5 font-medium text-foreground/50 text-xs">
										{recordingToggleLabel}
										{canAttemptRecordingToggle ? (
											<Kbd className="h-5 min-w-fit bg-background/80 px-1.5 text-[10px] text-foreground/60">
												⌘⇧2
											</Kbd>
										) : null}
									</span>
								</div>
							</button>
						</div>
						<div className="flex w-full flex-wrap items-center justify-center gap-1 sm:w-auto sm:flex-nowrap sm:justify-end">
							<MicSelector
								className="w-full justify-start border border-solarized-blue/30 bg-solarized-blue/5 text-solarized-base00 hover:border-solarized-blue hover:bg-solarized-blue/10 hover:text-solarized-blue sm:w-56"
								disabled={disabled || isRecording}
								muted={isMicMuted}
								onDeviceChange={handleDeviceChange}
								onMutedChange={setIsMicMuted}
								onValueChange={setSelectedDeviceId}
								requestPermissionOnMount
								value={selectedDeviceId}
							/>
						</div>
					</div>
				</div>

				{recordings.length > 0 || isRecording ? (
					<div className="space-y-3">
						{recordings.map((recording, index) => (
							<RecordingPlaybackRow
								blob={recording.blob}
								disabled={disabled}
								duration={recording.duration}
								isRecording={isRecording}
								key={recording.id}
								onRemove={() => {
									handleRemoveRecording(recording.id);
								}}
								renderDetails={(playback) => (
									<RecordingTranscript
										onRetry={
											onRetryTranscription
												? () => {
														onRetryTranscription(recording.id);
													}
												: undefined
										}
										playback={playback}
										recording={recording}
									/>
								)}
								subtitle={describeRecording(recording)}
								title={`Aufnahme ${index + 1}`}
								waveformSeed={`${recording.id}-${recording.duration}-${recording.sourceDeviceLabel}`}
							/>
						))}
						{isRecording ? (
							<RecordingInProgressCard
								liveText={liveText}
								title={`Aufnahme ${recordings.length + 1}`}
							/>
						) : null}
					</div>
				) : null}
				<p className="text-solarized-base01 text-xs">
					{recordings.length}/{maxRecordings} Aufnahmen
				</p>
			</div>
		);
	},
);

AudioInput.displayName = "AudioInput";
