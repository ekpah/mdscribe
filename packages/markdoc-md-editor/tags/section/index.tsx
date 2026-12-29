"use client";

import { Badge } from "@repo/design-system/components/ui/badge";
import { Button } from "@repo/design-system/components/ui/button";
import type { Editor } from "@tiptap/react";
import { Plus } from "lucide-react";

import { defineTagEditor } from "../../editor-helpers/define-tag-editor";
import { SectionTag } from "./section-tag";
import { focusSectionTitle } from "./section-tag-view";

/** Inserts an empty section below the block with the caret; the text around it stays. */
const insertSection = (editor: Editor) => {
	const { doc, schema, selection } = editor.state;
	const { $to } = selection;
	const ids = new Set(
		doc.children
			.filter((node) => node.type.name === "sectionTag")
			.map((node) => String(node.attrs.id)),
	);
	let number = ids.size + 1;
	while (ids.has(`abschnitt-${number}`)) {
		number += 1;
	}
	// Before the first click the caret stands at the very start; the section then goes last.
	const pos = $to.pos > 1 && $to.depth > 0 ? $to.after(1) : doc.content.size;
	editor.view.dispatch(
		editor.state.tr.insert(
			pos,
			schema.nodes.sectionTag.create(
				{ id: `abschnitt-${number}`, title: null },
				schema.nodes.paragraph.create(),
			),
		),
	);
	focusSectionTitle(editor, pos);
};

/** Below the text: adds a section, the way a template becomes a multi-part letter. */
const Footer = ({ editor }: { editor: Editor }) => (
	<Button
		className="mt-2 text-muted-foreground"
		onClick={() => insertSection(editor)}
		size="sm"
		title="Abschnitt: ein Teil des Dokuments, z. B. die Anamnese eines Briefs"
		type="button"
		variant="ghost"
	>
		<Plus className="size-4" />
		Neuer Abschnitt
	</Button>
);

const Help = () => (
	<div className="space-y-3 rounded-lg bg-muted/40 p-3">
		<div className="space-y-1.5">
			<div className="flex items-center gap-2">
				<Badge className="bg-foreground/70 text-xs">Abschnitt</Badge>
				<span className="font-medium text-xs">Teil eines Dokuments</span>
			</div>
			<p className="text-muted-foreground text-xs leading-relaxed">
				Teilt ein Dokument in benannte Abschnitte, z. B. Diagnosen, Anamnese und Epikrise eines
				Briefs. Beim Generieren entsteht jeder Abschnitt als eigenes Feld. Abschnitte stehen auf
				oberster Ebene; „Neuer Abschnitt“ unter dem Text legt einen unter dem Absatz mit dem Cursor
				an. Text außerhalb der Abschnitte bleibt stehen, wie er ist. ✕ im Kopf, „Zusammenführen“
				zwischen zwei Abschnitten oder ⌫ am Anfang eines Abschnitts führt ihn mit dem darüber
				zusammen; „Rückgängig“ im Hinweis stellt ihn wieder her.
			</p>
		</div>
	</div>
);

/** The `section` tag in the template editor: its node, "Neuer Abschnitt" below the text and its help. */
export default defineTagEditor({
	extensions: [SectionTag],
	Footer,
	Help,
	pasteTags: ["section"],
});
