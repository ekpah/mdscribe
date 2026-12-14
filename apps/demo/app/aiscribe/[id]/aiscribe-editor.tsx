"use client";

import { splitSectionOutput } from "@mdscribe/core/sections";
import type { TemplateSection } from "@mdscribe/core/sections";
import type { ReadDocument } from "@mdscribe/plugin-documents";
import { DocumentsPanel } from "@mdscribe/plugin-documents/ui";
import type { DocumentEntry } from "@mdscribe/plugin-documents/ui";
import { copyToClipboard, getRenderedClipboardContent } from "@mdscribe/template-inputs";
import { Button } from "@repo/design-system/components/ui/button";
import { Kbd } from "@repo/design-system/components/ui/kbd";
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { cn } from "@repo/design-system/lib/utils";
import {
	Check,
	Copy,
	FileText,
	LoaderCircle,
	Paperclip,
	Square,
	TriangleAlert,
} from "lucide-react";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { KeyboardEvent, ReactNode } from "react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { TemplateBreadcrumb } from "@/app/_components/template-breadcrumb";
import type { TemplateLink } from "@/app/_components/template-breadcrumb";

// TipTap runs in the browser only.
const MarkdownEditor = dynamic(() => import("markdoc-md-editor/markdown-editor"), {
	loading: () => <Skeleton className="h-full min-h-20 w-full" />,
	ssr: false,
});

/** Typography of the document, shared by the editor and the template placeholder, as in AI Scribe. */
const TEXT_CLASS =
	"prose prose-slate prose-sm max-w-none text-sm leading-[1.45] [&_p]:my-0 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0 [&_:is(h1,h2,h3,h4,h5,h6)]:mt-2! [&_:is(h1,h2,h3,h4,h5,h6)]:mb-0! [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold! [&_:is(h1,h2,h3,h4,h5,h6)]:text-sm! [&_:is(h1,h2,h3,h4,h5,h6)]:leading-[1.45]! [&_:is(h1,h2,h3,h4,h5,h6):first-child]:mt-0!";
const SURFACE_CLASS = "col-start-1 row-start-1 px-3 py-2";

type Panel = "files" | "text";

// A template without sections is one text, sent under this id as the draft to rewrite.
const SOLE_SECTION = "text";

/**
 * The document as Core reads it, as in MDScribe: a template without sections is one
 * draft; a letter with several parts is split at the headings that carry its section
 * titles, and text above the first of them belongs to the first section.
 */
const readDocument = (text: string, sections: TemplateSection[]) => {
	if (sections.length === 0) {
		return text.replaceAll("&nbsp;", "").trim()
			? {
					sections: { [SOLE_SECTION]: text.replaceAll("&nbsp;", "") },
					targetSectionId: SOLE_SECTION,
				}
			: { sections: {} };
	}
	const written: Record<string, string> = {};
	const leading: string[] = [];
	let current: string | undefined;
	// The editor writes an empty paragraph as `&nbsp;`; it is not content.
	for (const line of text.replaceAll("&nbsp;", "").split("\n")) {
		const title = /^#{1,6}\s+(.+?)\s*$/u.exec(line)?.[1];
		const section = sections.find((candidate) => candidate.title === title);
		if (section) {
			current = section.id;
			written[current] = "";
		} else if (current) {
			written[current] += `${line}\n`;
		} else {
			leading.push(line);
		}
	}
	const [first] = sections;
	if (first && leading.join("").trim()) {
		written[first.id] = `${leading.join("\n")}\n${written[first.id] ?? ""}`;
	}
	return {
		sections: Object.fromEntries(Object.entries(written).map(([id, value]) => [id, value.trim()])),
	};
};

/** A letter's answer in section frames, shown as one document with a heading per part. */
const writeDocument = (answer: string, sections: TemplateSection[]): string => {
	if (sections.length === 0) {
		return answer;
	}
	const parts = splitSectionOutput(answer);
	return sections
		.filter((section) => parts[section.id])
		.map((section) => `## ${section.title}\n\n${parts[section.id]}`)
		.join("\n\n");
};

const readOnServer = async (file: File): Promise<ReadDocument> => {
	const body = new FormData();
	body.append("file", file);
	const response = await fetch("/api/documents", { body, method: "POST" });
	if (!response.ok) {
		throw new Error(await response.text());
	}
	return (await response.json()) as ReadDocument;
};

const SourceTab = ({
	active,
	filled,
	icon,
	label,
	onClick,
}: {
	active: boolean;
	filled: boolean;
	icon: ReactNode;
	label: string;
	onClick: () => void;
}) => (
	<Button
		aria-label={label}
		aria-pressed={active}
		className="relative shrink-0"
		onClick={onClick}
		size="icon"
		title={label}
		variant={active || filled ? "secondary" : "outline"}
	>
		{icon}
		{filled ? (
			<span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-solarized-green" />
		) : null}
	</Button>
);

/**
 * AI Scribe for one template, laid out like MDScribe's: the document on the left, its
 * sources on the right. Whatever is written in the document is the draft, with the
 * template behind it while empty; generating replaces it with the new draft, which stays
 * editable. The Quellen box holds the Hintergrundinformationen and the files.
 * The case lives only in this page; reloading it starts a new case.
 */
export const AiscribeEditor = ({
	maxFileMegabytes,
	sections,
	template,
	templates,
}: {
	maxFileMegabytes: number;
	/** The parts of a letter, empty for a template that is one text. */
	sections: TemplateSection[];
	template: TemplateLink & { content: string };
	templates: TemplateLink[];
}) => {
	const [panel, setPanel] = useState<Panel>("text");
	// The document: what the user wrote, until a draft replaces it.
	const [text, setText] = useState("");
	const [background, setBackground] = useState("");
	const [entries, setEntries] = useState<DocumentEntry[]>([]);
	const [streamed, setStreamed] = useState("");
	const [running, setRunning] = useState(false);
	const [copied, setCopied] = useState(false);
	const abort = useRef<AbortController | null>(null);
	const copySourceRef = useRef<HTMLDivElement>(null);

	const reading = entries.some((entry) => entry.status === "pending");
	// Photos wait until they are turned upright and their OCR is started, as in MDScribe.
	const unaligned = entries.some((entry) => entry.status === "awaiting-alignment");
	const documents = entries.flatMap((entry) => (entry.document ? [entry.document] : []));
	const canGenerate =
		!running &&
		!reading &&
		!unaligned &&
		([text, background].some((value) => value.trim()) || documents.length > 0);

	const generate = async () => {
		if (!canGenerate) {
			return;
		}
		const controller = new AbortController();
		abort.current = controller;
		setRunning(true);
		setStreamed("");
		let draft = "";
		let finished = false;
		try {
			const response = await fetch("/api/draft", {
				body: JSON.stringify(
					(() => {
						const written = readDocument(text, sections);
						return {
							background,
							documents,
							sections: written.sections,
							targetSectionId: written.targetSectionId,
							templateId: template.id,
						};
					})(),
				),
				headers: { "content-type": "application/json" },
				method: "POST",
				signal: controller.signal,
			});
			if (!response.ok || !response.body) {
				throw new Error(await response.text());
			}
			const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				draft += value;
				setStreamed(draft);
			}
			finished = true;
		} catch (error) {
			if (!controller.signal.aborted) {
				toast.error(
					error instanceof Error && error.message
						? error.message
						: "Der Entwurf ist fehlgeschlagen.",
				);
			}
		} finally {
			// A stopped or failed draft keeps the document it started from.
			if (finished && draft.trim()) {
				setText(writeDocument(draft, sections));
			}
			setStreamed("");
			setRunning(false);
			abort.current = null;
		}
	};

	const submitOnShortcut = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			generate();
		}
	};

	let documentView: ReactNode;
	if (running) {
		documentView = streamed ? (
			<DynamicMarkdocRenderer
				className={cn(TEXT_CLASS, SURFACE_CLASS)}
				markdocContent={writeDocument(streamed, sections)}
			/>
		) : (
			<p className={cn(SURFACE_CLASS, "text-muted-foreground text-sm")}>Wird generiert …</p>
		);
	} else {
		documentView = (
			<>
				{/* The template behind the empty document, as AI Scribe shows it. */}
				{text.trim() ? null : (
					<div
						aria-hidden
						className={cn(
							SURFACE_CLASS,
							"pointer-events-none select-none text-muted-foreground opacity-70",
						)}
					>
						<DynamicMarkdocRenderer
							className={cn(TEXT_CLASS, "text-muted-foreground [&_*]:text-inherit")}
							layout="template"
							markdocContent={template.content}
						/>
					</div>
				)}
				<div className="col-start-1 row-start-1 flex min-w-0 flex-col">
					<MarkdownEditor
						className={cn(TEXT_CLASS, SURFACE_CLASS, "flex-1 focus:outline-none")}
						onChange={setText}
						onSubmit={generate}
						value={text}
					/>
				</div>
			</>
		);
	}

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
							onClick={generate}
							size="sm"
							title={
								unaligned
									? "Erst die Fotos ausrichten und ihre OCR starten"
									: "Mit den Quellen generieren (⌘↵)"
							}
						>
							{reading ? <LoaderCircle aria-hidden className="size-4 animate-spin" /> : null}
							Generieren
						</Button>
					)}
					<Button
						disabled={!text.trim() || running}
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
						title="Text kopieren"
						variant="outline"
					>
						{copied ? (
							<Check aria-hidden className="size-4" />
						) : (
							<Copy aria-hidden className="size-4" />
						)}
						<span className="max-sm:sr-only">Text kopieren</span>
					</Button>
				</div>
			</div>
			{/* The document on the left; its sources on the right, on phones above it. */}
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto py-2 lg:grid-cols-[minmax(0,1fr)_26rem] lg:overflow-hidden">
				<div className="space-y-2 lg:h-full lg:overflow-y-auto lg:pr-1">
					<h2 className="font-semibold text-foreground text-sm">{template.title}</h2>
					<div
						aria-busy={running}
						aria-live="polite"
						className="relative grid min-h-72 w-full rounded-md border border-input bg-background shadow-xs focus-within:border-solarized-blue focus-within:ring-1 focus-within:ring-solarized-blue/20"
					>
						{documentView}
					</div>
					<div className="flex items-center justify-center gap-1.5 pt-4 text-muted-foreground text-xs">
						<Kbd>⌘↵</Kbd>
						<span>zum Generieren</span>
					</div>
					<p className="text-center text-muted-foreground text-xs">
						Ein KI-Entwurf. Prüfen Sie jede Angabe vor der Verwendung.
					</p>
					<div hidden>
						<div ref={copySourceRef}>
							<DynamicMarkdocRenderer layout="template" markdocContent={text} />
						</div>
					</div>
				</div>
				<section
					aria-label="Quellen"
					className="flex flex-col max-lg:order-first lg:h-full lg:min-h-0"
				>
					<div className="flex min-w-0 items-center gap-2 rounded-t-lg border border-solarized-blue/20 bg-solarized-blue/5 px-3 py-2">
						<span className="mr-auto font-medium text-foreground text-xs">Quellen</span>
						<SourceTab
							active={panel === "files"}
							filled={entries.length > 0}
							icon={<Paperclip aria-hidden className="size-4" />}
							label="Dateien hinzufügen"
							onClick={() => setPanel("files")}
						/>
						<SourceTab
							active={panel === "text"}
							filled={Boolean(background.trim())}
							icon={<FileText aria-hidden className="size-4" />}
							label="Hintergrundinformationen öffnen"
							onClick={() => setPanel("text")}
						/>
					</div>
					<div className="flex items-center gap-1.5 border-x border-b border-solarized-yellow/30 bg-solarized-yellow/10 px-3 py-1.5 text-foreground text-xs">
						<TriangleAlert aria-hidden className="size-3.5 shrink-0 text-solarized-yellow" />
						<p>
							<strong>Datenschutz:</strong> Der Fall wird nicht gespeichert und geht nur an das
							KI-Modell dieser Installation.
						</p>
					</div>
					<div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-b-lg border border-t-0 border-solarized-blue/20 bg-solarized-blue/10 p-4">
						{panel === "text" ? (
							<div className="flex min-h-0 flex-1 flex-col gap-4">
								<label className="flex min-h-0 flex-1 flex-col gap-1.5">
									<span className="font-medium text-foreground text-sm">
										Hintergrundinformationen
									</span>
									<span className="text-muted-foreground text-xs">
										Alles von vor der aktuellen Vorstellung: Vorbriefe, Vordiagnosen, Vorbefunde,
										Dauermedikation. Die KI nutzt das als Faktenquelle, schreibt es aber nicht ab.
									</span>
									<Textarea
										className="min-h-40 flex-1 resize-y border-dashed bg-background text-xs focus:border-solarized-blue focus:ring-solarized-blue/20"
										onChange={(event) => setBackground(event.target.value)}
										onKeyDown={submitOnShortcut}
										placeholder="z. B. Vorbrief, Vordiagnosen oder Vorbefunde einfügen …"
										value={background}
									/>
								</label>
							</div>
						) : (
							<div className="flex flex-col gap-1.5">
								<span className="font-medium text-foreground text-sm">Dateien</span>
								<span className="mb-2 text-muted-foreground text-xs">
									Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.
								</span>
								<DocumentsPanel
									entries={entries}
									maxFileMegabytes={maxFileMegabytes}
									onChange={setEntries}
									read={readOnServer}
								/>
							</div>
						)}
					</div>
				</section>
			</div>
		</>
	);
};
