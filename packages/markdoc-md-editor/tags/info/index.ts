import { Info } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { getPrimaryFromSelection } from "../../editor-helpers/get-primary-from-selection";
import { selectInsertedInlineTag } from "../../editor-helpers/select-inserted-inline-tag";
import { InfoTag } from "./info-tag";
import { InfoTagPanel } from "./info-tag-panel";

export default defineTagEditor({
	buttons: [
		{
			className: "bg-solarized-blue hover:bg-solarized-blue/90",
			insert(editor) {
				const selectedPrimary = getPrimaryFromSelection(editor.state);
				editor
					.chain()
					.focus()
					.insertContent({ attrs: { primary: selectedPrimary ?? "..." }, type: "infoTag" })
					.command(selectInsertedInlineTag)
					.run();
			},
			label: "Info",
			order: 1,
		},
	],
	extensions: [InfoTag],
	nodes: {
		infoTag: {
			icon: Info,
			iconClassName: "text-solarized-blue",
			iconWrapClassName: "bg-solarized-blue/15",
			label: "Info",
			Panel: InfoTagPanel,
			sharedAttributes: ["description", "label", "primary", "source", "type", "unit"],
		},
	},
	pasteTags: ["info"],
});
