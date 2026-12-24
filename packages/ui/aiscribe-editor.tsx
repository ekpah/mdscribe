"use client";

import { splitSectionOutput } from "@mdscribe/core/sections";
import type { TemplateSection } from "@mdscribe/core/sections";
import { Button } from "@repo/design-system/components/ui/button";
import { Kbd } from "@repo/design-system/components/ui/kbd";
import { Check, Copy, FileText, LoaderCircle, Square } from "lucide-react";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { useNavigation } from "./navigation";
import { SectionEditor } from "./section-editor";
import { SourcesPanel } from "./sources-panel";
import type { SourcePanel } from "./sources-panel";
import { TemplateBreadcrumb } from "./template-breadcrumb";
import type { TemplateLink } from "./template-breadcrumb";
import { copyToClipboard, getRenderedClipboardContent } from "./template-inputs";

/** What AI Scribe asks a draft for: Core's patient context and the part to write. */
export interface DraftRequest {
	/** The Hintergrundinformationen. */
	background: string;
	/** What the document holds, by section id. */
	sections: Record<string, string>;
	/** The one section to write; without it, every section. */
	targetSectionId?: string;
}

// A template without sections is one text, sent under this id as the draft to rewrite.
const SOLE_SECTION = "text";
// The whole letter is drafting; section ids never start with `*`.
const LETTER = "*";
const NO_PANELS: SourcePanel[] = [];

/** Section texts of a (streaming) answer; an answer without section frames is `target`'s text. */
const answerSections = (answer: string, target?: string): Record<string, string> =>
	target && !answer.trimStart().startsWith("{%")
		? { [target]: answer.trim() }
		: splitSectionOutput(answer);

/**
 * AI Scribe for one template, laid out like MDScribe's: the document on the left, one
 * editor per part of a letter, and the Quellen box on the right. "Brief generieren"
 * drafts every part, ✨ drafts one; drafts arrive as proposals to accept or reject.
 * The document lives only in this page; the host keeps the sources, so they can outlast it.
 */
export const AiscribeEditor = ({
	background,
	blocked,
	busy = false,
	hasSources = false,
	onBackgroundChange,
	panels = NO_PANELS,
	requestDraft,
	sections,
	template,
	templates,
}: {
	/** The Hintergrundinformationen. */
	background: string;
	/** Why drafting must wait, such as photos that are not upright yet. */
	blocked?: string;
	/** A source is still being read; drafting waits and shows a spinner. */
	busy?: boolean;
	/** Whether the plugin panels hold anything to draft from. */
	hasSources?: boolean;
	onBackgroundChange: (background: string) => void;
	/** The context plugins' tabs in the Quellen box. */
	panels?: SourcePanel[];
	/** Starts a draft, such as by posting to the host's route that calls Core's `draft`; streams text. */
	requestDraft: (request: DraftRequest, signal: AbortSignal) => Promise<Response>;
	/** The parts of a letter, empty for a template that is one text. */
	sections: TemplateSection[];
	template: TemplateLink & { content: string };
	templates: TemplateLink[];
}) => {
	const { Link } = useNavigation();
	const sole = sections.length === 0;
	const parts: TemplateSection[] = sole
		? [{ content: template.content, id: SOLE_SECTION, title: template.title }]
		: sections;
	const [values, setValues] = useState<Record<string, string>>({});
	const [proposals, setProposals] = useState<Record<string, string>>({});
	const [running, setRunning] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const abort = useRef<AbortController | null>(null);
	const copySourceRef = useRef<HTMLDivElement>(null);

	// A proposal not yet reviewed already counts as its section's text, as in MDScribe.
	const written = Object.fromEntries(
		Object.entries({ ...values, ...proposals }).filter(([, text]) => text.trim()),
	);
	const canGenerate =
		!running &&
		!busy &&
		!blocked &&
		(hasSources || Boolean(background.trim()) || Object.keys(written).length > 0);

	const dropProposals = (ids: string[], onlyEmpty = false) =>
		setProposals((current) =>
			Object.fromEntries(
				Object.entries(current).filter(
					([id, text]) => !ids.includes(id) || (onlyEmpty && text.trim()),
				),
			),
		);

	/** Drafts one section, or with no `target` the whole letter (a single text is its own target). */
	const generate = async (target?: string) => {
		if (!canGenerate) {
			return;
		}
		const targetId = target ?? (sole ? SOLE_SECTION : undefined);
		const ids = targetId ? [targetId] : parts.map((part) => part.id);
		const controller = new AbortController();
		abort.current = controller;
		setRunning(target ?? LETTER);
		if (targetId) {
			setProposals((current) => ({ ...current, [targetId]: "" }));
		}
		let answer = "";
		try {
			const response = await requestDraft(
				{
					background,
					// The section to rewrite goes as written, not as its pending proposal.
					sections: targetId ? { ...written, [targetId]: values[targetId] ?? "" } : written,
					targetSectionId: targetId,
				},
				controller.signal,
			);
			if (!response.ok || !response.body) {
				throw new Error(await response.text());
			}
			const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				answer += value;
				const drafted = answerSections(answer, targetId);
				setProposals((current) => ({
					...current,
					...Object.fromEntries(
						ids.flatMap((id) => (drafted[id] === undefined ? [] : [[id, drafted[id]]])),
					),
				}));
			}
		} catch (error) {
			if (!controller.signal.aborted) {
				dropProposals(ids);
				toast.error(
					error instanceof Error && error.message
						? error.message
						: "Der Entwurf ist fehlgeschlagen.",
				);
			}
		} finally {
			// A stopped draft keeps what arrived for review; an empty one is no proposal.
			dropProposals(ids, true);
			setRunning(null);
			abort.current = null;
		}
	};

	// The copied letter: each written part under its title; a single text without one.
	const letterMarkdown = parts
		.filter((part) => written[part.id])
		.map((part) =>
			sole ? written[part.id]?.trim() : `## ${part.title}\n\n${written[part.id]?.trim()}`,
		)
		.join("\n\n");

	return (
		<>
			<div className="flex h-10 shrink-0 items-center justify-between gap-2">
				<TemplateBreadcrumb base="/aiscribe" current={template} templates={templates} />
				<div className="ml-auto flex shrink-0 items-center gap-1">
					<Button
						render={<Link href={`/templates/${template.id}`} />}
						size="sm"
						title="Vorlage öffnen"
						variant="ghost"
					>
						<FileText aria-hidden className="size-4" />
						<span className="max-sm:sr-only">Vorlage öffnen</span>
					</Button>
					{running ? (
						<Button onClick={() => abort.current?.abort()} size="sm" variant="outline">
							<Square aria-hidden className="size-4" /> Abbrechen
						</Button>
					) : (
						<Button
							disabled={!canGenerate}
							onClick={() => generate()}
							size="sm"
							title={blocked ?? "Mit den Quellen generieren (⌘↵)"}
						>
							{busy ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : null}
							{sole ? "Generieren" : "Brief generieren"}
						</Button>
					)}
					<Button
						disabled={!letterMarkdown || Boolean(running)}
						onClick={async () => {
							if (
								copySourceRef.current &&
								(await copyToClipboard(getRenderedClipboardContent(copySourceRef.current)))
							) {
								setCopied(true);
								setTimeout(() => setCopied(false), 2000);
							}
						}}
						size="sm"
						variant="outline"
					>
						{copied ? (
							<Check aria-hidden className="size-4" />
						) : (
							<Copy aria-hidden className="size-4" />
						)}
						<span className="max-sm:sr-only">{sole ? "Text kopieren" : "Brief kopieren"}</span>
					</Button>
				</div>
			</div>
			{/* The document on the left; its sources on the right, on phones above it. */}
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto py-2 lg:grid-cols-[minmax(0,1fr)_26rem] lg:overflow-hidden">
				<div className="space-y-6 lg:h-full lg:overflow-y-auto lg:pr-1">
					{parts.map((part) => (
						<section
							aria-busy={running === LETTER || running === part.id}
							className="space-y-2"
							key={part.id}
						>
							<h2 className="font-semibold text-foreground text-sm">{part.title}</h2>
							<SectionEditor
								canEnhance={canGenerate}
								onAccept={(value) => {
									setValues((current) => ({ ...current, [part.id]: value }));
									dropProposals([part.id]);
								}}
								onChange={(value) => setValues((current) => ({ ...current, [part.id]: value }))}
								onEnhance={() => generate(part.id)}
								onReject={() => dropProposals([part.id])}
								proposal={proposals[part.id] ?? null}
								streaming={running === LETTER || running === part.id}
								template={part.content}
								value={values[part.id] ?? ""}
							/>
						</section>
					))}
					<div className="flex items-center justify-center gap-1.5 text-muted-foreground text-xs">
						<Kbd>⌘↵</Kbd>
						<span>zum Verbessern</span>
					</div>
					<p className="text-center text-muted-foreground text-xs">
						Ein KI-Entwurf. Prüfe jede Angabe vor der Verwendung.
					</p>
					<div hidden>
						<div ref={copySourceRef}>
							<DynamicMarkdocRenderer layout="template" markdocContent={letterMarkdown} />
						</div>
					</div>
				</div>
				<SourcesPanel
					background={background}
					notice={
						<>
							<strong>Datenschutz:</strong> Der Fall wird nicht gespeichert und geht nur an das
							KI-Modell dieser Installation.
						</>
					}
					onBackgroundChange={onBackgroundChange}
					onSubmit={() => generate()}
					panels={panels}
				/>
			</div>
		</>
	);
};
