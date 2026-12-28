import { getChangedRanges } from "@tiptap/core";
import { ChevronsDownUp } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { toBlockContent } from "../../editor-helpers/selection-content";
import { DetailsTag } from "./details-tag";
import { DetailsTagPanel } from "./details-tag-panel";
import { focusDetailsSummary } from "./details-tag-view";

export default defineTagEditor({
	buttons: [
		{
			blockOnly: true,
			className: "bg-solarized-violet hover:bg-solarized-violet/90",
			insert(editor) {
				// Marked content becomes the section body, the way a marked value
				// becomes the primary of an info tag.
				const { from, to } = editor.state.selection;
				const markedBlocks = toBlockContent(editor.state.doc.slice(from, to).content);
				let insertedPosition: number | null = null;
				// Android Chrome can lock up when ProseMirror mounts a contentful node
				// view while its contenteditable root still owns DOM focus. The toolbar
				// tap does not blur that root, so blur it before changing the document;
				// the summary field receives focus after its node view mounts below.
				editor.view.dom.blur();
				editor
					.chain()
					.insertContentAt(
						{ from, to },
						{
							attrs: { open: false, summary: null },
							content: markedBlocks.length > 0 ? markedBlocks : [{ type: "paragraph" }],
							type: "detailsTag",
						},
					)
					.command(({ tr }) => {
						// Replacement fitting can include a paragraph boundary before the
						// inserted node, so search the changed range instead of assuming its
						// start is the details position. The first match is the new wrapper;
						// returning false skips existing details nested inside it.
						for (const { newRange } of getChangedRanges(tr)) {
							tr.doc.nodesBetween(newRange.from, newRange.to, (node, pos) => {
								if (
									insertedPosition === null &&
									pos >= newRange.from &&
									node.type.name === "detailsTag"
								) {
									insertedPosition = pos;
									return false;
								}
								return insertedPosition === null;
							});
							if (insertedPosition !== null) {
								break;
							}
						}
						return true;
					})
					.run();
				// The summary is typed inline on the section's first line.
				if (insertedPosition !== null) {
					focusDetailsSummary(editor, insertedPosition);
				}
			},
			label: "Details",
			order: 5,
		},
	],
	extensions: [DetailsTag],
	nodes: {
		// A details section has no shared variable identity; label and default
		// state are local to each occurrence.
		detailsTag: {
			icon: ChevronsDownUp,
			iconClassName: "text-solarized-violet",
			iconWrapClassName: "bg-solarized-violet/15",
			label: "Details",
			Panel: DetailsTagPanel,
		},
	},
	pasteTags: ["details"],
});
