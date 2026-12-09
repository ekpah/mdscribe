/** UI part of the audio plugin: the recording panel, its transcript view and playback. */
export { AudioInput } from "./audio-input";
export type { AudioInputHandle, RecordingInProgress } from "./audio-input";
export { createTranscriptionWav } from "./transcription-audio";
export { findRecordingPassage, playRecordingPassage } from "./recording-passage";
export type { RecordingPassage } from "./recording-passage";
export { startLiveTranscription } from "./live-transcription";
export type { LiveTranscription } from "./live-transcription";
export { formatTranscriptText } from "../transcript-format";
export type { AudioTranscriptDocument, TranscriptionResult } from "../transcription-types";
