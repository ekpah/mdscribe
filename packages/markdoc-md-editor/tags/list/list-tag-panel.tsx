"use client";

import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useId, useRef } from "react";

import { updateMarkdocTagAttributes } from "../../tag-inspector/use-selected-markdoc-tag";

export const ListTagPanel = ({
	editor,
	node,
	pos,
	selectPrimary,
}: {
	editor: Editor;
	node: ProseMirrorNode;
	pos: number;
	selectPrimary: boolean;
}) => {
	const id = useId();
	const primaryRef = useRef<HTMLInputElement>(null);
	const update = useCallback(
		(attrs: Record<string, unknown>) => updateMarkdocTagAttributes(editor, pos, attrs),
		[editor, pos],
	);

	useEffect(() => {
		if (selectPrimary) {
			primaryRef.current?.focus();
			primaryRef.current?.select();
		}
	}, [selectPrimary]);

	return (
		<div className="space-y-4">
			<div className="space-y-1.5">
				<Label className="font-medium text-xs" htmlFor={`${id}-primary`}>
					Name der Liste
				</Label>
				<Input
					className="h-8 font-mono text-sm"
					id={`${id}-primary`}
					placeholder="z.B. polypen"
					ref={primaryRef}
					value={node.attrs.primary ?? ""}
					onChange={(event) => update({ primary: event.target.value.trim() })}
				/>
			</div>
			<div className="space-y-1.5">
				<Label className="font-medium text-xs" htmlFor={`${id}-label`}>
					Bezeichnung eines Eintrags (optional)
				</Label>
				<Input
					className="h-8 text-sm"
					id={`${id}-label`}
					placeholder="z.B. Polyp"
					value={node.attrs.label ?? ""}
					onChange={(event) => update({ label: event.target.value || null })}
				/>
				<p className="text-muted-foreground text-xs">
					Erscheint auf der Vorlagenseite als „+ Polyp“ und in den Eintragsmenüs.
				</p>
			</div>
			<div className="space-y-1.5">
				<Label className="font-medium text-xs" htmlFor={`${id}-join`}>
					Verbindung zwischen Einträgen (optional)
				</Label>
				<Input
					className="h-8 font-mono text-sm"
					id={`${id}-join`}
					placeholder='z.B. ", " oder " sowie "'
					value={node.attrs.join ?? ""}
					onChange={(event) => update({ join: event.target.value || null })}
				/>
				<p className="text-muted-foreground text-xs">
					Steht zwischen zwei Einträgen, nicht nach dem letzten. Leerzeichen zählen mit.
				</p>
			</div>
			<div className="space-y-1.5">
				<Label className="font-medium text-xs" htmlFor={`${id}-description`}>
					Beschreibung für die KI (optional)
				</Label>
				<Textarea
					className="min-h-16 text-sm"
					id={`${id}-description`}
					placeholder="z.B. Jeder abgetragene Polyp mit Größe und Lage"
					value={node.attrs.description ?? ""}
					onChange={(event) => update({ description: event.target.value || null })}
				/>
			</div>
			<p className="text-muted-foreground text-xs">
				Das Format eines Eintrags bearbeiten Sie im aufgeklappten Tag. Darin sind alle Tags außer
				Abschnitten und weiteren Listen erlaubt.
			</p>
		</div>
	);
};
