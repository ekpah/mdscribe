"use client";

import type { NodeViewProps } from "@tiptap/react";
import { NodeViewWrapper } from "@tiptap/react";
import { List } from "lucide-react";

import { TagChip, useSelectTagNode } from "../../editor-helpers/tag-chip";

/** The fields of one entry, read from the tags in its content. */
const entryFields = (content: string): string[] => [
	...new Set(
		[...content.matchAll(/<(?:info|switch|calc)\b[^>]*?\sprimary="([^"]+)"/giu)].map(
			([, name]) => name,
		),
	),
];

/** A chip in the text; clicking it opens the format of one entry below, as for a switch. */
export const ListTagView = ({ editor, node, getPos, selected }: NodeViewProps) => {
	const handleSelectTag = useSelectTagNode({ editor, getPos });
	const fields = entryFields(String(node.attrs.content ?? ""));
	return (
		<NodeViewWrapper
			as="span"
			className="mx-0.5 inline-block align-[-0.125em] leading-none has-[[data-switch-expansion]>*]:inline"
			contentEditable={false}
		>
			<TagChip
				color="yellow"
				dataType="markdoc-list"
				label="Liste"
				onSelect={handleSelectTag}
				selected={selected}
				summary={
					<>
						<List aria-hidden className="size-3 shrink-0 text-solarized-yellow" />
						<span className="max-w-[20ch] truncate font-mono text-foreground/80">
							{node.attrs.primary || <span className="text-muted-foreground italic">leer</span>}
						</span>
						{fields.length ? (
							<span className="max-w-[28ch] truncate text-muted-foreground">
								· {fields.join(", ")}
							</span>
						) : null}
					</>
				}
			/>
			<span data-switch-expansion="" className="block has-[*]:mt-1 has-[*]:mb-2" />
		</NodeViewWrapper>
	);
};
