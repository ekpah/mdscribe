import { Button } from "@repo/design-system/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@repo/design-system/components/ui/tooltip";
import { cn } from "@repo/design-system/lib/utils";
import { getChangedRanges, getHTMLFromFragment } from "@tiptap/core";
import type { JSONContent } from "@tiptap/core";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Editor } from "@tiptap/react";
import { useEditorState } from "@tiptap/react";
import {
	Bold,
	Heading1,
	Heading2,
	Heading3,
	HelpCircle,
	Italic,
	List,
	Redo,
	Table,
	Undo,
} from "lucide-react";

import { getPrimaryFromSelection } from "./editor-helpers/get-primary-from-selection";
import { selectInsertedInlineTag } from "./editor-helpers/select-inserted-inline-tag";
import { getMarkdocEditorPlugins } from "./plugins";
import { focusDetailsSummary } from "./tiptap-extension/editorNodes/detailsTag/details-tag-view";

/**
 * Turns a selection into valid block content for a container tag: whole blocks
 * keep their type, while inline runs (a marked phrase) become a paragraph.
 */
const toBlockContent = (fragment: Fragment): JSONContent[] => {
	const blocks: JSONContent[] = [];
	let inline: JSONContent[] = [];
	const flushInline = () => {
		if (inline.length > 0) {
			blocks.push({ content: inline, type: "paragraph" });
			inline = [];
		}
	};

	for (let index = 0; index < fragment.childCount; index += 1) {
		const child = fragment.child(index);
		if (child.isBlock) {
			flushInline();
			blocks.push(child.toJSON() as JSONContent);
		} else {
			inline.push(child.toJSON() as JSONContent);
		}
	}
	flushInline();

	return blocks;
};

/**
 * The marked content of a branching tag (switch, condition) seeds its first
 * case rather than its primary: a marked phrase is the text of one option, not
 * the variable that selects between them. Case content is inline, so marked
 * blocks are joined with line breaks.
 */
const getFirstCaseFromSelection = (editor: Editor): { content: string; text: string } => {
	const { doc, schema, selection } = editor.state;
	if (selection.empty) {
		return { content: "...", text: "..." };
	}
	const fragment = doc.slice(selection.from, selection.to).content;
	const lineBreak = schema.nodes.hardBreak?.create();
	const nodes: ProseMirrorNode[] = [];
	for (let index = 0; index < fragment.childCount; index += 1) {
		const child = fragment.child(index);
		if (child.isInline) {
			nodes.push(child);
			continue;
		}
		if (index > 0 && lineBreak) {
			nodes.push(lineBreak);
		}
		child.descendants((node) => {
			if (node.isInline) {
				nodes.push(node);
			}
			return !node.isInline;
		});
	}
	return {
		content: getHTMLFromFragment(Fragment.fromArray(nodes), schema),
		text: doc.textBetween(selection.from, selection.to, " ").trim(),
	};
};

const MenuBar = ({ editor }: { editor: Editor | null }) => {
	const tableState = useEditorState({
		editor,
		selector: ({ editor: current }) => {
			if (!current || current.isDestroyed || !current.isActive("table")) {
				return { active: false, canMerge: false, canSplit: false };
			}
			return {
				active: true,
				canMerge: current.can().mergeCells(),
				canSplit: current.can().splitCell(),
			};
		},
	});
	if (!editor) {
		return null;
	}

	const toolbarButtonClassName =
		"h-7 w-7 rounded-xs px-0 text-foreground/75 hover:bg-solarized-blue/10 hover:text-foreground";
	const activeToolbarButtonClassName =
		"bg-solarized-blue/15 text-solarized-blue hover:bg-solarized-blue/20 hover:text-solarized-blue";
	const tagButtonClassName =
		"h-7 rounded-xs px-2 text-[11px] font-semibold text-white transition-colors hover:text-white";
	const separatorClassName = "mx-0.5 h-5 w-px bg-solarized-blue/20";

	const handlers = {
		handleInsertCalcTag() {
			const selectedPrimary = getPrimaryFromSelection(editor.state);
			editor
				.chain()
				.focus()
				.insertContent({
					attrs: {
						formula: "",
						primary: selectedPrimary,
						unit: "",
					},
					type: "calcTag",
				})
				.command(selectInsertedInlineTag)
				.run();
		},
		handleInsertConditionTag() {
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
		handleInsertDetailsTag() {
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
		handleInsertInfoTag() {
			const selectedPrimary = getPrimaryFromSelection(editor.state);
			editor
				.chain()
				.focus()
				.insertContent({
					attrs: { primary: selectedPrimary ?? "..." },
					type: "infoTag",
				})
				.command(selectInsertedInlineTag)
				.run();
		},
		handleInsertListTag() {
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
		handleInsertSwitchTag() {
			const firstCase = getFirstCaseFromSelection(editor);
			editor
				.chain()
				.focus()
				.insertContent({
					attrs: {
						cases: [{ ...firstCase, primary: "Option 1" }],
						primary: "...",
					},
					type: "switchTag",
				})
				.command(selectInsertedInlineTag)
				.run();
		},
		handleRedo() {
			editor.chain().focus().redo().run();
		},
		handleToggleBold() {
			editor.chain().focus().toggleBold().run();
		},
		handleToggleBulletList() {
			editor.chain().focus().toggleBulletList().run();
		},
		handleToggleH1() {
			editor.chain().focus().toggleHeading({ level: 1 }).run();
		},
		handleToggleH2() {
			editor.chain().focus().toggleHeading({ level: 2 }).run();
		},
		handleToggleH3() {
			editor.chain().focus().toggleHeading({ level: 3 }).run();
		},
		handleToggleItalic() {
			editor.chain().focus().toggleItalic().run();
		},
		handleUndo() {
			editor.chain().focus().undo().run();
		},
	};

	return (
		<div className="flex items-center gap-2 overflow-x-auto border-b border-b-solarized-blue/30 bg-solarized-blue/5 px-2 py-1.5">
			<div className="flex flex-wrap items-center gap-0.5">
				<Button
					aria-label="Fett"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("bold") && activeToolbarButtonClassName,
					)}
					disabled={!editor.can().chain().focus().toggleBold().run()}
					onClick={handlers.handleToggleBold}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Bold className="h-3.5 w-3.5" />
				</Button>
				<Button
					aria-label="Kursiv"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("italic") && activeToolbarButtonClassName,
					)}
					disabled={!editor.can().chain().focus().toggleItalic().run()}
					onClick={handlers.handleToggleItalic}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Italic className="h-3.5 w-3.5" />
				</Button>

				<div className={separatorClassName} />

				<Button
					aria-label="Überschrift 1"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("heading", { level: 1 }) && activeToolbarButtonClassName,
					)}
					disabled={tableState?.active}
					onClick={handlers.handleToggleH1}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Heading1 className="h-3.5 w-3.5" />
				</Button>
				<Button
					aria-label="Überschrift 2"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("heading", { level: 2 }) && activeToolbarButtonClassName,
					)}
					disabled={tableState?.active}
					onClick={handlers.handleToggleH2}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Heading2 className="h-3.5 w-3.5" />
				</Button>
				<Button
					aria-label="Überschrift 3"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("heading", { level: 3 }) && activeToolbarButtonClassName,
					)}
					disabled={tableState?.active}
					onClick={handlers.handleToggleH3}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Heading3 className="h-3.5 w-3.5" />
				</Button>

				<div className={separatorClassName} />

				<Button
					aria-label="Aufzählung"
					className={cn(
						toolbarButtonClassName,
						editor.isActive("bulletList") && activeToolbarButtonClassName,
					)}
					disabled={tableState?.active}
					onClick={handlers.handleToggleBulletList}
					size="sm"
					type="button"
					variant="ghost"
				>
					<List className="h-4 w-4" />
				</Button>

				<DropdownMenu>
					<DropdownMenuTrigger
						aria-label="Tabelle"
						className={cn(
							toolbarButtonClassName,
							"inline-flex items-center justify-center",
							tableState?.active && activeToolbarButtonClassName,
						)}
					>
						<Table className="h-4 w-4" />
					</DropdownMenuTrigger>
					<DropdownMenuContent>
						<DropdownMenuItem
							disabled={tableState?.active}
							onClick={() =>
								editor.chain().focus().insertTable({ cols: 3, rows: 3, withHeaderRow: true }).run()
							}
						>
							Tabelle einfügen
						</DropdownMenuItem>
						{tableState?.active && (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuItem onClick={() => editor.chain().focus().addRowBefore().run()}>
									Zeile darüber
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => editor.chain().focus().addRowAfter().run()}>
									Zeile darunter
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => editor.chain().focus().addColumnBefore().run()}>
									Spalte links
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => editor.chain().focus().addColumnAfter().run()}>
									Spalte rechts
								</DropdownMenuItem>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									disabled={!tableState.canMerge}
									onClick={() => editor.chain().focus().mergeCells().run()}
								>
									Zellen verbinden
								</DropdownMenuItem>
								<DropdownMenuItem
									disabled={!tableState.canSplit}
									onClick={() => editor.chain().focus().splitCell().run()}
								>
									Zelle teilen
								</DropdownMenuItem>
								<DropdownMenuSeparator />
								<DropdownMenuItem onClick={() => editor.chain().focus().deleteRow().run()}>
									Zeile löschen
								</DropdownMenuItem>
								<DropdownMenuItem onClick={() => editor.chain().focus().deleteColumn().run()}>
									Spalte löschen
								</DropdownMenuItem>
								<DropdownMenuItem
									variant="destructive"
									onClick={() => editor.chain().focus().deleteTable().run()}
								>
									Tabelle löschen
								</DropdownMenuItem>
							</>
						)}
						<DropdownMenuSeparator />
						<p className="max-w-60 px-2 py-1.5 text-xs text-muted-foreground">
							Ein Absatz pro Zelle, mit Zeilenumbrüchen und Textformatierung. Verbindungen dürfen
							keine Zeile vollständig überdecken.
						</p>
					</DropdownMenuContent>
				</DropdownMenu>

				<div className={separatorClassName} />

				<Button
					aria-label="Rückgängig"
					className={toolbarButtonClassName}
					disabled={!editor.can().chain().focus().undo().run()}
					onClick={handlers.handleUndo}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Undo className="h-3.5 w-3.5" />
				</Button>
				<Button
					aria-label="Wiederholen"
					className={toolbarButtonClassName}
					disabled={!editor.can().chain().focus().redo().run()}
					onClick={handlers.handleRedo}
					size="sm"
					type="button"
					variant="ghost"
				>
					<Redo className="h-3.5 w-3.5" />
				</Button>

				<div className={separatorClassName} />

				<Button
					className={cn(tagButtonClassName, "bg-solarized-blue hover:bg-solarized-blue/90")}
					onClick={handlers.handleInsertInfoTag}
					size="sm"
					type="button"
					variant="ghost"
				>
					<span>Info</span>
				</Button>
				<Button
					className={cn(tagButtonClassName, "bg-solarized-green hover:bg-solarized-green/90")}
					onClick={handlers.handleInsertSwitchTag}
					size="sm"
					type="button"
					variant="ghost"
				>
					<span>Switch</span>
				</Button>
				<Button
					className={cn(tagButtonClassName, "bg-solarized-cyan hover:bg-solarized-cyan/90")}
					onClick={handlers.handleInsertConditionTag}
					size="sm"
					type="button"
					variant="ghost"
				>
					<span>Condition</span>
				</Button>
				<Button
					className={cn(tagButtonClassName, "bg-solarized-orange hover:bg-solarized-orange/90")}
					onClick={handlers.handleInsertCalcTag}
					size="sm"
					type="button"
					variant="ghost"
				>
					<span>Calc</span>
				</Button>
				<Button
					className={cn(tagButtonClassName, "bg-solarized-violet hover:bg-solarized-violet/90")}
					disabled={tableState?.active}
					onClick={handlers.handleInsertDetailsTag}
					size="sm"
					type="button"
					variant="ghost"
				>
					<span>Details</span>
				</Button>
				<Button
					className={cn(tagButtonClassName, "bg-solarized-yellow hover:bg-solarized-yellow/90")}
					disabled={tableState?.active}
					onClick={handlers.handleInsertListTag}
					size="sm"
					title="Liste: Format eines Eintrags, das sich pro Eintrag wiederholt"
					type="button"
					variant="ghost"
				>
					<span>Liste</span>
				</Button>
				{getMarkdocEditorPlugins().map(({ Toolbar }, index) =>
					Toolbar ? (
						<Toolbar editor={editor} key={index} tagButtonClassName={tagButtonClassName} />
					) : null,
				)}

				<TooltipProvider delay={200}>
					<Tooltip>
						<TooltipTrigger
							className={cn(toolbarButtonClassName, "inline-flex items-center justify-center")}
						>
							<HelpCircle className="h-3.5 w-3.5" />
						</TooltipTrigger>
						<TooltipContent side="bottom">
							<p>Dies sind spezielle Tags, die in Ihr Dokument eingefügt werden können.</p>
							<p className="mt-1">
								<a
									className="text-primary hover:underline"
									href="https://mdscribe.de/docs/markdoc-md/tags/"
									rel="noopener noreferrer"
									target="_blank"
								>
									Erfahre mehr →
								</a>
							</p>
						</TooltipContent>
					</Tooltip>
				</TooltipProvider>
			</div>
		</div>
	);
};

export default MenuBar;
