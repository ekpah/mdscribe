"use client";

import { SuggestionDiff } from "@repo/design-system/components/editor/diff-editor";
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
import { cn } from "@repo/design-system/lib/utils";
import { Sparkles } from "lucide-react";
import { DynamicMarkdocRenderer } from "markdoc-md/react";

import { browserOnly } from "./navigation";

// TipTap runs in the browser only.
const MarkdownEditor = browserOnly(
	() => import("markdoc-md-editor/markdown-editor"),
	<Skeleton className="h-full min-h-20 w-full" />,
);

/**
 * Typography of the section text, shared by the editor and the template placeholder,
 * as in MDScribe's AI Scribe. Headings stay at the size of the section title.
 */
const SECTION_TEXT_CLASS =
	"prose prose-slate prose-sm max-w-none text-sm leading-[1.45] [&_p]:my-0 [&_ul]:my-1 [&_ol]:my-1 [&_li]:my-0 [&_:is(h1,h2,h3,h4,h5,h6)]:mt-2! [&_:is(h1,h2,h3,h4,h5,h6)]:mb-0! [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold! [&_:is(h1,h2,h3,h4,h5,h6)]:text-sm! [&_:is(h1,h2,h3,h4,h5,h6)]:leading-[1.45]! [&_:is(h1,h2,h3,h4,h5,h6):first-child]:mt-0!";

/** The editor's surface fills the section box, so a click anywhere in it edits. */
const SECTION_SURFACE_CLASS = "col-start-1 row-start-1 px-3 py-2 pr-12";

/**
 * One part of the document, as MDScribe's AI Scribe shows it: an editor with the
 * template's text behind it while empty, and ✨ (or ⌘↵) to draft or improve it. A
 * draft arrives as a proposal, shown as a diff to accept or reject.
 */
export const SectionEditor = ({
	canEnhance,
	onAccept,
	onChange,
	onEnhance,
	onReject,
	proposal,
	streaming,
	template,
	value,
}: {
	/** Whether ✨ may start a draft now. */
	canEnhance: boolean;
	onAccept: (value: string) => void;
	onChange: (value: string) => void;
	onEnhance: () => void;
	onReject: () => void;
	/** A drafted text for the section, or `null` while there is none to review. */
	proposal: string | null;
	/** Whether the proposal is still arriving. */
	streaming: boolean;
	/** The section's text in the template, shown while the section is empty. */
	template: string;
	value: string;
}) => {
	if (proposal !== null) {
		return (
			<div className="relative h-full">
				{streaming ? (
					<span className="absolute top-2 left-3 z-10 text-muted-foreground text-xs">
						Wird generiert...
					</span>
				) : null}
				<SuggestionDiff
					isStreaming={streaming}
					minHeight={120}
					onChange={onAccept}
					onSuggestionRejected={onReject}
					suggestedValue={proposal}
					value={value}
				/>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"relative grid min-h-30 w-full rounded-md border border-input bg-background shadow-xs",
				"focus-within:border-solarized-blue focus-within:ring-1 focus-within:ring-solarized-blue/20",
			)}
		>
			{value.trim() ? null : (
				<div
					aria-hidden
					className={cn(
						SECTION_SURFACE_CLASS,
						"pointer-events-none select-none text-muted-foreground opacity-70",
					)}
				>
					{template.trim() ? (
						<DynamicMarkdocRenderer
							className={cn(SECTION_TEXT_CLASS, "text-muted-foreground [&_*]:text-inherit")}
							layout="template"
							markdocContent={template}
						/>
					) : (
						<p className="text-sm">Hier schreiben oder generieren lassen …</p>
					)}
				</div>
			)}
			<div className="col-start-1 row-start-1 flex min-w-0 flex-col">
				<MarkdownEditor
					className={cn(SECTION_TEXT_CLASS, SECTION_SURFACE_CLASS, "flex-1 focus:outline-none")}
					onChange={onChange}
					onSubmit={canEnhance ? onEnhance : undefined}
					value={value}
				/>
			</div>
			<div className="absolute top-2 right-2 z-10 flex items-center gap-0.5">
				<button
					className={cn(
						"rounded-md p-1.5 transition-all hover:bg-solarized-blue/10",
						"opacity-50 hover:opacity-100 focus:opacity-100 disabled:cursor-not-allowed disabled:opacity-30",
					)}
					disabled={!canEnhance}
					onClick={onEnhance}
					title="Mit KI generieren/verbessern (⌘↵)"
					type="button"
				>
					<Sparkles className="h-4 w-4 text-solarized-blue" />
				</button>
			</div>
		</div>
	);
};
