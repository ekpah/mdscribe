import { Calculator } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { getPrimaryFromSelection } from "../../editor-helpers/get-primary-from-selection";
import { selectInsertedInlineTag } from "../../editor-helpers/select-inserted-inline-tag";
import { CalcTag } from "./calc-tag";
import { CalcTagPanel } from "./calc-tag-panel";

export default defineTagEditor({
	buttons: [
		{
			className: "bg-solarized-orange hover:bg-solarized-orange/90",
			insert(editor) {
				const selectedPrimary = getPrimaryFromSelection(editor.state);
				editor
					.chain()
					.focus()
					.insertContent({
						attrs: { formula: "", primary: selectedPrimary, unit: "" },
						type: "calcTag",
					})
					.command(selectInsertedInlineTag)
					.run();
			},
			label: "Calc",
			order: 4,
		},
	],
	extensions: [CalcTag],
	nodes: {
		calcTag: {
			icon: Calculator,
			iconClassName: "text-solarized-orange",
			iconWrapClassName: "bg-solarized-orange/15",
			label: "Calc",
			Panel: CalcTagPanel,
			sharedAttributes: [
				"components",
				"description",
				"formula",
				"label",
				"primary",
				"source",
				"unit",
			],
		},
	},
	// `score` is the older name of `calc`.
	pasteTags: ["calc", "score"],
});
