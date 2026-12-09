import type { ContextDocument, OcrResult } from "@/lib/ocr-types";
import type {
	AudioTranscriptDocument,
	RecordingInProgress,
	TranscriptionResult,
} from "@/plugins/audio/ui";

export interface AudioRecording {
	blob: Blob;
	duration: number;
	id: string;
	mimeType: string;
	sourceDeviceLabel: string;
	transcription?: TranscriptionResult;
	transcriptionError?: string;
	/** "skipped" means no transcription engine is configured; submission is refused. */
	transcriptionStatus?: "pending" | "error" | "complete" | "skipped";
	url: string;
}

/** The audio plugin's finished transcript; drafting requests never carry recordings. */
export type InputContextAudioInput = AudioTranscriptDocument;

export type InputContextFile = ContextDocument;

export interface InputContextTextContext {
	/** Hintergrundinformationen from before the current presentation: a fact source that is not copied. */
	background?: string;
	/** Notizen on the current presentation, the main input. */
	notes?: string;
}

export type InputContextTextContextKey = keyof InputContextTextContext;

export interface InputContextSubmission {
	audioFiles: InputContextAudioInput[];
	contextFiles: InputContextFile[];
	/** Local file snapshots matching the submitted IDs and materialized orientation. */
	preparedContextFiles: UploadedContextFile[];
	textContext: InputContextTextContext;
}

export interface UploadedContextFile {
	file: File;
	id: string;
	/** Preview alignment to apply to the image bytes when OCR is started. */
	viewRotation?: 0 | 90 | 180 | 270;
	ocrError?: string;
	ocrResult?: OcrResult;
	/** Images await manual alignment; "skipped" means no OCR model is configured. */
	ocrStatus?: "awaiting-alignment" | "pending" | "error" | "complete" | "skipped";
}

export type InputContextPanel = "audio" | "files" | "text";

export interface InputContextController {
	addAudioFiles: (files: File[]) => boolean;
	addContextFiles: (files: File[]) => boolean;
	/** Empties text, files and recordings: a new case. */
	clear: () => void;
	audioRecordings: AudioRecording[];
	/**
	 * Whether to show the microphone: dictation needs a transcription engine,
	 * since drafting requests carry only transcripts. Recordings restored from
	 * this device stay reachable so they can be removed.
	 */
	audioAvailable: boolean;
	contextFiles: UploadedContextFile[];
	ocrConfigured: boolean;
	transcriptionConfigured: boolean;
	effectiveMaxRecordings: number;
	hasAnyContext: boolean;
	hasAudioRecordings: boolean;
	hasContextFiles: boolean;
	hasPendingOcr: boolean;
	hasTextContext: boolean;
	/**
	 * Takes each chunk of a running recording: stores it on this device with a
	 * persistence scope, and streams it to live transcription when available.
	 */
	handleRecordingChunk: (recording: RecordingInProgress, sequence: number, chunk: Blob) => void;
	/** Starts live transcription of a recording with a realtime model. */
	handleRecordingStart: (recording: RecordingInProgress, stream: MediaStream) => void;
	/**
	 * Text of the recording being made, from its live transcription; null when
	 * it has none and is transcribed after stopping.
	 */
	liveText: string | null;
	prepareSubmission: () => Promise<InputContextSubmission>;
	retryAudioTranscription: (id: string) => void;
	retryContextFileOcr: (id: string) => void;
	/** Replaces an image with a rotated copy and re-runs OCR; returns the new file. */
	rotateContextFile: (
		id: string,
		/** Clockwise turn of the stored image (EXIF already applied). */
		turn: 0 | 90 | 180 | 270,
	) => Promise<UploadedContextFile | null>;
	setAudioRecordings: (recordings: AudioRecording[]) => void;
	setContextFiles: (files: UploadedContextFile[]) => void;
	setContextFileOcrResults: (results: OcrResult[], fileIds?: (string | undefined)[]) => void;
	setTextContext: (textContext: InputContextTextContext) => void;
	textContext: InputContextTextContext;
}
