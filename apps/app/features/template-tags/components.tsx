import type { ReactNode } from "react";

/**
 * An instruction for the AI, such as how to phrase a paragraph. Shown muted and
 * never part of the finished text: generation follows it, and copying drops
 * every `data-markdoc-ai` element. Inline styles keep it muted in rich copies too.
 */
const Ai = ({ block = false, children }: { block?: boolean; children?: ReactNode }) => {
	const Element = block ? "div" : "span";
	return (
		<Element data-markdoc-ai="" style={{ color: "#888", fontStyle: "italic" }}>
			{children}
		</Element>
	);
};

/**
 * One titled part of a letter, shown as a card with a header strip. The card is
 * drawn with classes, which copied rich text drops, so a copied letter keeps only
 * the title as a bold line above its text.
 *
 * An aside (`type="aside"`) is a working view beside the letter: a dashed, muted
 * card marked "Arbeitsansicht". Copying drops every `data-markdoc-aside` element.
 * Its content renders like any letter part, inline inputs included.
 */
const Section = ({
	children,
	id,
	title,
	type,
}: {
	children?: ReactNode;
	id: string;
	title?: string;
	type?: string;
}) => {
	const aside = type === "aside";
	return (
		<section
			className={
				aside
					? "overflow-hidden rounded-md border border-dashed bg-muted/30 text-muted-foreground"
					: "overflow-hidden rounded-md border"
			}
			data-markdoc-aside={aside ? "" : undefined}
			data-markdoc-section=""
			data-section-id={id}
			style={{ margin: "0 0 1.45em" }}
		>
			<div
				className={
					aside
						? "flex items-center gap-2 border-b border-dashed px-3 py-1.5"
						: "border-b bg-muted/40 px-3 py-1.5"
				}
				data-template-line=""
				style={{ fontWeight: 600 }}
			>
				{title?.trim() || id}
				{aside ? (
					<span className="ml-auto rounded-sm border border-dashed px-1.5 font-normal text-xs">
						Arbeitsansicht
					</span>
				) : null}
			</div>
			<div className="px-3 py-2">{children}</div>
		</section>
	);
};

/** React components for the app's template tags, by render name. */
export const templateTagComponents = { Ai, Section };
