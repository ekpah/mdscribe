"use client";

import { letterParts } from "@mdscribe/core/sections";
import { Button } from "@repo/design-system/components/ui/button";
import { Card } from "@repo/design-system/components/ui/card";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { Check, Copy, Ellipsis, Eraser, FileDown, Pencil, Sparkles } from "lucide-react";
import { parseMarkdocToInputs } from "markdoc-md/parse";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import type { VariableValue } from "markdoc-md/react";
import { Fragment, useCallback, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { toast } from "sonner";

import { useNavigation } from "./navigation";
import { SourcesPanel } from "./sources-panel";
import type { SourcePanel } from "./sources-panel";
import type { InlineFields } from "./template-inputs";
import {
	copyInlineSelection,
	copyToClipboard,
	getRenderedClipboardContent,
	InlineEditingScope,
	InlineFieldsProvider,
	InlineKeyboardBar,
	inlineInputComponents,
} from "./template-inputs";

/** A template in a list or a link, such as the sidebar's. */
export interface TemplateLink {
	id: string;
	title: string;
}

/** What the letter holds: the value of each tag, by name. */
export type LetterValues = Record<string, VariableValue>;

const NO_PANELS: SourcePanel[] = [];
const LETTER = "letter";
const FILL_LATER = "Füllen mit KI folgt im nächsten Schritt.";

/**
 * The one page for a template, the Arbeitsplatz: the letter as flowing text, where the
 * fixed text stands as written and only the tags are edited, and the case's sources on the
 * right. Each `{% section %}` has its title, ✨ when it has tags, and "Kopieren", which copies
 * its content without the title. The host keeps the values and the sources, so they can
 * outlast the page.
 */
export const LetterPage = ({
	background,
	canEdit,
	exportText,
	onBackgroundChange,
	onValuesChange,
	panels = NO_PANELS,
	template,
	values,
}: {
	background: string;
	/** Shows the link to the template's editor at `/templates/<id>/edit`. */
	canEdit: boolean;
	/** The template in the exchange format, for "Vorlage kopieren". */
	exportText: string;
	onBackgroundChange: (background: string) => void;
	onValuesChange: Dispatch<SetStateAction<LetterValues>>;
	/** The context plugins' tabs in the Quellen box. */
	panels?: SourcePanel[];
	template: TemplateLink & { content: string };
	values: LetterValues;
}) => {
	const { Link } = useNavigation();
	const parts = useMemo(
		() =>
			letterParts(template.content).map((part) => ({
				...part,
				hasTags: parseMarkdocToInputs(part.content).length > 0,
			})),
		[template.content],
	);
	// The copied letter: one document, each section under its title as a heading.
	const letterMarkdown = parts
		.map((part) => (part.id === undefined ? part.content : `## ${part.title}\n\n${part.content}`))
		.join("\n\n");
	const [activeInput, setActiveInput] = useState<string | null>(null);
	const [copied, setCopied] = useState<string | null>(null);
	const letterCopyRef = useRef<HTMLDivElement>(null);
	const partCopyRefs = useRef<(HTMLDivElement | null)[]>([]);

	const setValue = useCallback(
		(key: string, value: unknown) =>
			onValuesChange((current) => ({ ...current, [key]: value as VariableValue })),
		[onValuesChange],
	);
	const fields = useMemo<InlineFields>(
		() => ({
			// Clearing a calculation's override resumes its formula.
			clearValue: (key) =>
				onValuesChange((current) =>
					Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)),
				),
			setValue,
			// Values are typed here; none has sources to show yet.
			showSources: () => null,
			states: Object.fromEntries(
				Object.keys(values).map((key) => [key, { source: "manual" as const }]),
			),
		}),
		[onValuesChange, setValue, values],
	);

	const copy = async (key: string, element: HTMLElement | null | undefined) => {
		if (element && (await copyToClipboard(getRenderedClipboardContent(element)))) {
			setCopied(key);
			setTimeout(() => setCopied((current) => (current === key ? null : current)), 2000);
		}
	};

	return (
		<>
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
							disabled={Object.keys(values).length === 0}
							onClick={() => onValuesChange({})}
						>
							<Eraser aria-hidden className="size-4" />
							Alle Eingaben leeren
						</DropdownMenuItem>
						<DropdownMenuItem
							onClick={async () => {
								await navigator.clipboard.writeText(exportText);
								toast.success(
									"Vorlage kopiert. Sie lässt sich in jeder MDScribe-Installation einfügen.",
								);
							}}
						>
							<FileDown aria-hidden className="size-4" />
							Vorlage kopieren
						</DropdownMenuItem>
						{canEdit ? (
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
						{/* On phones the focused field's bar docks here, at the card's top edge. */}
						<div className="absolute inset-x-0 top-0 z-40" data-inline-keyboard-slot />
						<div className="scroll-pt-14 p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
							<InlineFieldsProvider value={fields}>
								<InlineEditingScope>
									<InlineKeyboardBar />
									<div
										className="flex flex-col gap-4"
										onClickCapture={(event) => {
											const tag =
												event.target instanceof Element
													? event.target.closest<HTMLElement>("[data-markdoc-input]")
													: null;
											if (tag?.dataset.markdocInput) {
												setActiveInput(tag.dataset.markdocInput);
											}
										}}
										onCopy={copyInlineSelection}
									>
										{parts.map((part, index) => {
											const text = (
												<DynamicMarkdocRenderer
													activeTagName={activeInput}
													className="prose prose-slate max-w-none"
													components={inlineInputComponents}
													layout="template"
													markdocContent={part.content}
													onVariableChange={setValue}
													variables={values}
												/>
											);
											if (part.id === undefined) {
												// oxlint-disable-next-line react/no-array-index-key -- parts have no other identity
												return <Fragment key={index}>{text}</Fragment>;
											}
											return (
												// oxlint-disable-next-line react/no-array-index-key -- section ids may repeat
												<section
													aria-label={part.title}
													className="flex flex-col gap-1"
													key={index}
												>
													<div className="flex items-center gap-1">
														<h2 className="mr-1 font-semibold text-foreground text-sm">
															{part.title}
														</h2>
														{part.hasTags ? (
															<span title={FILL_LATER}>
																<Button
																	aria-label={`${part.title} mit KI füllen`}
																	disabled
																	size="icon-xs"
																	variant="ghost"
																>
																	<Sparkles aria-hidden className="text-solarized-blue" />
																</Button>
															</span>
														) : null}
														<Button
															className="text-muted-foreground"
															onClick={() => copy(String(index), partCopyRefs.current[index])}
															size="xs"
															title={`${part.title} ohne Überschrift kopieren`}
															variant="ghost"
														>
															{copied === String(index) ? (
																<Check aria-hidden />
															) : (
																<Copy aria-hidden />
															)}
															Kopieren
														</Button>
													</div>
													{text}
												</section>
											);
										})}
									</div>
									{/* The copied text: the same rendering without input controls. It must not
									    carry `hidden` itself, or its text would lose every line break. */}
									<div hidden>
										<div ref={letterCopyRef}>
											<DynamicMarkdocRenderer
												layout="template"
												markdocContent={letterMarkdown}
												variables={values}
											/>
										</div>
										{parts.map((part, index) => (
											<div
												// oxlint-disable-next-line react/no-array-index-key -- as above
												key={index}
												ref={(element) => {
													partCopyRefs.current[index] = element;
												}}
											>
												<DynamicMarkdocRenderer
													layout="template"
													markdocContent={part.content}
													variables={values}
												/>
											</div>
										))}
									</div>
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
						onBackgroundChange={onBackgroundChange}
						panels={panels}
					/>
					<span title={FILL_LATER}>
						<Button className="w-full" disabled size="lg">
							<Sparkles aria-hidden className="size-4" />
							Brief füllen
						</Button>
					</span>
					<p className="text-center text-muted-foreground text-xs">{FILL_LATER}</p>
				</div>
			</div>
		</>
	);
};
