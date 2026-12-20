"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Card } from "@repo/design-system/components/ui/card";
import { cn } from "@repo/design-system/lib/utils";
import { Check, Copy, Eraser, FileText, Info, ListChecks, Pencil, Sparkles } from "lucide-react";
import { parseMarkdocToInputs } from "markdoc-md/parse";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import type { VariableValue } from "markdoc-md/react";
import type { ReactNode } from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useNavigation } from "./navigation";
import { TemplateBreadcrumb } from "./template-breadcrumb";
import type { TemplateLink } from "./template-breadcrumb";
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

type View = "template" | "examples" | "information";

const folderTabClassName = (active: boolean) =>
	cn(
		"relative flex h-36 w-10 flex-col items-center justify-center gap-2 rounded-l-md border border-r-0 bg-background/95 text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground",
		active && "z-10 bg-card text-foreground shadow-md",
	);

const VERTICAL_LABEL =
	"rotate-180 whitespace-nowrap font-medium text-[11px] leading-none [writing-mode:vertical-rl]";

/** Text, examples and information of a template as folder tabs on the card's edge. */
const ViewTabs = ({
	examples,
	onChange,
	view,
}: {
	examples: number;
	onChange: (view: View) => void;
	view: View;
}) => (
	<nav aria-label="Vorlagen-Inhalt" className="absolute top-4 right-0 z-20 flex flex-col gap-1">
		<button
			aria-current={view === "template" ? "page" : undefined}
			className={folderTabClassName(view === "template")}
			onClick={() => onChange("template")}
			type="button"
		>
			<FileText aria-hidden className="size-4" strokeWidth={1.75} />
			<span className={VERTICAL_LABEL}>Textbaustein</span>
		</button>
		<button
			aria-current={view === "examples" ? "page" : undefined}
			aria-label={`Beispiele anzeigen (${examples})`}
			className={folderTabClassName(view === "examples")}
			onClick={() => onChange("examples")}
			type="button"
		>
			<ListChecks aria-hidden className="size-4" strokeWidth={1.75} />
			<span className={VERTICAL_LABEL}>Beispiele</span>
			<span className="absolute bottom-1.5 rounded-full bg-muted px-1.5 py-0.5 font-medium text-[10px] text-muted-foreground leading-none">
				{examples}
			</span>
		</button>
		<button
			aria-current={view === "information" ? "page" : undefined}
			className={folderTabClassName(view === "information")}
			onClick={() => onChange("information")}
			type="button"
		>
			<Info aria-hidden className="size-4" strokeWidth={1.75} />
			<span className={VERTICAL_LABEL}>Informationen</span>
		</button>
	</nav>
);

const Empty = ({ children }: { children: ReactNode }) => (
	<div className="flex min-h-full items-center justify-center">
		<p className="max-w-sm rounded-md border border-dashed bg-muted/30 p-6 text-center text-muted-foreground text-sm">
			{children}
		</p>
	</div>
);

const ExamplesPreview = ({ examples }: { examples: string[] }) => {
	if (examples.length === 0) {
		return <Empty>Noch keine Beispiele hinterlegt.</Empty>;
	}
	return (
		<div className="space-y-4">
			{examples.map((example, index) => (
				<div className="space-y-2" key={`example-${example}`}>
					<p className="font-medium text-sm">Beispiel {index + 1}</p>
					<pre className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">
						{example}
					</pre>
				</div>
			))}
		</div>
	);
};

const InformationPreview = ({ information }: { information: string }) =>
	information ? (
		<pre className="whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">
			{information}
		</pre>
	) : (
		<Empty>Keine Informationen für die KI hinterlegt.</Empty>
	);

/**
 * A template to fill in by hand, as on MDScribe's template pages: every field, choice,
 * condition and calculation is edited where it stands in the text, and the text copies
 * with the entered values. The values live only in this page.
 */
export const TemplateView = ({
	canEdit,
	exportText,
	template,
	templates,
}: {
	/** Shows the link to the template's editor at `/templates/<id>/edit`. */
	canEdit: boolean;
	exportText: string;
	template: TemplateLink & { content: string; examples: string[]; information: string };
	templates: TemplateLink[];
}) => {
	const { Link } = useNavigation();
	const [view, setView] = useState<View>("template");
	const [values, setValues] = useState<Record<string, VariableValue>>({});
	const [activeInput, setActiveInput] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const copySourceRef = useRef<HTMLDivElement>(null);
	const hasInputs = useMemo(
		() => parseMarkdocToInputs(template.content).length > 0,
		[template.content],
	);

	const setValue = useCallback((key: string, value: unknown) => {
		setValues((current) => ({ ...current, [key]: value as VariableValue }));
	}, []);
	const fields = useMemo<InlineFields>(
		() => ({
			// Clearing a calculation's override resumes its formula.
			clearValue: (key) =>
				setValues((current) =>
					Object.fromEntries(Object.entries(current).filter(([name]) => name !== key)),
				),
			setValue,
			// Values are typed here; none has sources to show.
			showSources: () => null,
			states: Object.fromEntries(
				Object.keys(values).map((key) => [key, { source: "manual" as const }]),
			),
		}),
		[setValue, values],
	);

	return (
		<>
			<div className="flex h-10 shrink-0 items-center justify-between gap-2">
				<TemplateBreadcrumb base="/templates" current={template} templates={templates} />
				<div className="flex shrink-0 items-center gap-2">
					<Button
						onClick={async () => {
							await navigator.clipboard.writeText(exportText);
							toast.success(
								"Vorlage kopiert. Sie lässt sich in jeder MDScribe-Installation einfügen.",
							);
						}}
						size="sm"
						variant="outline"
					>
						<Copy aria-hidden className="size-4" />
						<span className="max-sm:sr-only">Vorlage kopieren</span>
					</Button>
					<Button render={<Link href={`/aiscribe/${template.id}`} />} size="sm">
						<Sparkles aria-hidden className="size-4" />
						<span className="max-sm:sr-only">Mit KI ausfüllen</span>
					</Button>
					{canEdit ? (
						<Button
							aria-label="Vorlage bearbeiten"
							render={<Link href={`/templates/${template.id}/edit`} />}
							size="icon"
							title="Vorlage bearbeiten"
							variant="ghost"
						>
							<Pencil aria-hidden className="size-4" />
						</Button>
					) : null}
				</div>
			</div>
			<Card className="relative mt-2 flex min-h-0 flex-1 flex-col overflow-hidden">
				<ViewTabs examples={template.examples.length} onChange={setView} view={view} />
				{/* On phones the focused field's bar docks here, at the card's top edge. */}
				<div className="absolute inset-x-0 top-0 z-40" data-inline-keyboard-slot />
				<div className="min-h-0 flex-1 scroll-pt-14 overflow-y-auto p-4 pr-14">
					{view === "examples" ? <ExamplesPreview examples={template.examples} /> : null}
					{view === "information" ? (
						<InformationPreview information={template.information} />
					) : null}
					{view === "template" ? (
						<InlineFieldsProvider value={fields}>
							<InlineEditingScope>
								<InlineKeyboardBar />
								<div
									className="contents"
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
									<DynamicMarkdocRenderer
										activeTagName={activeInput}
										className="prose prose-slate max-w-none grow"
										components={inlineInputComponents}
										layout="template"
										markdocContent={template.content}
										onVariableChange={setValue}
										variables={values}
									/>
								</div>
								{/* The copied text: the same rendering without input controls. It must not
								    carry `hidden` itself, or its text would lose every line break. */}
								<div hidden>
									<div ref={copySourceRef}>
										<DynamicMarkdocRenderer
											layout="template"
											markdocContent={template.content}
											variables={values}
										/>
									</div>
								</div>
							</InlineEditingScope>
						</InlineFieldsProvider>
					) : null}
				</div>
				<div className="relative z-30 flex shrink-0 items-center gap-1.5 border-t border-t-solarized-blue/30 bg-linear-to-b from-solarized-blue/5 to-solarized-blue/5 px-3 py-2">
					<div className="ml-auto flex items-center gap-1.5">
						{hasInputs ? (
							<Button
								aria-label="Alle Eingaben leeren"
								disabled={Object.keys(values).length === 0}
								onClick={() => setValues({})}
								size="sm"
								title="Alle Eingaben leeren"
								variant="outline"
							>
								<Eraser aria-hidden className="size-4" />
								<span className="max-sm:sr-only">Alle leeren</span>
							</Button>
						) : null}
						<Button
							aria-label="Text kopieren"
							disabled={view !== "template"}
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
							<span className="max-sm:sr-only">Kopieren</span>
						</Button>
					</div>
				</div>
			</Card>
		</>
	);
};
