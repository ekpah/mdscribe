import { cortiProvider } from "./corti";
import { datalabOcrProvider } from "./datalab-ocr";
import { mistralOcrProvider } from "./mistral-ocr";
import { ocrHttpProvider } from "./ocr-http";
import { privatemodeOcrProvider } from "./privatemode-ocr";
import type { ServiceProvider } from "./types";

/**
 * Every dedicated OCR and speech-to-text service the app offers. A provider
 * owns its folder; removing one means deleting the folder and its line here
 * (and in `live.ts` if it streams live). Core only uses this registry.
 */
const SERVICE_PROVIDERS: readonly ServiceProvider[] = [
	ocrHttpProvider,
	mistralOcrProvider,
	privatemodeOcrProvider,
	datalabOcrProvider,
	cortiProvider,
];

const byProtocol = new Map(SERVICE_PROVIDERS.map((provider) => [provider.protocol, provider]));

export const listServiceProviders = () => SERVICE_PROVIDERS;

/** The service behind a stored protocol; undefined for LLM protocols and removed services. */
export const getServiceProvider = (protocol: string): ServiceProvider | undefined =>
	byProtocol.get(protocol);
