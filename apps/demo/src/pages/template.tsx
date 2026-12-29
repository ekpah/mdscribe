import { applyEvent, fillableTags, letterPieces, shownValues } from "@mdscribe/core/case";
import type { FillEvent, TagValues, Value } from "@mdscribe/core/case";
import { serializeTemplate } from "@mdscribe/core/exchange";
import {
	AiText,
	copyInlineSelection,
	copyToClipboard,
	getRenderedClipboardContent,
	InlineEditingScope,
	InlineFieldsProvider,
	inlineInputs,
	SourcesPanel,
} from "@mdscribe/ui";
import type { InlineFields } from "@mdscribe/ui";
import { Button } from "@repo/design-system/components/ui/button";
import { Card } from "@repo/design-system/components/ui/card";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { cn } from "@repo/design-system/lib/utils";
import {
	Check,
	Copy,
	Ellipsis,
	Eraser,
	FileDown,
	LoaderCircle,
	Paperclip,
	Pencil,
	Sparkles,
	Square,
} from "lucide-react";
import { markdocConfig } from "markdoc-md/config";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import { createContext, Fragment, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { ReactNode, SetStateAction } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

import { CaseFiles, useCase } from "../case";
import { useSession } from "../session";
import type { Template } from "../session";

/** The AI's text for a text changed by hand, while it streams or once it differs. */
const suggestionOf = (layers: TagValues[string], streamed: string | undefined) => {
	if (streamed !== undefined) {
		return streamed;
	}
	return layers.ai !== undefined && layers.ai !== layers.manual ? String(layers.ai) : undefined;
};

/** How an inline field marks its value: typed by hand, or from the AI. */
const originOf = (layers: TagValues[string]) => {
	if (layers.manual !== undefined) {
		return "manual" as const;
	}
	return layers.ai === undefined ? undefined : ("ai" as const);
};
const LETTER = "letter";
const NO_VALUES: TagValues = {};

// The renderer styles its text inline for rich-text copies. On screen the letter uses the app's
// font, in one size with the AI's texts; on touch screens 16px, like the fields in it.
const LETTER_TEXT =
	"prose prose-slate max-w-none [&_article]:font-sans! [&_article]:text-[0.9375rem]! [&_article]:leading-relaxed! pointer-coarse:[&_article]:text-base!";
// An aside is a working view, as in MDScribe: a dashed, muted box that is never copied.
const ASIDE =
	"-mx-3 rounded-md border border-dashed bg-muted/30 px-3 pb-2 text-muted-foreground [&_h2]:text-muted-foreground";
// ✨ and "Kopieren" are small beside a title, but large enough for a finger.
const SECTION_BUTTON = "pointer-coarse:h-9 pointer-coarse:min-w-9";

// Reads the stream of Core's events from `/api/fill`, one JSON object per line.
const readEvents = async function* readEvents(response: Response) {
	const reader = (response.body ?? new ReadableStream())
		.pipeThrough(new TextDecoderStream())
		.getReader();
	let buffer = "";
	for (let next = await reader.read(); !next.done; next = await reader.read()) {
		buffer += next.value;
		const lines = buffer.split("\n");
		buffer = lines.pop() ?? "";
		for (const line of lines.filter((candidate) => candidate.trim())) {
			yield JSON.parse(line) as FillEvent;
		}
	}
};

/** What a page shows for the `ai` tag named `name`: its text field, or its text for copying. */
type RenderAi = (name: string, inline: boolean) => ReactNode;
const AiSlot = createContext<RenderAi>(() => null);

/**
 * `letterPieces` writes each `ai` tag as `{% ai name="…" /%}`, so Markdoc renders it where it
 * stands, also inside a `switch` or `condition` case, and only while that case is selected.
 */
const LetterAi = ({ inline, name }: { inline?: boolean; name: string }) =>
	useContext(AiSlot)(name, Boolean(inline));
const LETTER_CONFIG: typeof markdocConfig = {
	...markdocConfig,
	tags: {
		...markdocConfig.tags,
		ai: {
			attributes: {
				inline: { type: Boolean },
				name: { required: true, type: String },
			},
			render: "LetterAi",
			selfClosing: true,
		},
	},
};
const LETTER_COMPONENTS = { ...inlineInputs, LetterAi };

/**
 * The one page for a template: its text, where the fixed parts stand as written and only the
 * tags are edited, and the current case's sources on the right. "Brief füllen" fills every tag
 * through `/api/fill`; each `{% section %}` has ✨, which fills its tags, and "Kopieren", which
 * copies its content without the title. The case keeps the values, so they outlast the page.
 */
export const TemplatePage = ({ template }: { template: Template }) => {
	const { isAdmin } = useSession().user;
	const { background, entries, letters, setBackground, setLetter } = useCase();
	const documents = entries.flatMap((entry) => (entry.document ? [entry.document] : []));
	const values = letters[template.id] ?? NO_VALUES;
	const onValuesChange = useCallback(
		(action: SetStateAction<TagValues>) => setLetter(template.id, action),
		[setLetter, template.id],
	);
	// Photos wait until they are turned upright and their OCR is started, as in MDScribe.
	const blocked = [
		entries.some((entry) => entry.status === "awaiting-alignment") &&
			"Erst die Fotos ausrichten und ihre OCR starten.",
		entries.some((entry) => entry.status === "pending") && "Die Dateien werden noch gelesen …",
		!background.trim() &&
			documents.length === 0 &&
			"Gib erst Hintergrund ein oder lade Dateien hoch.",
	].find((reason) => typeof reason === "string");
	const tags = useMemo(() => fillableTags(template.content), [template.content]);
	const pieces = useMemo(() => letterPieces(template.content), [template.content]);
	const [copied, setCopied] = useState<string | null>(null);
	const [running, setRunning] = useState<string | null>(null);
	// On phones the sources fold away, so the letter shows; wider screens always show them.
	const [sourcesOpen, setSourcesOpen] = useState(() => !background.trim() && entries.length === 0);
	const [streaming, setStreaming] = useState<Record<string, string>>({});
	const abort = useRef<AbortController | null>(null);
	const letterCopyRef = useRef<HTMLDivElement>(null);
	const partCopyRefs = useRef<(HTMLDivElement | null)[]>([]);

	const shown = useMemo(() => shownValues(values), [values]);
	const variables = Object.fromEntries(
		Object.entries(shown).map(([name, { value }]) => [name, value]),
	);
	const sectionTags = (id: string) =>
		tags.filter((tag) => tag.sections.includes(id)).map((tag) => tag.name);

	const setManual = useCallback(
		(key: string, value: unknown) =>
			onValuesChange((current) => ({
				...current,
				[key]: { ...current[key], manual: value as Value },
			})),
		[onValuesChange],
	);
	// Drops what was typed by hand, so the AI's value shows again.
	const dropManual = useCallback(
		(key: string) =>
			onValuesChange((current) => ({
				...current,
				[key]: { ...current[key], manual: undefined },
			})),
		[onValuesChange],
	);
	const fields = useMemo<InlineFields>(
		() => ({
			clearValue: dropManual,
			setValue: setManual,
			showSources: () => null,
			states: Object.fromEntries(
				Object.entries(values).map(([key, layers]) => [
					key,
					{
						source: originOf(layers),
						suggestion:
							layers.manual !== undefined && layers.ai !== undefined && layers.ai !== layers.manual
								? { source: "ai" as const, value: layers.ai }
								: undefined,
						suggestionLabel: "Neuer KI-Wert",
					},
				]),
			),
		}),
		[dropManual, setManual, values],
	);

	const run = async (key: string, only?: string[]) => {
		const controller = new AbortController();
		abort.current = controller;
		setRunning(key);
		setSourcesOpen(false);
		setStreaming({});
		const failed: FillEvent[] = [];
		try {
			const response = await fetch("/api/fill", {
				body: JSON.stringify({ background, documents, only, templateId: template.id, values }),
				headers: { "content-type": "application/json" },
				method: "POST",
				signal: controller.signal,
			});
			if (!response.ok) {
				throw new Error(await response.text());
			}
			for await (const event of readEvents(response)) {
				if (event.type === "delta") {
					setStreaming((current) => ({
						...current,
						[event.tag]: (current[event.tag] ?? "") + event.text,
					}));
				} else if (event.type === "values") {
					onValuesChange((current) => applyEvent({ background, values: current }, event).values);
					setStreaming((current) =>
						Object.fromEntries(
							Object.entries(current).filter(([tag]) => !event.tags.includes(tag)),
						),
					);
				} else {
					failed.push(event);
				}
			}
			const missing = failed.flatMap((event) => (event.type === "error" ? event.tags : []));
			const missingFields = tags.some((tag) => tag.kind === "field" && missing.includes(tag.name));
			const missingTexts = tags.filter((tag) => tag.kind === "ai" && missing.includes(tag.name));
			if (missing.length > 0) {
				toast.error(
					`Nicht gefüllt: ${[
						missingFields ? "die Werte" : "",
						missingTexts.length === 1 ? "ein Text" : "",
						missingTexts.length > 1 ? `${missingTexts.length} Texte` : "",
					]
						.filter(Boolean)
						.join(" und ")}. Der Rest steht im Brief.`,
					{ description: failed[0]?.type === "error" ? failed[0].message : undefined },
				);
			}
		} catch (error) {
			if (!controller.signal.aborted) {
				toast.error("Füllen fehlgeschlagen. Der Brief bleibt, wie er war.", {
					description: error instanceof Error ? error.message : undefined,
				});
			}
		} finally {
			setStreaming({});
			setRunning(null);
			abort.current = null;
		}
	};
	const canFill = !running && !blocked;

	const copy = async (key: string, element: HTMLElement | null | undefined) => {
		if (element && (await copyToClipboard(getRenderedClipboardContent(element)))) {
			setCopied(key);
			setTimeout(() => setCopied((current) => (current === key ? null : current)), 2000);
		}
	};
	// The copied letter: one document, each section under its title as a heading.
	const letterMarkdown = pieces
		.filter((piece) => !piece.aside)
		.map((piece) =>
			piece.id === undefined ? piece.markdoc : `## ${piece.title}\n\n${piece.markdoc}`,
		)
		.join("\n\n");

	const instructions = useMemo(
		() =>
			new Map(
				tags.flatMap((tag) => (tag.kind === "ai" ? [[tag.name, tag.instruction] as const] : [])),
			),
		[tags],
	);
	const renderAi = useCallback<RenderAi>(
		(name, inline) => {
			const layers = values[name] ?? {};
			return (
				<AiText
					inline={inline}
					instruction={instructions.get(name) ?? ""}
					onAccept={() => dropManual(name)}
					onChange={(text) => setManual(name, text)}
					onReject={() =>
						onValuesChange((current) => ({
							...current,
							[name]: { ...current[name], ai: undefined },
						}))
					}
					// A text changed by hand stays; the new AI text arrives beneath it as a suggestion.
					streaming={layers.manual === undefined ? streaming[name] : undefined}
					suggestion={
						layers.manual === undefined ? undefined : suggestionOf(layers, streaming[name])
					}
					text={String(shown[name]?.value ?? "")}
				/>
			);
		},
		[dropManual, instructions, onValuesChange, setManual, shown, streaming, values],
	);
	// Copied, a text is what it shows: inside a sentence as it stands, otherwise as Markdown.
	const copiedAi = useCallback<RenderAi>(
		(name, inline) => {
			const text = String(shown[name]?.value ?? "");
			return inline || !text ? (
				text
			) : (
				<DynamicMarkdocRenderer className="" layout="template" markdocContent={text} />
			);
		},
		[shown],
	);

	return (
		<main className="flex min-h-0 w-full flex-1 flex-col px-3 py-2">
			<div className="flex h-10 shrink-0 items-center gap-2">
				<h1 className="mr-auto truncate font-semibold text-lg">{template.title}</h1>
				<Button onClick={() => copy(LETTER, letterCopyRef.current)} size="sm" variant="outline">
					{copied === LETTER ? (
						<Check aria-hidden className="size-4" />
					) : (
						<Copy aria-hidden className="size-4" />
					)}
					<span className="max-sm:sr-only">Brief kopieren</span>
				</Button>
				<DropdownMenu>
					<DropdownMenuTrigger
						render={<Button aria-label="Weitere Aktionen" size="icon-sm" variant="ghost" />}
					>
						<Ellipsis aria-hidden className="size-4" />
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" className="w-56">
						<DropdownMenuItem
							disabled={Object.keys(values).length === 0 || Boolean(running)}
							onClick={() => onValuesChange({})}
						>
							<Eraser aria-hidden className="size-4" />
							Alle Eingaben leeren
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={async () => {
								await navigator.clipboard.writeText(serializeTemplate(template));
								toast.success(
									"Vorlage kopiert. Sie lässt sich in jeder MDScribe-Installation einfügen.",
								);
							}}
						>
							<FileDown aria-hidden className="size-4" />
							Vorlage kopieren
						</DropdownMenuItem>
						{isAdmin ? (
							<DropdownMenuItem render={<Link href={`/templates/${template.id}/edit`} />}>
								<Pencil aria-hidden className="size-4" />
								Vorlage bearbeiten
							</DropdownMenuItem>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
			{/* The letter on the left; its sources on the right, on phones above it. */}
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto py-2 lg:grid-cols-[minmax(0,1fr)_24rem] lg:overflow-hidden">
				<div className="flex flex-col gap-2 lg:min-h-0">
					<Card className="relative flex flex-col lg:min-h-0 lg:flex-1">
						<div className="p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
							<InlineFieldsProvider value={fields}>
								<InlineEditingScope>
									<AiSlot.Provider value={renderAi}>
										<div className="flex flex-col gap-4" onCopy={copyInlineSelection}>
											{pieces.map((piece, index) => {
												const segments = (
													<DynamicMarkdocRenderer
														className={LETTER_TEXT}
														components={LETTER_COMPONENTS}
														config={LETTER_CONFIG}
														layout="template"
														markdocContent={piece.markdoc}
														onVariableChange={setManual}
														variables={variables}
													/>
												);
												if (piece.id === undefined) {
													// oxlint-disable-next-line react/no-array-index-key -- parts have no other identity
													return <Fragment key={index}>{segments}</Fragment>;
												}
												const only = sectionTags(piece.id);
												return (
													// oxlint-disable-next-line react/no-array-index-key -- section ids may repeat
													<section
														aria-label={piece.title}
														className={cn("flex flex-col gap-2", piece.aside && ASIDE)}
														data-markdoc-aside={piece.aside ? "" : undefined}
														key={index}
													>
														<div className="mt-2 flex items-center gap-1 border-b border-border/40 pb-0.5">
															<h2 className="mr-auto min-w-0 font-semibold text-[0.9375rem] text-foreground pointer-coarse:text-base">
																{piece.title}
															</h2>
															{piece.aside ? (
																<span
																	className="rounded-sm border border-dashed px-1.5 text-muted-foreground text-xs"
																	title="Wird beim Kopieren weggelassen"
																>
																	Arbeitsansicht
																</span>
															) : null}
															{only.length > 0 ? (
																<Button
																	aria-label={`${piece.title} mit KI füllen`}
																	className={SECTION_BUTTON}
																	disabled={!canFill}
																	onClick={() => run(piece.id ?? "", only)}
																	size="icon-xs"
																	title={blocked ?? `${piece.title} mit KI füllen`}
																	variant="ghost"
																>
																	{running === piece.id ? (
																		<LoaderCircle
																			aria-hidden
																			className="animate-spin text-solarized-blue"
																		/>
																	) : (
																		<Sparkles aria-hidden className="text-solarized-blue" />
																	)}
																</Button>
															) : null}
															{piece.aside ? null : (
																<Button
																	className={cn(SECTION_BUTTON, "text-muted-foreground")}
																	onClick={() => copy(String(index), partCopyRefs.current[index])}
																	size="xs"
																	title={`${piece.title} ohne Überschrift kopieren`}
																	variant="ghost"
																>
																	{copied === String(index) ? (
																		<Check aria-hidden />
																	) : (
																		<Copy aria-hidden />
																	)}
																	Kopieren
																</Button>
															)}
														</div>
														{segments}
													</section>
												);
											})}
										</div>
									</AiSlot.Provider>
									{/* The copied text: the same rendering without input controls. It must not
									    carry `hidden` itself, or its text would lose every line break. */}
									<AiSlot.Provider value={copiedAi}>
										<div hidden>
											<div ref={letterCopyRef}>
												<DynamicMarkdocRenderer
													components={LETTER_COMPONENTS}
													config={LETTER_CONFIG}
													layout="template"
													markdocContent={letterMarkdown}
													variables={variables}
												/>
											</div>
											{pieces.map((piece, index) => (
												<div
													// oxlint-disable-next-line react/no-array-index-key -- as above
													key={index}
													ref={(element) => {
														partCopyRefs.current[index] = element;
													}}
												>
													<DynamicMarkdocRenderer
														components={LETTER_COMPONENTS}
														config={LETTER_CONFIG}
														layout="template"
														markdocContent={piece.markdoc}
														variables={variables}
													/>
												</div>
											))}
										</div>
									</AiSlot.Provider>
								</InlineEditingScope>
							</InlineFieldsProvider>
						</div>
					</Card>
					<p className="text-center text-muted-foreground text-xs">
						Ein KI-Entwurf. Prüfe jede Angabe vor der Verwendung.
					</p>
				</div>
				<div className="flex flex-col gap-2 max-lg:order-first lg:min-h-0">
					<SourcesPanel
						background={background}
						notice={
							<>
								<strong>Datenschutz:</strong> Der Fall wird nicht gespeichert und geht nur an das
								KI-Modell dieser Installation.
							</>
						}
						onBackgroundChange={setBackground}
						onOpenChange={setSourcesOpen}
						open={sourcesOpen}
						panels={[
							{
								description: "Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.",
								filled: entries.length > 0,
								icon: <Paperclip aria-hidden className="size-3.5" />,
								id: "files",
								panel: <CaseFiles />,
								title: "Dateien",
							},
						]}
					/>
					{tags.length > 0 && running ? (
						<Button
							className="w-full"
							onClick={() => abort.current?.abort()}
							size="lg"
							variant="outline"
						>
							<Square aria-hidden className="size-4" />
							Abbrechen
						</Button>
					) : null}
					{tags.length > 0 && !running ? (
						<Button
							className="w-full"
							disabled={!canFill}
							onClick={() => run(LETTER)}
							size="lg"
							title={blocked}
						>
							<Sparkles aria-hidden className="size-4" />
							Brief füllen
						</Button>
					) : null}
					{blocked && !running && tags.length > 0 ? (
						<p className="text-center text-muted-foreground text-xs">{blocked}</p>
					) : null}
				</div>
			</div>
		</main>
	);
};
