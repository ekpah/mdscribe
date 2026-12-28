import { Code2, CornerDownRight, GitBranch } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { selectInsertedInlineTag } from "../../editor-helpers/select-inserted-inline-tag";
import { getFirstCaseFromSelection } from "../../editor-helpers/selection-content";
import { CaseTag } from "./case-tag";
import { CaseTagPanel } from "./case-tag-panel";
import { ConditionTag } from "./condition-tag";
import { ConditionTagPanel } from "./condition-tag-panel";
import { SwitchTag } from "./switch-tag";
import { SwitchTagPanel } from "./switch-tag-panel";

export default defineTagEditor({
	buttons: [
		{
			className: "bg-solarized-green hover:bg-solarized-green/90",
			insert(editor) {
				const firstCase = getFirstCaseFromSelection(editor);
				editor
					.chain()
					.focus()
					.insertContent({
						attrs: { cases: [{ ...firstCase, primary: "Option 1" }], primary: "..." },
						type: "switchTag",
					})
					.command(selectInsertedInlineTag)
					.run();
			},
			label: "Switch",
			order: 2,
		},
		{
			className: "bg-solarized-cyan hover:bg-solarized-cyan/90",
			insert(editor) {
				const firstCase = getFirstCaseFromSelection(editor);
				editor
					.chain()
					.focus()
					.insertContent({
						attrs: {
							cases: [
								{ ...firstCase, gt: 0, primary: "" },
								{ isDefault: true, primary: "", text: "..." },
							],
							primary: "...",
						},
						type: "conditionTag",
					})
					.command(selectInsertedInlineTag)
					.run();
			},
			label: "Condition",
			order: 3,
		},
	],
	extensions: [CaseTag, ConditionTag, SwitchTag],
	nodes: {
		caseTag: {
			icon: CornerDownRight,
			iconClassName: "text-solarized-cyan",
			iconWrapClassName: "bg-solarized-cyan/15",
			label: "Case",
			Panel: CaseTagPanel,
		},
		// A condition only references variables; its member names and group
		// metadata are local to each occurrence.
		conditionTag: {
			icon: GitBranch,
			iconClassName: "text-solarized-cyan",
			iconWrapClassName: "bg-solarized-cyan/15",
			label: "Condition",
			Panel: ConditionTagPanel,
		},
		switchTag: {
			icon: Code2,
			iconClassName: "text-solarized-green",
			iconWrapClassName: "bg-solarized-green/15",
			label: "Switch",
			Panel: SwitchTagPanel,
			sharedAttributes: ["description", "primary", "source", "type", "unit"],
		},
	},
	pasteTags: ["condition", "switch"],
});
