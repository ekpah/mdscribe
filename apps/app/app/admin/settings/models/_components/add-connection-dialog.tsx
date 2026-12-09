"use client";

import { Button } from "@repo/design-system/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@repo/design-system/components/ui/dialog";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@repo/design-system/components/ui/select";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Plus, ShieldCheck } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { ChangeEvent } from "react";
import { toast } from "sonner";

import { normalizeProviderBaseUrl, PROVIDER_BASE_URL_ERROR_MESSAGE } from "@/lib/openai-compatible";
import { orpc } from "@/lib/orpc";

const PROTOCOLS = [
	{
		label: "OpenAI-kompatibel (llama.cpp / vLLM / LM Studio)",
		value: "openai-compatible",
	},
	{ label: "OCR HTTP (selbst gehostet)", value: "ocr-http" },
	{ label: "Mistral OCR (native Dokumenten-API)", value: "mistral-ocr" },
	{ label: "Privatemode OCR (verschlüsselt, DeepSeek OCR 2)", value: "privatemode-ocr" },
	{ label: "Corti Speech-to-Text (medizinisches Diktat)", value: "corti" },
	{ label: "OpenRouter", value: "openrouter" },
	{ label: "Vercel AI Gateway", value: "vercel-ai-gateway" },
	{ label: "OpenAI", value: "openai" },
	{ label: "Anthropic", value: "anthropic" },
	{ label: "Tinfoil (vertrauliche Inferenz)", value: "tinfoil" },
	{ label: "Cloudflare Workers AI", value: "workers-ai" },
] as const;

const BASE_URL_PLACEHOLDERS: Record<string, string> = {
	corti: "https://api.eu.corti.app/v2",
	"mistral-ocr": "https://api.mistral.ai/v1",
	"ocr-http": "http://localhost:8000/ocr",
	"openai-compatible": "http://localhost:11434/v1",
	"privatemode-ocr": "https://api.privatemode.ai",
	tinfoil: "https://inference.tinfoil.sh/v1",
	"vercel-ai-gateway": "https://ai-gateway.vercel.sh/v4/ai",
	"workers-ai": "Cloudflare Account-ID (32 Zeichen)",
};

const normalizeMaybeBaseUrl = (value: string): string | undefined => {
	const trimmed = value.trim();
	if (!trimmed) {
		return undefined;
	}
	// Called during render while the user is still typing (e.g. "http://"),
	// so swallow the in-progress parse error here. Validation is surfaced
	// when the provider is actually checked/submitted.
	try {
		return normalizeProviderBaseUrl(trimmed);
	} catch {
		return undefined;
	}
};

export const AddProviderDialog = () => {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [protocol, setProtocol] = useState<string>("openai-compatible");
	const [baseUrl, setBaseUrl] = useState("");
	const [apiKey, setApiKey] = useState("");
	const [clientId, setClientId] = useState("");
	const [validated, setValidated] = useState(false);

	const queryClient = useQueryClient();
	const listKey = orpc.admin.providers.connections.list.queryOptions().queryKey;

	const providerPayload = useMemo(() => {
		// Workers AI asks for the account ID in the URL field; the server keeps a URL template.
		if (protocol === "workers-ai") {
			return {
				apiKey: apiKey.trim() || undefined,
				baseUrl: undefined,
				name: name.trim(),
				options: { accountId: baseUrl.trim() },
				protocol: protocol as (typeof PROTOCOLS)[number]["value"],
			};
		}
		let normalizedBaseUrl: string | undefined;
		if (baseUrl.trim()) {
			normalizedBaseUrl = protocol === "ocr-http" ? baseUrl.trim() : normalizeMaybeBaseUrl(baseUrl);
		}

		// Corti's OAuth client ID is not secret; the client secret is the key.
		const options: Record<string, string> | undefined =
			protocol === "corti" ? { clientId: clientId.trim() } : undefined;
		return {
			apiKey: apiKey.trim() || undefined,
			baseUrl: normalizedBaseUrl,
			name: name.trim(),
			options,
			protocol: protocol as (typeof PROTOCOLS)[number]["value"],
		};
	}, [name, protocol, baseUrl, apiKey, clientId]);

	const handleReset = useCallback(() => {
		setName("");
		setProtocol("openai-compatible");
		setBaseUrl("");
		setApiKey("");
		setClientId("");
		setValidated(false);
		setOpen(false);
	}, []);

	const checkMutation = useMutation({
		mutationFn: () =>
			orpc.admin.providers.connections.previewModels.call({
				apiKey: providerPayload.apiKey,
				baseUrl: providerPayload.baseUrl,
				options: providerPayload.options,
				protocol: providerPayload.protocol,
			}),
		onError: (error) => {
			setValidated(false);
			toast.error(error instanceof Error ? error.message : "Validierung fehlgeschlagen");
		},
		onSuccess: (data) => {
			setValidated(true);
			toast.success("Provider validiert", {
				description: `${data.models.length} Modelle gefunden`,
			});
		},
	});

	const createMutation = useMutation({
		mutationFn: () =>
			orpc.admin.providers.connections.create.call({
				apiKey: providerPayload.apiKey,
				baseUrl: providerPayload.baseUrl,
				name: providerPayload.name,
				options: providerPayload.options,
				protocol: providerPayload.protocol,
			}),
		onError: (error) => {
			toast.error(error instanceof Error ? error.message : "Fehler beim Erstellen");
		},
		onSuccess: async (result) => {
			await queryClient.invalidateQueries({ queryKey: listKey });
			toast.success("Provider erstellt", {
				description: `${result.modelCount} Modelle synchronisiert`,
			});
			handleReset();
		},
	});

	const handleFieldChange = useCallback((setter: (value: string) => void, value: string) => {
		setter(value);
		setValidated(false);
	}, []);

	const handleNameChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleFieldChange(setName, event.target.value);
		},
		[handleFieldChange],
	);

	const handleProtocolChange = useCallback(
		(value: string) => {
			handleFieldChange(setProtocol, value);
		},
		[handleFieldChange],
	);

	const handleBaseUrlChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleFieldChange(setBaseUrl, event.target.value);
		},
		[handleFieldChange],
	);

	const handleApiKeyChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleFieldChange(setApiKey, event.target.value);
		},
		[handleFieldChange],
	);

	const handleClientIdChange = useCallback(
		(event: ChangeEvent<HTMLInputElement>) => {
			handleFieldChange(setClientId, event.target.value);
		},
		[handleFieldChange],
	);

	const handleCheck = useCallback(() => {
		if (!providerPayload.name) {
			toast.error("Bitte einen Namen eingeben");
			return;
		}
		if (providerPayload.protocol === "openai-compatible" && !providerPayload.baseUrl) {
			toast.error("OpenAI-kompatible Provider benoetigen eine Base URL (inkl. /v1)");
			return;
		}
		if (providerPayload.protocol === "ocr-http" && !providerPayload.baseUrl) {
			toast.error("OCR HTTP Provider benötigen einen vollständigen OCR-Endpunkt (inkl. /ocr)");
			return;
		}

		if (
			providerPayload.protocol === "workers-ai" &&
			!(providerPayload.options?.accountId && providerPayload.apiKey)
		) {
			toast.error("Workers AI benötigt Account-ID und API-Token");
			return;
		}

		if (providerPayload.protocol === "corti" && !(clientId.trim() && apiKey.trim())) {
			toast.error("Corti benötigt Client-ID und Client-Secret");
			return;
		}

		if (
			providerPayload.protocol !== "workers-ai" &&
			baseUrl.trim() &&
			!normalizeMaybeBaseUrl(baseUrl)
		) {
			toast.error(PROVIDER_BASE_URL_ERROR_MESSAGE);
			return;
		}

		checkMutation.mutate();
	}, [apiKey, baseUrl, checkMutation, clientId, providerPayload]);

	const handleCreate = useCallback(() => {
		if (!validated) {
			toast.error("Bitte zuerst die Verbindung prüfen");
			return;
		}
		createMutation.mutate();
	}, [createMutation, validated]);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogTrigger
				render={
					<Button size="sm">
						<Plus className="mr-1.5 h-4 w-4" />
						Provider hinzufügen
					</Button>
				}
			/>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Neuer Provider</DialogTitle>
					<DialogDescription>
						Erst prüfen, dann speichern. Beim Erstellen werden alle Modelle synchronisiert.
					</DialogDescription>
				</DialogHeader>

				<div className="space-y-4 py-4">
					<div className="space-y-2">
						<Label htmlFor="provider-name">Name</Label>
						<Input
							id="provider-name"
							placeholder="z.B. OpenRouter oder Local llama.cpp"
							value={name}
							onChange={handleNameChange}
						/>
					</div>

					<div className="space-y-2">
						<Label>Protokoll</Label>
						<Select value={protocol} onValueChange={handleProtocolChange}>
							<SelectTrigger>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{PROTOCOLS.map((entry) => (
									<SelectItem key={entry.value} value={entry.value}>
										{entry.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					{protocol === "tinfoil" && (
						<div className="flex items-start gap-2 rounded-md border border-solarized-green/30 bg-solarized-green/10 px-3 py-2 text-solarized-green text-xs">
							<ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
							<span>
								Tinfoil führt Modelle in verifizierbaren Secure Enclaves aus. Anfragen werden
								Ende-zu-Ende bis in die Enclave verschlüsselt; die Hardware-Attestierung wird bei
								jeder Verbindung geprüft. Auch der Betreiber kann Eingaben nicht mitlesen.
							</span>
						</div>
					)}

					<div className="space-y-2">
						<Label htmlFor="provider-url">
							{{ "ocr-http": "OCR-Endpunkt", "workers-ai": "Account-ID" }[protocol] ?? "Base URL"}
							{protocol === "openai-compatible" ||
							protocol === "ocr-http" ||
							protocol === "workers-ai"
								? " (erforderlich)"
								: " (optional)"}
						</Label>
						<Input
							id="provider-url"
							placeholder={BASE_URL_PLACEHOLDERS[protocol] ?? "https://api.openai.com/v1"}
							value={baseUrl}
							onChange={handleBaseUrlChange}
						/>
					</div>

					{protocol === "corti" && (
						<div className="space-y-2">
							<Label htmlFor="provider-client-id">Client-ID (erforderlich)</Label>
							<Input
								id="provider-client-id"
								autoComplete="off"
								value={clientId}
								onChange={handleClientIdChange}
							/>
							<p className="text-solarized-base01 text-xs">
								API-Client aus der Corti Console. Die Region ergibt sich aus der Base URL (eu oder
								us). Jede Aufnahme wird nach der Transkription bei Corti gelöscht.
							</p>
						</div>
					)}

					<div className="space-y-2">
						<Label htmlFor="provider-key">
							{protocol === "corti" ? "Client-Secret" : "API Key"} (
							{[
								"corti",
								"mistral-ocr",
								"privatemode-ocr",
								"vercel-ai-gateway",
								"workers-ai",
							].includes(protocol)
								? "erforderlich"
								: "optional"}
							)
						</Label>
						<Input
							id="provider-key"
							type="password"
							placeholder={protocol === "corti" ? "" : "sk-..."}
							value={apiKey}
							onChange={handleApiKeyChange}
						/>
					</div>

					{validated && (
						<div className="flex items-center gap-2 rounded-md border border-solarized-green/30 bg-solarized-green/10 px-3 py-2 text-sm text-solarized-green">
							<CheckCircle2 className="h-4 w-4" />
							Verbindung geprüft. Erstellung freigegeben.
						</div>
					)}
				</div>

				<DialogFooter className="gap-2">
					<Button variant="outline" onClick={handleReset}>
						Abbrechen
					</Button>
					<Button
						variant="secondary"
						onClick={handleCheck}
						disabled={checkMutation.isPending || createMutation.isPending}
					>
						{checkMutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
						Verbindung prüfen
					</Button>
					<Button onClick={handleCreate} disabled={!validated || createMutation.isPending}>
						{createMutation.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
						Erstellen
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

// Backward-compatible export during migration of import sites.
