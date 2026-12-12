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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
	{ label: "OpenRouter", value: "openrouter" },
	{ label: "Vercel AI Gateway", value: "vercel-ai-gateway" },
	{ label: "OpenAI", value: "openai" },
	{ label: "Anthropic", value: "anthropic" },
	{ label: "Tinfoil (vertrauliche Inferenz)", value: "tinfoil" },
	{ label: "Cloudflare Workers AI", value: "workers-ai" },
] as const;

const BASE_URL_PLACEHOLDERS: Record<string, string> = {
	"openai-compatible": "http://localhost:11434/v1",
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

type ServiceEntry = Awaited<
	ReturnType<typeof orpc.admin.providers.connections.services.call>
>[number];

/** Labels and requirements of the URL and key fields: a service's own, else the LLM protocol's. */
const getConnectionFields = (protocol: string, service: ServiceEntry | undefined) =>
	service ?? {
		apiKey: {
			label: "API Key",
			placeholder: "sk-...",
			required: ["vercel-ai-gateway", "workers-ai"].includes(protocol),
		},
		baseUrl: {
			label: protocol === "workers-ai" ? "Account-ID" : "Base URL",
			placeholder: BASE_URL_PLACEHOLDERS[protocol] ?? "https://api.openai.com/v1",
			required: protocol === "openai-compatible" || protocol === "workers-ai",
		},
	};

/** The first required service field left empty, checked before asking the server. */
const getMissingServiceField = (
	service: ServiceEntry,
	payload: { apiKey?: string; baseUrl?: string; options?: Record<string, string> },
): string | undefined => {
	if (service.baseUrl.required && !payload.baseUrl) {
		return service.baseUrl.label;
	}
	const option = service.options.find(({ key }) => !payload.options?.[key]);
	if (option) {
		return option.label;
	}
	return service.apiKey.required && !payload.apiKey ? service.apiKey.label : undefined;
};

export const AddProviderDialog = () => {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [protocol, setProtocol] = useState<string>("openai-compatible");
	const [baseUrl, setBaseUrl] = useState("");
	const [apiKey, setApiKey] = useState("");
	const [serviceOptions, setServiceOptions] = useState<Record<string, string>>({});
	const [validated, setValidated] = useState(false);

	const queryClient = useQueryClient();
	const listKey = orpc.admin.providers.connections.list.queryOptions().queryKey;
	// OCR and speech-to-text services describe their own connection fields.
	const { data: services = [] } = useQuery(
		orpc.admin.providers.connections.services.queryOptions(),
	);
	const service = services.find((entry) => entry.protocol === protocol);
	const fields = getConnectionFields(protocol, service);

	const providerPayload = useMemo(() => {
		// Workers AI asks for the account ID in the URL field; the server keeps a URL template.
		if (protocol === "workers-ai") {
			return {
				apiKey: apiKey.trim() || undefined,
				baseUrl: undefined,
				name: name.trim(),
				options: { accountId: baseUrl.trim() },
				protocol,
			};
		}
		let normalizedBaseUrl: string | undefined;
		if (baseUrl.trim()) {
			// Services normalize their own URL on the server, such as a full OCR endpoint.
			normalizedBaseUrl = service ? baseUrl.trim() : normalizeMaybeBaseUrl(baseUrl);
		}
		// A service's non-secret fields, such as an OAuth client ID, go into options.
		const options = service
			? Object.fromEntries(
					service.options.map(({ key }) => [key, serviceOptions[key]?.trim() ?? ""]),
				)
			: undefined;
		return {
			apiKey: apiKey.trim() || undefined,
			baseUrl: normalizedBaseUrl,
			name: name.trim(),
			options,
			protocol,
		};
	}, [name, protocol, baseUrl, apiKey, service, serviceOptions]);

	const handleReset = useCallback(() => {
		setName("");
		setProtocol("openai-compatible");
		setBaseUrl("");
		setApiKey("");
		setServiceOptions({});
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

	const handleServiceOptionChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
		const { name: key, value } = event.target;
		setServiceOptions((current) => ({ ...current, [key]: value }));
		setValidated(false);
	}, []);

	const handleCheck = useCallback(() => {
		if (!providerPayload.name) {
			toast.error("Bitte einen Namen eingeben");
			return;
		}
		if (providerPayload.protocol === "openai-compatible" && !providerPayload.baseUrl) {
			toast.error("OpenAI-kompatible Provider benoetigen eine Base URL (inkl. /v1)");
			return;
		}
		const missingField = service && getMissingServiceField(service, providerPayload);
		if (service && missingField) {
			toast.error(`${service.description}: ${missingField} erforderlich`);
			return;
		}

		if (
			providerPayload.protocol === "workers-ai" &&
			!(providerPayload.options?.accountId && providerPayload.apiKey)
		) {
			toast.error("Workers AI benötigt Account-ID und API-Token");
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
	}, [baseUrl, checkMutation, providerPayload, service]);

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
								{services.map((entry) => (
									<SelectItem key={entry.protocol} value={entry.protocol}>
										{entry.description}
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
							{fields.baseUrl.label}
							{fields.baseUrl.required ? " (erforderlich)" : " (optional)"}
						</Label>
						<Input
							id="provider-url"
							placeholder={fields.baseUrl.placeholder}
							value={baseUrl}
							onChange={handleBaseUrlChange}
						/>
					</div>

					{service?.options.map((field) => (
						<div key={field.key} className="space-y-2">
							<Label htmlFor={`provider-option-${field.key}`}>{field.label} (erforderlich)</Label>
							<Input
								id={`provider-option-${field.key}`}
								name={field.key}
								autoComplete="off"
								value={serviceOptions[field.key] ?? ""}
								onChange={handleServiceOptionChange}
							/>
							{field.hint && <p className="text-solarized-base01 text-xs">{field.hint}</p>}
						</div>
					))}

					<div className="space-y-2">
						<Label htmlFor="provider-key">
							{fields.apiKey.label} ({fields.apiKey.required ? "erforderlich" : "optional"})
						</Label>
						<Input
							id="provider-key"
							type="password"
							placeholder={fields.apiKey.placeholder}
							value={apiKey}
							onChange={handleApiKeyChange}
						/>
					</div>

					{service?.hint && <p className="text-solarized-base01 text-xs">{service.hint}</p>}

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
