import type { OcrAdapter } from "@/orpc/scribe/ocr/adapter";
import type { LiveSession, LiveStreamInput } from "@/plugins/audio/live";
import type { TranscriptionAdapter } from "@/plugins/audio/server/transcription/adapter";

/** A stored connection to a service provider, with its secret decrypted. */
export interface ServiceConnection {
	apiKey?: string;
	baseUrl: string;
	/** Non-secret settings, one per declared `options` field. */
	options: Record<string, string>;
}

/** A required, non-secret text field of the connection, stored in provider options. */
interface ServiceOptionField {
	hint?: string;
	key: string;
	label: string;
}

/** A connection the development seed creates from environment variables. */
interface ServiceSeed {
	apiKey: string;
	baseUrl?: string;
	name: string;
	options?: Record<string, string>;
}

interface ServiceProviderBase {
	/** Stored as the provider's protocol; never rename it once connections exist. */
	protocol: string;
	/** Short name on connection cards. */
	label: string;
	/** Option in the "Neuer Provider" dialog. */
	description: string;
	/** Shown below the connection fields in the dialog. */
	hint?: string;
	/** The one model a service offers. Its ID is fixed. */
	model: { displayName: string; id: string };
	apiKey: { label?: string; placeholder?: string; required: boolean };
	baseUrl: {
		/** Used when the admin leaves the field empty; without it the field is required. */
		default?: string;
		label?: string;
		placeholder: string;
		/** Returns the URL to store; throws a user-facing message when it is invalid. */
		normalize?: (url: string) => string;
	};
	options?: ServiceOptionField[];
	/**
	 * Validates the connection without starting billed work. Throws a
	 * user-facing message that never contains document or patient content.
	 */
	check: (connection: ServiceConnection) => Promise<void>;
	/** Development seed: `read` returns a trimmed environment variable or undefined. */
	seed?: (read: (name: string) => string | undefined) => ServiceSeed | null;
}

/** A dedicated OCR service: usable only as Dokumenten-Modell. */
export interface OcrServiceProvider extends ServiceProviderBase {
	kind: "ocr";
	createOcrAdapter: (connection: ServiceConnection) => OcrAdapter;
}

/** A dedicated speech-to-text service: usable only as Audio-Modell. */
export interface TranscriptionServiceProvider extends ServiceProviderBase {
	kind: "transcription";
	createTranscriptionAdapter: (connection: ServiceConnection) => TranscriptionAdapter;
	/**
	 * Realtime dictation: the server opens a session and the browser streams to
	 * it with the opener registered in `providers/live.ts`.
	 */
	live?: {
		end?: (connection: ServiceConnection, sessionId: string) => Promise<void>;
		input: LiveStreamInput;
		start: (connection: ServiceConnection) => Promise<LiveSession>;
	};
}

export type ServiceProvider = OcrServiceProvider | TranscriptionServiceProvider;
