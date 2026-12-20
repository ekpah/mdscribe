"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { CopyIcon, PlusIcon, SaveIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { browserOnly, useNavigation } from "./navigation";

// The editor ships TipTap and Markdoc; load it only on this page, in the browser.
const TipTap = browserOnly(
	() => import("markdoc-md-editor/tip-tap"),
	<Skeleton className="h-64 w-full" />,
);

/** What a template holds besides its id. */
export interface TemplateFields {
	content: string;
	examples: string[];
	information: string;
	title: string;
}

interface TemplateEditorProps {
	/** The template in the exchange format, for a template that exists. */
	exportText: string | null;
	initial: TemplateFields;
	/** Deletes the template; without it, there is nothing to delete yet. */
	onDelete?: () => Promise<void>;
	/** Saves the template and returns its id; the editor then opens its page. */
	onSave: (values: TemplateFields) => Promise<string>;
}

/** A template's text, instructions and examples, as the person who maintains it edits them. */
export const TemplateEditor = ({ exportText, initial, onDelete, onSave }: TemplateEditorProps) => {
	const { navigate } = useNavigation();
	const [values, setValues] = useState(initial);
	const [pending, startTransition] = useTransition();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const set = (change: Partial<TemplateFields>) =>
		setValues((current) => ({ ...current, ...change }));

	const copy = exportText ? (
		<Button
			onClick={async () => {
				await navigator.clipboard.writeText(exportText);
				toast.success("Vorlage kopiert. Sie lässt sich in jeder MDScribe-Installation einfügen.");
			}}
			size="sm"
			variant="outline"
		>
			<CopyIcon /> Vorlage kopieren
		</Button>
	) : null;

	return (
		<form
			className="flex flex-col gap-5"
			onSubmit={(event) => {
				event.preventDefault();
				startTransition(async () => {
					try {
						const savedId = await onSave(values);
						toast.success("Gespeichert.");
						navigate(`/templates/${savedId}`);
					} catch (error) {
						toast.error((error as Error).message || "Speichern fehlgeschlagen.");
					}
				});
			}}
		>
			<div className="flex flex-wrap items-end gap-2">
				<div className="flex min-w-64 flex-1 flex-col gap-1.5">
					<Label htmlFor="title">Titel</Label>
					<Input
						id="title"
						onChange={(event) => set({ title: event.target.value })}
						required
						value={values.title}
					/>
				</div>
				{copy}
				{onDelete ? (
					<Button
						disabled={pending}
						onBlur={() => setConfirmDelete(false)}
						onClick={() => {
							// The first click asks, the second deletes.
							if (!confirmDelete) {
								setConfirmDelete(true);
								return;
							}
							startTransition(async () => {
								await onDelete();
								navigate("/templates");
							});
						}}
						size="sm"
						type="button"
						variant={confirmDelete ? "destructive" : "outline"}
					>
						<Trash2Icon /> {confirmDelete ? "Wirklich löschen?" : "Löschen"}
					</Button>
				) : null}
				<Button disabled={pending} size="sm" type="submit">
					<SaveIcon /> Speichern
				</Button>
			</div>
			<div className="flex flex-col gap-1.5">
				<span className="font-medium text-sm">Inhalt</span>
				<div className="min-h-64 rounded-md border p-3">
					<TipTap
						autofocus={false}
						note={values.content}
						setContent={(content) => set({ content })}
					/>
				</div>
			</div>
			<div className="flex flex-col gap-1.5">
				<Label htmlFor="information">Anweisungen an die KI</Label>
				<Textarea
					id="information"
					onChange={(event) => set({ information: event.target.value })}
					placeholder="Z. B. Stil, Länge, was immer erwähnt werden soll."
					value={values.information}
				/>
			</div>
			<div className="flex flex-col gap-2">
				<span className="font-medium text-sm">Beispiele</span>
				{values.examples.map((example, index) => (
					<div className="flex gap-2" key={index}>
						<Textarea
							aria-label={`Beispiel ${index + 1}`}
							onChange={(event) =>
								set({
									examples: values.examples.map((item, itemIndex) =>
										itemIndex === index ? event.target.value : item,
									),
								})
							}
							value={example}
						/>
						<Button
							aria-label={`Beispiel ${index + 1} entfernen`}
							onClick={() =>
								set({ examples: values.examples.filter((_, itemIndex) => itemIndex !== index) })
							}
							size="icon"
							type="button"
							variant="ghost"
						>
							<XIcon />
						</Button>
					</div>
				))}
				<Button
					className="self-start"
					onClick={() => set({ examples: [...values.examples, ""] })}
					size="sm"
					type="button"
					variant="outline"
				>
					<PlusIcon /> Beispiel hinzufügen
				</Button>
			</div>
		</form>
	);
};
