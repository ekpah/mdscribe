import { getHTMLFromFragment } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import { List } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { selectInsertedInlineTag } from "../../editor-helpers/select-inserted-inline-tag";
import { toBlockContent } from "../../editor-helpers/selection-content";
import { ListTag } from "./list-tag";
import { ListTagPanel } from "./list-tag-panel";

export default defineTagEditor({
	buttons: [
		{
			blockOnly: true,
			className: "bg-solarized-yellow hover:bg-solarized-yellow/90",
			insert(editor) {
				// Marked text becomes the format of one entry, tags included.
				const { from, to } = editor.state.selection;
				const blocks = toBlockContent(editor.state.doc.slice(from, to).content);
				const content = blocks.length
					? getHTMLFromFragment(
							Fragment.fromArray(blocks.map((block) => editor.schema.nodeFromJSON(block))),
							editor.schema,
						)
					: "<p>…</p>";
				editor
					.chain()
					.focus()
					.insertContent({ attrs: { content, primary: "..." }, type: "listTag" })
					.command(selectInsertedInlineTag)
					.run();
			},
			label: "Liste",
			order: 6,
			title: "Liste: Format eines Eintrags, das sich pro Eintrag wiederholt",
		},
	],
	extensions: [ListTag],
	nodes: {
		// A list's entry fields are its own; nothing is shared with other tags.
		listTag: {
			icon: List,
			iconClassName: "text-solarized-yellow",
			iconWrapClassName: "bg-solarized-yellow/15",
			label: "Liste",
			Panel: ListTagPanel,
		},
	},
	pasteTags: ["list"],
});
