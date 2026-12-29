"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { cn } from "@repo/design-system/lib/utils";
import { Check, X } from "lucide-react";

/** One `{% ai %}` text in the letter: written by the AI, editable by hand. */
export const AiText = ({
	inline = false,
	instruction,
	onChange,
	onReject,
	onAccept,
	streaming,
	suggestion,
	text,
}: {
	/** In a line of text, such as in a case of a choice; otherwise a paragraph of its own. */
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
}) => {
	// Inside a sentence only phrasing elements may stand, so the text then sits in spans.
	const Box = inline ? "span" : "div";
	return (
		<Box
			className={cn(
				"flex flex-col gap-1",
				inline && "inline-flex max-w-full align-baseline text-foreground",
			)}
			// In a choice's chip a click would open the choice's menu instead of the text.
			onClick={inline ? (event) => event.stopPropagation() : undefined}
		>
			<textarea
				aria-label={instruction || "KI-Text"}
				className={cn(
					inline ? "min-w-[24ch] max-w-full py-0! align-baseline" : "w-full",
					"field-sizing-content resize-none rounded-r-md border-l-3 border-l-solarized-orange/50 bg-solarized-orange/5 px-3 py-1.5 text-[0.9375rem] leading-relaxed outline-none placeholder:text-muted-foreground placeholder:italic focus:ring-1 focus:ring-solarized-orange/40 pointer-coarse:text-base",
					streaming !== undefined && "animate-pulse",
				)}
				onChange={(event) => onChange(event.target.value)}
				placeholder={instruction}
				readOnly={streaming !== undefined}
				value={streaming ?? text}
			/>
			{suggestion === undefined ? null : (
				<Box className="flex flex-col gap-1.5 rounded-md border border-solarized-blue/30 bg-solarized-blue/5 px-3 py-2 text-[0.9375rem] leading-relaxed">
					<span className="font-medium text-solarized-blue text-xs">
						Neuer KI-Text zu deiner geänderten Fassung
					</span>
					<Box className="whitespace-pre-wrap">{suggestion}</Box>
					<Box className="flex gap-1.5">
						<Button className="pointer-coarse:h-9" onClick={onAccept} size="xs">
							<Check aria-hidden /> Übernehmen
						</Button>
						<Button className="pointer-coarse:h-9" onClick={onReject} size="xs" variant="ghost">
							<X aria-hidden /> Verwerfen
						</Button>
					</Box>
				</Box>
			)}
		</Box>
	);
};
