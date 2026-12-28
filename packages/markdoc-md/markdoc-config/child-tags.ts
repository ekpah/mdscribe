import type { Node } from "@markdoc/markdoc";

const WRAPPER_TYPES = new Set(["document", "inline", "paragraph"]);

/**
 * The tags named `name` that a node owns, e.g. the cases of a switch. Markdoc
 * can wrap them in paragraph or inline helper nodes, which are unwrapped; other
 * tags are not traversed, so a nested switch keeps its own cases.
 */
export const immediateChildTags = (node: Node, name: string): Node[] =>
	node.children.flatMap((child) => {
		if (child.type === "tag") {
			return child.tag === name ? [child] : [];
		}
		return WRAPPER_TYPES.has(child.type) ? immediateChildTags(child, name) : [];
	});
