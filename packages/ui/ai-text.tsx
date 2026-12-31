"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import { Check, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

interface AiTextProps {
	/** In a line of text, such as in a sentence; otherwise a paragraph of its own. */
	inline?: boolean;
	instruction: string;
	onAccept: () => void;
	onChange: (text: string) => void;
	onReject: () => void;
	/** The text while the AI writes it, or `undefined`. */
	streaming?: string;
	/** A new AI text for a text changed by hand, to accept or reject. */
	suggestion?: string;
	text: string;
}

// Gray, so AI texts differ from fields (blue) and choices (green) and stay calm when long.
const AI_TEXT = "bg-foreground/10 outline-none focus:ring-2 focus:ring-foreground/20";

/** An `ai` text within a sentence. It wraps with the words around it, which no input can. */
const InlineAiText = ({
	instruction,
	onAccept,
	onChange,
	onReject,
	streaming,
	suggestion,
	text,
}: AiTextProps) => {
	const fieldRef = useRef<HTMLSpanElement>(null);
	const shown = streaming ?? text;
	// The browser owns the edited text; React would reset the caret if it rendered it.
	useLayoutEffect(() => {
		if (fieldRef.current && fieldRef.current.textContent !== shown) {
			fieldRef.current.textContent = shown;
		}
	}, [shown]);
	return (
		// In a choice's chip a click or key would reach the choice instead of the text.
		// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- only stops events
		<span
			className="text-foreground"
			onClick={(event) => event.stopPropagation()}
			onKeyDown={(event) => event.stopPropagation()}
		>
			<span
				aria-label={instruction || "KI-Text"}
				className={cn(
					AI_TEXT,
					"cursor-text whitespace-pre-wrap rounded border-b border-b-foreground/35 px-1 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]",
					// Browsers leave a line break in an emptied field. Removing it would lose their undo.
					"data-empty:before:text-muted-foreground data-empty:before:italic data-empty:before:content-[attr(data-instruction)] data-empty:[&>br]:hidden",
					streaming !== undefined && "animate-pulse",
				)}
				contentEditable={streaming === undefined ? "plaintext-only" : false}
				data-empty={shown ? undefined : ""}
				data-instruction={instruction || "KI-Text"}
				onInput={(event) => onChange(event.currentTarget.textContent ?? "")}
				onKeyDown={(event) => {
					if (event.key === "Enter") {
						event.preventDefault();
					}
				}}
				onPaste={(event) => {
					// A sentence has no line breaks. `insertText` keeps the browser's undo.
					const pasted = event.clipboardData.getData("text/plain");
					if (pasted.includes("\n")) {
						event.preventDefault();
						document.execCommand("insertText", false, pasted.replaceAll(/\s*\n\s*/gu, " "));
					}
				}}
				ref={fieldRef}
				// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- an input cannot wrap within a sentence
				role="textbox"
				suppressContentEditableWarning
				tabIndex={0}
			/>
			{suggestion === undefined ? null : (
				<>
					{" "}
					<span
						className="rounded bg-solarized-green/20 px-1 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
						title="Neuer KI-Text zu deiner geänderten Fassung"
					>
						{suggestion}
					</span>{" "}
					<span className="inline-flex gap-1 align-middle">
						<Button
							aria-label="Übernehmen"
							className="size-5 bg-solarized-green hover:bg-solarized-green/90 pointer-coarse:size-8"
							onClick={onAccept}
							size="icon-xs"
							title="Übernehmen"
						>
							<Check aria-hidden />
						</Button>
						<Button
							aria-label="Verwerfen"
							className="size-5 pointer-coarse:size-8"
							onClick={onReject}
							size="icon-xs"
							title="Verwerfen"
							variant="outline"
						>
							<X aria-hidden />
						</Button>
					</span>
				</>
			)}
		</span>
	);
};

/** An `ai` text that is a paragraph of its own. */
const BlockAiText = ({
	instruction,
	onAccept,
	onChange,
	onReject,
	streaming,
	suggestion,
	text,
}: AiTextProps) => (
	<div className="my-4 flex flex-col gap-1 first:mt-0 last:mb-0">
		<textarea
			aria-label={instruction || "KI-Text"}
			className={cn(
				AI_TEXT,
				"field-sizing-content w-full resize-none rounded-r-md border-l-3 border-l-foreground/35 px-3 py-1.5 text-[0.9375rem] leading-relaxed placeholder:text-muted-foreground placeholder:italic pointer-coarse:text-base",
				streaming !== undefined && "animate-pulse",
			)}
			onChange={(event) => onChange(event.target.value)}
			placeholder={instruction}
			readOnly={streaming !== undefined}
			value={streaming ?? text}
		/>
		{suggestion === undefined ? null : (
			<div className="flex flex-col gap-1.5 rounded-md border border-solarized-blue/30 bg-solarized-blue/5 px-3 py-2 text-[0.9375rem] leading-relaxed">
				<span className="font-medium text-solarized-blue text-xs">
					Neuer KI-Text zu deiner geänderten Fassung
				</span>
				<div className="whitespace-pre-wrap">{suggestion}</div>
				<div className="flex gap-1.5">
					<Button className="pointer-coarse:h-9" onClick={onAccept} size="xs">
						<Check aria-hidden /> Übernehmen
					</Button>
					<Button className="pointer-coarse:h-9" onClick={onReject} size="xs" variant="ghost">
						<X aria-hidden /> Verwerfen
					</Button>
				</div>
			</div>
		)}
	</div>
);

/** One `{% ai %}` text in the letter: written by the AI, editable by hand. */
export const AiText = (props: AiTextProps) =>
	props.inline ? <InlineAiText {...props} /> : <BlockAiText {...props} />;
