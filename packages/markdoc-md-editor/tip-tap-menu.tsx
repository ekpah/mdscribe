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

import { getMarkdocEditorPlugins } from "./plugins";
import { tagEditorButtons } from "./tags/catalog";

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

				{tagEditorButtons.map((button) => (
					<Button
						className={cn(tagButtonClassName, button.className)}
						disabled={button.blockOnly && tableState?.active}
						key={button.label}
						onClick={() => button.insert(editor)}
						size="sm"
						title={button.title}
						type="button"
						variant="ghost"
					>
						<span>{button.label}</span>
					</Button>
				))}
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
