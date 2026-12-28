import type { ReactNode } from "react";

/**
 * An instruction for the AI, such as how to phrase a paragraph. Shown muted and
 * never part of the finished text: generation follows it, and copying drops
 * every `data-markdoc-ai` element. Inline styles keep it muted in rich copies too.
 */
export const Ai = ({ block = false, children }: { block?: boolean; children?: ReactNode }) => {
	const Element = block ? "div" : "span";
	return (
		<Element data-markdoc-ai="" style={{ color: "#888", fontStyle: "italic" }}>
			{children}
		</Element>
	);
};
