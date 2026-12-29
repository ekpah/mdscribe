"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import { Check, Copy, FileText, Info, ListChecks } from "lucide-react";
import { parseMarkdocToInputs } from "markdoc-md/parse";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode, RefObject, SyntheticEvent } from "react";
import { useCallback, useMemo, useRef, useState } from "react";

import { useCase } from "@/app/_components/input-context/case-context";
import { InputPreviewSection } from "@/app/_components/input-preview-section";
import {
	copyInlineSelection,
	inlineInputComponents,
	InlineEditingScope,
	InlineFieldsProvider,
	InlineKeyboardBar,
} from "@/app/_components/markdoc-inline-inputs";
import { templateTagComponents } from "@/features/template-tags/components";
import { templateLanguage } from "@/features/template-tags/config";
import { copyToClipboard, getRenderedClipboardContent } from "@/lib/rendered-clipboard";
import { USER_MESSAGES } from "@/lib/user-messages";

import { NavActions } from "./nav-actions";
import type { NavActionsProps } from "./nav-actions";

type TemplateContentView = "template" | "examples" | "information";

const editableComponents = { ...inlineInputComponents, ...templateTagComponents };

const tabRailClassName = "absolute right-0 top-4 z-20 flex flex-col items-end gap-1";

const getFolderTabClassName = (isActive: boolean) =>
	cn(
		"relative flex h-36 w-10 flex-col items-center justify-center gap-2 rounded-l-md border border-r-0 bg-background/95 text-muted-foreground shadow-sm backdrop-blur-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
		isActive && "z-10 bg-card text-foreground shadow-md",
	);

const ContentViewTabs = ({
	activeView,
	examplesCount,
	examplesHref,
	informationHref,
	templateHref,
}: {
	activeView: TemplateContentView;
	examplesCount: number;
	examplesHref: string;
	informationHref: string;
	templateHref: string;
}) => (
	<nav aria-label="Template-Inhalt" className={tabRailClassName}>
		<Link
			aria-current={activeView === "template" ? "page" : undefined}
			className={getFolderTabClassName(activeView === "template")}
			href={templateHref}
		>
			<FileText aria-hidden className="h-4 w-4 shrink-0" strokeWidth={1.75} />
			<span className="rotate-180 whitespace-nowrap font-medium text-[11px] leading-none [writing-mode:vertical-rl]">
				Textbaustein
			</span>
		</Link>
		<Link
			aria-current={activeView === "examples" ? "page" : undefined}
			aria-label={`Beispiele anzeigen (${examplesCount})`}
			className={getFolderTabClassName(activeView === "examples")}
			href={examplesHref}
		>
			<ListChecks aria-hidden className="h-4 w-4 shrink-0" strokeWidth={1.75} />
			<span className="rotate-180 whitespace-nowrap font-medium text-[11px] leading-none [writing-mode:vertical-rl]">
				Beispiele
			</span>
			<span className="absolute bottom-1.5 rounded-full bg-muted px-1.5 py-0.5 font-medium text-[10px] leading-none text-muted-foreground">
				{examplesCount}
			</span>
		</Link>
		<Link
			aria-current={activeView === "information" ? "page" : undefined}
			className={getFolderTabClassName(activeView === "information")}
			href={informationHref}
		>
			<Info aria-hidden className="h-4 w-4 shrink-0" strokeWidth={1.75} />
			<span className="rotate-180 whitespace-nowrap font-medium text-[11px] leading-none [writing-mode:vertical-rl]">
				{USER_MESSAGES.templateInformationLabel}
			</span>
		</Link>
	</nav>
);

const CopyTextButton = ({ sourceRef }: { sourceRef: RefObject<HTMLDivElement | null> }) => {
	const [isCopied, setIsCopied] = useState(false);
	return (
		<Button
			aria-label="Text kopieren"
			className="h-8 max-sm:w-8 max-sm:px-0"
			onClick={async () => {
				if (
					sourceRef.current &&
					(await copyToClipboard(getRenderedClipboardContent(sourceRef.current)))
				) {
					setIsCopied(true);
					setTimeout(() => setIsCopied(false), 2000);
				}
			}}
			size="sm"
			title="Text kopieren"
			type="button"
			variant="outline"
		>
			{isCopied ? (
				<Check aria-hidden className="h-4 w-4" />
			) : (
				<Copy aria-hidden className="h-4 w-4" />
			)}
			<span className="max-sm:sr-only">Kopieren</span>
		</Button>
	);
};

const ExamplesPreview = ({ examples }: { examples: string[] }) => {
	if (examples.length === 0) {
		return (
			<div className="flex min-h-full items-center justify-center">
				<div className="max-w-sm rounded-md border border-dashed bg-muted/30 p-6 text-center">
					<p className="font-medium text-sm">Noch keine Beispiele hinterlegt.</p>
					<p className="mt-2 text-muted-foreground text-sm">
						Dieser Textbaustein kann trotzdem direkt verwendet werden.
					</p>
				</div>
			</div>
		);
	}

	return (
		<div className="space-y-4">
			{examples.map((example, index) => (
				<div className="space-y-2" key={`template-example-preview-${example}`}>
					<p className="font-medium text-sm">Beispiel {index + 1}</p>
					<pre className="whitespace-pre-wrap rounded-md border bg-muted/30 p-3 text-sm">
						{example}
					</pre>
				</div>
			))}
		</div>
	);
};

const InformationPreview = ({ information }: { information: string }) => {
	if (!information) {
		return (
			<div className="flex min-h-full items-center justify-center">
				<div className="max-w-sm rounded-md border border-dashed bg-muted/30 p-6 text-center">
					<p className="font-medium text-sm">{USER_MESSAGES.templateInformationEmpty}</p>
					<p className="mt-2 text-muted-foreground text-sm">
						{USER_MESSAGES.templateInformationEmptyDescription}
					</p>
				</div>
			</div>
		);
	}

	return (
		<pre className="whitespace-pre-wrap rounded-md border bg-muted/30 p-4 text-sm">
			{information}
		</pre>
	);
};

export default function ContentSection({
	contentView,
	navActions,
	navigation,
	note,
	examples,
	information,
}: {
	contentView: TemplateContentView;
	navActions: NavActionsProps;
	navigation: ReactNode;
	note: string;
	examples: string[];
	information: string;
}) {
	const inputContextController = useCase();
	const inputTags = useMemo(() => parseMarkdocToInputs(note, templateLanguage.config), [note]);
	const [activeInputName, setActiveInputName] = useState<string | null>(null);
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const buildContentViewHref = (view: TemplateContentView) => {
		const nextSearchParams = new URLSearchParams(searchParams.toString());

		if (view === "examples" || view === "information") {
			nextSearchParams.set("view", view);
		} else {
			nextSearchParams.delete("view");
		}

		const nextQuery = nextSearchParams.toString();
		return nextQuery ? `${pathname}?${nextQuery}` : pathname;
	};
	const contentTabs = (
		<ContentViewTabs
			activeView={contentView}
			examplesCount={examples.length}
			examplesHref={buildContentViewHref("examples")}
			informationHref={buildContentViewHref("information")}
			templateHref={buildContentViewHref("template")}
		/>
	);
	// Highlights every occurrence of the field edited last, without moving focus.
	const handleInlineTagActivate = useCallback((event: SyntheticEvent) => {
		const tag =
			event.target instanceof Element
				? event.target.closest<HTMLElement>("[data-markdoc-input]")
				: null;
		if (tag?.dataset.markdocInput) {
			setActiveInputName(tag.dataset.markdocInput);
		}
	}, []);
	const copySourceRef = useRef<HTMLDivElement>(null);

	const referencePreview = {
		examples: <ExamplesPreview examples={examples} />,
		information: <InformationPreview information={information} />,
		template: null,
	}[contentView];

	return (
		<>
			<div className="flex h-10 shrink-0 items-center justify-between gap-2">
				{navigation}
				<NavActions {...navActions} />
			</div>
			<InputPreviewSection
				contentType="template"
				edgeTabs={contentTabs}
				inputContextController={inputContextController}
				inputTags={inputTags}
				preview={(values, onCitationSelect, fields) => {
					if (referencePreview) {
						return referencePreview;
					}
					return (
						<InlineFieldsProvider value={fields}>
							<InlineEditingScope>
								<InlineKeyboardBar />
								<div
									className="contents"
									onClickCapture={handleInlineTagActivate}
									onCopy={copyInlineSelection}
									onFocusCapture={handleInlineTagActivate}
								>
									<DynamicMarkdocRenderer
										activeTagName={activeInputName}
										className="prose prose-slate max-w-none grow"
										components={editableComponents}
										config={templateLanguage.config}
										layout="template"
										markdocContent={note}
										onCitationSelect={onCitationSelect}
										onVariableChange={fields.setValue}
										variables={values}
									/>
								</div>
								{/* The copied text: the same rendering without any input controls. The
							    copy reads its own element, which must not carry `hidden`: a hidden
							    clone has no layout, so its text would lose every line break. */}
								<div hidden>
									<div ref={copySourceRef}>
										<DynamicMarkdocRenderer
											components={templateTagComponents}
											config={templateLanguage.config}
											layout="template"
											markdocContent={note}
											variables={values}
										/>
									</div>
								</div>
							</InlineEditingScope>
						</InlineFieldsProvider>
					);
				}}
				resetKey={note}
				templateExamples={examples}
				templateInformation={information}
				toolbarActions={
					contentView === "template" ? <CopyTextButton sourceRef={copySourceRef} /> : undefined
				}
			/>
		</>
	);
}
