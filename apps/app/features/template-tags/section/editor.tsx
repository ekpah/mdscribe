"use client";

import { Badge } from "@repo/design-system/components/ui/badge";
import { Button } from "@repo/design-system/components/ui/button";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import type { MarkdocEditorPlugin } from "markdoc-md-editor/plugins";

import { isEmptyParagraph } from "./section-merge";
import { SectionTag } from "./section-tag";
import { focusSectionTitle } from "./section-tag-view";
import { validateTemplateSections } from "./sections";
import sectionTag from "./tag";

const quote = (value: string) => JSON.stringify(value);

/**
 * Appends an empty section. Top-level text outside the sections joins the section
 * before it (or after it, at the start), so the first click puts the whole text in
 * the first section.
 */
const addSection = (editor: Editor) => {
	const { doc, schema } = editor.state;
	const ids = new Set<string>();
	for (const node of doc.children) {
		if (node.type.name === "sectionTag") {
			ids.add(String(node.attrs.id));
		}
	}
	const newSection = (content: ProseMirrorNode[]) => {
		let number = ids.size + 1;
		while (ids.has(`abschnitt-${number}`)) {
			number += 1;
		}
		ids.add(`abschnitt-${number}`);
		return schema.nodes.sectionTag.create(
			{ id: `abschnitt-${number}`, title: null },
			content.length ? content : schema.nodes.paragraph.create(),
		);
	};
	const sections: ProseMirrorNode[] = [];
	let loose: ProseMirrorNode[] = [];
	for (const node of doc.children) {
		if (node.type.name !== "sectionTag") {
			if (!isEmptyParagraph(node)) {
				loose.push(node);
			}
			continue;
		}
		const previous = sections.at(-1);
		if (loose.length && previous) {
			sections[sections.length - 1] = previous.copy(previous.content.append(Fragment.from(loose)));
		}
		sections.push(
			loose.length && !previous ? node.copy(Fragment.from(loose).append(node.content)) : node,
		);
		loose = [];
	}
	const last = sections.at(-1);
	if (!last) {
		sections.push(newSection(loose));
	} else if (loose.length) {
		sections[sections.length - 1] = last.copy(last.content.append(Fragment.from(loose)));
	}
	// The editor may add a trailing paragraph, so the new section's position comes from its predecessors.
	const pos = sections.reduce((size, section) => size + section.nodeSize, 0);
	sections.push(newSection([]));
	editor.view.dispatch(editor.state.tr.replaceWith(0, doc.content.size, sections));
	focusSectionTitle(editor, pos);
};

/** Below the text: adds a section, the way a template becomes a multi-part letter. */
const Footer = ({ editor }: { editor: Editor }) => (
	<Button
		className="mt-2 text-muted-foreground"
		onClick={() => addSection(editor)}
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
				oberster Ebene; „Neuer Abschnitt“ unter dem Text legt einen an, und der übrige Text kommt in
				den ersten Abschnitt. ✕ im Kopf, „Zusammenführen“ zwischen zwei Abschnitten oder ⌫ am Anfang
				eines Abschnitts führt ihn mit dem darüber zusammen; „Rückgängig“ im Hinweis stellt ihn
				wieder her.
			</p>
		</div>
	</div>
);

/** The `section` tag in the template editor: its node, "Neuer Abschnitt" below the text and its help. */
export const sectionEditor: MarkdocEditorPlugin = {
	Footer,
	Help,
	extensions: [SectionTag],
	renderers: {
		section: (element, innerContent) => {
			const title = element.getAttribute("title");
			const titleAttribute = title ? ` title=${quote(title)}` : "";
			const type = element.getAttribute("type");
			const typeAttribute = type ? ` type=${quote(type)}` : "";
			return `{% section id=${quote(element.getAttribute("id") ?? "")}${titleAttribute}${typeAttribute} %}\n${innerContent}{% /section %}\n\n`;
		},
	},
	tags: { section: sectionTag },
	validate: validateTemplateSections,
};
