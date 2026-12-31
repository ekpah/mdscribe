"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Kbd } from "@repo/design-system/components/ui/kbd";
import { cn } from "@repo/design-system/lib/utils";
import { Check, Copy, FileText, LoaderCircle } from "lucide-react";
import { parseMarkdocToInputs } from "markdoc-md/parse";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import Link from "next/link";
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { CitationPreviewDialog } from "@/app/_components/citation-preview-dialog";
import { useCase } from "@/app/_components/input-context/case-context";
import { InputContextControls } from "@/app/_components/input-context/input-context-controls";
import type {
	InputContextController,
	InputContextSubmission,
} from "@/app/_components/input-context/types";
import { useTemplateFields } from "@/app/_components/inputs/inputs";
import {
	InlineFieldsProvider,
	inlineInputComponents,
} from "@/app/_components/markdoc-inline-inputs";
import type { InlineFields } from "@/app/_components/markdoc-inline-inputs";
import { useCitationPreview } from "@/app/_components/use-citation-preview";
import { useFillInputs } from "@/app/_components/use-fill-inputs";
import { TemplateNavigation } from "@/app/templates/_components/template-navigation";
import { templateTagComponents } from "@/features/template-tags/components";
import { templateLanguage } from "@/features/template-tags/config";
import { copyToClipboard, getRenderedClipboardContent } from "@/lib/rendered-clipboard";
import { USER_MESSAGES } from "@/lib/user-messages";

import { DoctorsNoteAgentPanel } from "./doctors-note-agent-panel";
import { DoctorsNoteSection } from "./doctors-note-section";
import type { DoctorsNoteSectionConfig } from "./doctors-note-section";
import {
	collectSectionEvidence,
	getMessageText,
	getSectionTexts,
	useCaseGeneration,
	useCaseInput,
} from "./use-case-generation";

const SECTION_MIN_HEIGHT = 200;
/** One line: an `{% ai %}` text in the fixed text grows with what is written. */
const OUTSIDE_TEXT_MIN_HEIGHT = 40;

/** A `{% section type="aside" %}`: a working view rendered from the template, never generated. */
interface DoctorsNoteAside {
	id: string;
	kind: "aside";
	label: string;
	template: string;
}

/** The letter in reading order: its sections, the asides and the fixed text between them. */
export type DoctorsNotePart =
	| DoctorsNoteAside
	| { id: string; kind: "section" }
	/** `markdoc` has each `{% ai %}` as `{% ai name="…" /%}`, the id of its text in `sections`. */
	| { kind: "text"; markdoc: string };

/** The editor of the `ai` text named `name`, at its place in the fixed text. */
type RenderText = (name: string) => ReactNode;
const TextSlot = createContext<RenderText>(() => null);

const LetterAi = ({ name }: { name: string }) => useContext(TextSlot)(name);

const LETTER_CONFIG: typeof templateLanguage.config = {
	...templateLanguage.config,
	tags: {
		...templateLanguage.config.tags,
		ai: {
			attributes: { inline: { type: Boolean }, name: { required: true, type: String } },
			render: "LetterAi",
			selfClosing: true,
		},
	},
};
/** An `ai` text's place in a part's `markdoc`. */
const TEXT_PLACE = /\{% ai name="([^"]+)"[^%]*%\}/gu;
const LETTER_COMPONENTS = { ...inlineInputComponents, LetterAi };

const asideComponents = { ...inlineInputComponents, ...templateTagComponents };

/**
 * Shows an aside's template with the template's field values as inline inputs,
 * exactly like the template page.
 */
const AsideView = ({
	aside,
	fields,
	values,
}: {
	aside: DoctorsNoteAside;
	fields: InlineFields;
	values: Record<string, unknown>;
}) => (
	<InlineFieldsProvider value={fields}>
		<DynamicMarkdocRenderer
			// As wide as the letter parts, not prose width.
			className="prose prose-slate prose-sm max-w-none"
			components={asideComponents}
			config={templateLanguage.config}
			layout="template"
			markdocContent={`{% section id="${aside.id}" title=${JSON.stringify(aside.label)} type="aside" %}\n${aside.template}\n{% /section %}`}
			onVariableChange={fields.setValue}
			variables={values}
		/>
	</InlineFieldsProvider>
);

/**
 * The fixed text between the sections, with its fields as inline inputs. The renderer styles
 * its text inline for rich-text copies; on screen it reads like the sections around it.
 */
const LetterTextView = ({
	fields,
	markdoc,
	values,
}: {
	fields: InlineFields;
	markdoc: string;
	values: Record<string, unknown>;
}) => (
	<InlineFieldsProvider value={fields}>
		<DynamicMarkdocRenderer
			className="prose prose-slate prose-sm max-w-none text-sm [&_article]:font-sans! [&_article]:text-[length:inherit]! [&_article]:leading-[1.45]!"
			components={LETTER_COMPONENTS}
			config={LETTER_CONFIG}
			layout="template"
			markdocContent={markdoc}
			onVariableChange={fields.setValue}
			variables={values}
		/>
	</InlineFieldsProvider>
);

/** The whole template, whose fields one fill run fills for the fixed text and the asides. */
interface DoctorsNoteFieldTemplate {
	content: string;
	examples: string[];
	information: string;
}

/**
 * One set of field values for the template, filled from the case with the same
 * fill run as the template page; the fixed text and the asides show them.
 */
const useLetterFields = (
	fieldTemplate: DoctorsNoteFieldTemplate | undefined,
	inputContext: InputContextController,
) => {
	const inputTags = useMemo(
		() =>
			fieldTemplate ? parseMarkdocToInputs(fieldTemplate.content, templateLanguage.config) : [],
		[fieldTemplate],
	);
	const { citationPreview, fillInputs, setSubmittedFiles } = useFillInputs({
		contentType: "template",
		controller: inputContext,
		templateExamples: fieldTemplate?.examples,
		templateInformation: fieldTemplate?.information,
	});
	const { clearHandlers, fill, setValue, states, values } = useTemplateFields(inputTags, {
		onFillInputs: fillInputs,
	});
	const { selectCitations } = citationPreview;
	const inlineFields = useMemo<InlineFields>(
		() => ({
			clearValue: (key) => clearHandlers[key]?.(),
			setValue,
			showSources: selectCitations,
			states,
		}),
		[clearHandlers, selectCitations, setValue, states],
	);
	const [isFilling, setIsFilling] = useState(false);
	const fillFromCase = useCallback(
		async (submission: InputContextSubmission) => {
			setIsFilling(true);
			try {
				setSubmittedFiles(submission.preparedContextFiles);
				await fill?.(submission.audioFiles, submission.textContext, submission.contextFiles);
			} catch (error) {
				toast.error(
					error instanceof Error && error.message ? error.message : USER_MESSAGES.unknownError,
				);
			}
			setIsFilling(false);
		},
		[fill, setSubmittedFiles],
	);
	return {
		citationPreview,
		fillFromCase,
		hasFields: inputTags.length > 0,
		inlineFields,
		isFilling,
		values,
	};
};

interface DoctorsNoteEditorProps {
	title: string;
	/** The template whose fields the fixed text and the asides show; unset when they show none. */
	fieldTemplate?: DoctorsNoteFieldTemplate;
	/** The whole letter in reading order. */
	parts: DoctorsNotePart[];
	/** The texts to write, in reading order: `{% section %}` blocks and `{% ai %}` outside them. */
	sections: DoctorsNoteSectionConfig[];
	templateId: string;
	/** Optional callback when section values change. */
	onValuesChange?: (values: Record<string, string>) => void;
	/** Optional initial values for sections (keyed by section id). */
	initialValues?: Record<string, string>;
	/** Whether the editor is disabled (e.g. during a global loading state). */
	disabled?: boolean;
	/** Shows the documentation agent beside the letter. */
	showAgent?: boolean;
}

export const DoctorsNoteEditor = ({
	title,
	fieldTemplate,
	parts,
	sections,
	templateId,
	onValuesChange,
	initialValues = {},
	disabled = false,
	showAgent = false,
}: DoctorsNoteEditorProps) => {
	const [sectionValues, setSectionValues] = useState<Record<string, string>>(() => {
		const values: Record<string, string> = {};
		for (const section of sections) {
			values[section.id] = initialValues[section.id] || "";
		}
		return values;
	});
	// The case input is shared by the whole-letter generation and each section's ✨.
	const inputContext = useCase();
	const letterFields = useLetterFields(fieldTemplate, inputContext);
	const handleSectionChange = useCallback(
		(sectionId: string, value: string) => {
			setSectionValues((prev) => {
				const next = { ...prev, [sectionId]: value };
				onValuesChange?.(next);
				return next;
			});
		},
		[onValuesChange],
	);

	const sectionChangeHandlers = useMemo(() => {
		const handlers: Record<string, (value: string) => void> = {};
		for (const section of sections) {
			handlers[section.id] = (value: string) => {
				handleSectionChange(section.id, value);
			};
		}
		return handlers;
	}, [sections, handleSectionChange]);

	// Agent edits and the whole-letter generation are staged as per-section
	// proposals, reviewed via the diff editor (accept/reject) rather than applied directly.
	const [agentProposals, setAgentProposals] = useState<Record<string, string>>({});
	const [pendingSuggestionValues, setPendingSuggestionValues] = useState<Record<string, string>>(
		{},
	);

	const handleAgentPropose = useCallback((sectionId: string, content: string) => {
		setAgentProposals((prev) => ({ ...prev, [sectionId]: content }));
		setPendingSuggestionValues((prev) => ({ ...prev, [sectionId]: content }));
	}, []);

	const handleProposalResolved = useCallback((sectionId: string) => {
		setAgentProposals((prev) => {
			if (!(sectionId in prev)) {
				return prev;
			}
			return Object.fromEntries(Object.entries(prev).filter(([id]) => id !== sectionId));
		});
		setPendingSuggestionValues((prev) => {
			if (!(sectionId in prev)) {
				return prev;
			}
			return Object.fromEntries(Object.entries(prev).filter(([id]) => id !== sectionId));
		});
	}, []);

	const handleSuggestionValueChange = useCallback((sectionId: string, value: string | null) => {
		setPendingSuggestionValues((prev) => {
			if (value === null) {
				if (!(sectionId in prev)) {
					return prev;
				}
				return Object.fromEntries(Object.entries(prev).filter(([id]) => id !== sectionId));
			}
			if (prev[sectionId] === value) {
				return prev;
			}
			return { ...prev, [sectionId]: value };
		});
	}, []);

	const proposalResolvedHandlers = useMemo(() => {
		const handlers: Record<string, () => void> = {};
		for (const section of sections) {
			handlers[section.id] = () => {
				handleProposalResolved(section.id);
			};
		}
		return handlers;
	}, [sections, handleProposalResolved]);

	const effectiveSectionValues = useMemo(() => {
		const values = { ...sectionValues };
		for (const [sectionId, suggestion] of Object.entries(pendingSuggestionValues)) {
			values[sectionId] = suggestion;
		}
		return values;
	}, [pendingSuggestionValues, sectionValues]);

	// Context for a section = the other sections' values, keyed by section id.
	const getContextForSection = useCallback(
		(sectionId: string): Record<string, string> => {
			const context: Record<string, string> = {};
			for (const section of sections) {
				if (section.id !== sectionId && effectiveSectionValues[section.id]) {
					context[section.id] = effectiveSectionValues[section.id];
				}
			}
			return context;
		},
		[effectiveSectionValues, sections],
	);

	// Whole letter: one generation answers every section in its `{% section %}` frame.
	// It and each section's ✨ send the same case input, files as OCR text and audio
	// as its transcript once one generation has transcribed it.
	const caseInput = useCaseInput(inputContext);
	const {
		previews: citationPreviews,
		onOpenChange: handleCitationChange,
		prefetch: prefetchCitations,
		selectCitations: showCitations,
	} = useCitationPreview({
		getSources: useCallback(
			() => ({
				files: caseInput.sources.files,
				getOcrResult: (_file: File, citation: { source: string }) =>
					caseInput.sources.ocrResults.get(citation.source),
				recordings: inputContext.audioRecordings,
				texts: caseInput.sources.texts,
			}),
			[caseInput.sources, inputContext.audioRecordings],
		),
	});

	const letter = useCaseGeneration({
		caseInput,
		chatId: `letter-${templateId}`,
		prefetchCitations,
		templateId,
	});
	const isGenerating = letter.isLoading || letterFields.isFilling;
	// A template without sections has one section, which an unframed answer fills.
	const soleSectionId = sections.length === 1 ? sections[0]?.id : undefined;
	const generatedSections = useMemo(
		() => getSectionTexts(getMessageText(letter.message), soleSectionId),
		[letter.message, soleSectionId],
	);

	// Each generated section streams into its editor as a proposal to review. Only new text
	// does: a page refresh passes new `sections` and must not bring back a reviewed proposal.
	useEffect(() => {
		for (const [sectionId, text] of Object.entries(generatedSections)) {
			if (text) {
				handleAgentPropose(sectionId, text);
			}
		}
	}, [generatedSections, handleAgentPropose]);

	const evidenceBySection = useMemo(
		() => collectSectionEvidence(letter.message, soleSectionId),
		[letter.message, soleSectionId],
	);
	// From the top bar or ⌘↵ in the sources; the controls hand over a submission they prepared.
	const { fillFromCase, hasFields } = letterFields;
	const handleGenerateLetter = useCallback(
		async (prepared?: InputContextSubmission) => {
			let submission = prepared;
			try {
				submission ??= await inputContext.prepareSubmission();
			} catch (error) {
				toast.error(
					error instanceof Error && error.message ? error.message : USER_MESSAGES.unknownError,
				);
				return;
			}
			await Promise.all([
				// A single text is the document itself: its current content is the draft to rewrite.
				letter.generate(
					soleSectionId
						? {
								sections: { [soleSectionId]: sectionValues[soleSectionId] ?? "" },
								targetSectionId: soleSectionId,
							}
						: {},
					submission,
				),
				hasFields ? fillFromCase(submission) : undefined,
			]);
		},
		[fillFromCase, hasFields, inputContext, letter, sectionValues, soleSectionId],
	);

	const sectionsById = new Map(sections.map((section) => [section.id, section]));
	// The copied letter in reading order: the fixed text and each written section under its
	// title, rendered like a template; a single section is copied without its title.
	const letterMarkdown = parts
		.flatMap((part) => {
			if (part.kind === "text") {
				return [
					part.markdoc.replaceAll(
						TEXT_PLACE,
						(_place, name: string) => effectiveSectionValues[name]?.trim() ?? "",
					),
				];
			}
			const text = part.kind === "section" ? effectiveSectionValues[part.id]?.trim() : "";
			if (!text) {
				return [];
			}
			return [soleSectionId ? text : `## ${sectionsById.get(part.id)?.label}\n\n${text}`];
		})
		.join("\n\n");
	const copySourceRef = useRef<HTMLDivElement>(null);
	const [isCopied, setIsCopied] = useState(false);
	const handleCopyLetter = async () => {
		if (
			copySourceRef.current &&
			(await copyToClipboard(getRenderedClipboardContent(copySourceRef.current)))
		) {
			setIsCopied(true);
			setTimeout(() => setIsCopied(false), 2000);
		}
	};

	const agentSections = sections.map((section) => ({
		content: effectiveSectionValues[section.id] || "",
		id: section.id,
		label: section.label,
	}));

	const soleText = soleSectionId ? (sectionValues[soleSectionId] ?? "") : "";
	const labels = soleSectionId
		? { copy: "Text kopieren", generate: "Generieren" }
		: { copy: "Brief kopieren", generate: "Brief generieren" };
	const canGenerate = !disabled && (inputContext.hasAnyContext || Boolean(soleText.trim()));

	const renderSection = (section: DoctorsNoteSectionConfig, minHeight: number) => (
		<DoctorsNoteSection
			caseInput={caseInput}
			config={section}
			context={getContextForSection(section.id)}
			disabled={disabled || letter.isLoading}
			evidence={evidenceBySection[section.id]}
			hasCaseInput={inputContext.hasAnyContext}
			minHeight={minHeight}
			onChange={sectionChangeHandlers[section.id]}
			onCitationSelect={showCitations}
			onProposalResolved={proposalResolvedHandlers[section.id]}
			onSuggestionValueChange={handleSuggestionValueChange}
			prefetchCitations={prefetchCitations}
			proposal={agentProposals[section.id] ?? null}
			templateId={templateId}
			value={sectionValues[section.id] || ""}
		/>
	);
	const renderOutsideText: RenderText = (name) => {
		const section = sectionsById.get(name);
		return section ? (
			<div className="not-prose my-2">{renderSection(section, OUTSIDE_TEXT_MIN_HEIGHT)}</div>
		) : null;
	};
	const renderPart = (part: DoctorsNotePart, index: number) => {
		if (part.kind === "text") {
			return (
				<LetterTextView
					fields={letterFields.inlineFields}
					key={`text-${index}`}
					markdoc={part.markdoc}
					values={letterFields.values}
				/>
			);
		}
		if (part.kind === "aside") {
			return (
				<AsideView
					aside={part}
					fields={letterFields.inlineFields}
					key={part.id}
					values={letterFields.values}
				/>
			);
		}
		const section = sectionsById.get(part.id);
		return section ? (
			<section className="space-y-2" key={part.id}>
				<h2 className="font-semibold text-foreground text-sm">{section.label}</h2>
				<div className="min-w-0">{renderSection(section, SECTION_MIN_HEIGHT)}</div>
			</section>
		) : null;
	};

	return (
		<div className="flex size-full flex-col overflow-hidden">
			<div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 pt-2 sm:h-10 sm:flex-nowrap">
				<TemplateNavigation aiscribe entry={{ id: templateId, kind: "text", title }} />
				<div className="ml-auto flex shrink-0 items-center gap-1">
					<Button
						render={<Link href={`/templates/${templateId}`} />}
						size="sm"
						title="Vorlage öffnen"
						variant="ghost"
					>
						<FileText aria-hidden className="h-4 w-4" />
						<span className="max-sm:sr-only">Vorlage öffnen</span>
					</Button>
					<Button
						disabled={!canGenerate || isGenerating}
						onClick={() => {
							void handleGenerateLetter();
						}}
						size="sm"
						title="Mit den Quellen generieren (⌘↵)"
					>
						{isGenerating ? <LoaderCircle aria-hidden className="h-4 w-4 animate-spin" /> : null}
						{labels.generate}
					</Button>
					<Button
						disabled={!letterMarkdown}
						onClick={handleCopyLetter}
						size="sm"
						title={labels.copy}
						variant="outline"
					>
						{isCopied ? (
							<Check aria-hidden className="h-4 w-4" />
						) : (
							<Copy aria-hidden className="h-4 w-4" />
						)}
						<span className="max-sm:sr-only">{labels.copy}</span>
					</Button>
				</div>
			</div>
			{/* The document on the left; its sources on the right, on phones above it. */}
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[minmax(0,1fr)_26rem] lg:overflow-hidden">
				<div className="space-y-6 lg:h-full lg:overflow-y-auto lg:pr-1">
					{/* oxlint-disable-next-line react/jsx-no-constructed-context-values -- it reads the values, which change with every render */}
					<TextSlot.Provider value={renderOutsideText}>
						<div
							className={cn(
								"space-y-6",
								// Fields are 16px on touch screens, so all text around them is too, also proposals.
								parts.some((part) => part.kind === "text") &&
									"pointer-coarse:[&_:is(.prose,.field-sizing-content)]:text-base! pointer-coarse:[&_.prose_article]:text-[length:inherit]!",
							)}
						>
							{parts.map(renderPart)}
						</div>
					</TextSlot.Provider>

					{/* Footer hint */}
					<div className="flex items-center justify-center gap-4 text-muted-foreground text-xs">
						<div className="flex items-center gap-1.5">
							<Kbd>⌘↵</Kbd>
							<span>zum Verbessern</span>
						</div>
					</div>
					<div hidden>
						<div ref={copySourceRef}>
							<DynamicMarkdocRenderer
								config={templateLanguage.config}
								layout="template"
								markdocContent={letterMarkdown}
								variables={letterFields.values}
							/>
						</div>
					</div>
				</div>

				<div className="flex flex-col gap-4 max-lg:order-first lg:h-full lg:min-h-0">
					<InputContextControls
						// The sources take the column's full height; Hintergrundinformationen grows.
						className="lg:min-h-0 lg:flex-1"
						controller={inputContext}
						defaultPanel="text"
						disabled={disabled || isGenerating}
						notice={
							<>
								<strong>Datenschutz:</strong> Nur anonymisierte Daten eingeben.
							</>
						}
						onSubmit={handleGenerateLetter}
						pendingLabel="Wird generiert…"
						showSubmit={false}
						submitLabel={labels.generate}
						// The document takes the notes; here are only its sources.
						textFields={["background"]}
						title="Quellen"
						variant="tabs"
					/>
					{showAgent && (
						<DoctorsNoteAgentPanel
							background={inputContext.textContext.background ?? ""}
							disabled={disabled}
							onProposeEdit={handleAgentPropose}
							sections={agentSections}
							templateId={templateId}
						/>
					)}
				</div>
			</div>
			<CitationPreviewDialog onOpenChange={handleCitationChange} previews={citationPreviews} />
			<CitationPreviewDialog
				onOpenChange={letterFields.citationPreview.onOpenChange}
				previews={letterFields.citationPreview.previews}
			/>
		</div>
	);
};
