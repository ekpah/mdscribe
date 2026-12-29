import { serializeTemplate } from "@mdscribe/core/exchange";
import type { ExchangeTemplate } from "@mdscribe/core/exchange";
import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { Skeleton } from "@repo/design-system/components/ui/skeleton";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { CopyIcon, PlusIcon, SaveIcon, Trash2Icon, XIcon } from "lucide-react";
import { lazy, Suspense, useState, useTransition } from "react";
import { toast } from "sonner";
import { useLocation } from "wouter";

import { PageArea } from "../page-area";
import { deleteTemplate, saveTemplate, useSession } from "../session";
import type { Template } from "../session";

const ContentEditor = lazy(() => import("../content-editor"));

const EMPTY: ExchangeTemplate = { content: "", examples: [], information: "", title: "" };

/** Edits a template's text, instructions and examples, or without one writes a new one. */
export const EditPage = ({ template }: { template?: Template }) => {
	const { reload } = useSession();
	const [, navigate] = useLocation();
	const [values, setValues] = useState<ExchangeTemplate>(template ?? EMPTY);
	const [pending, startTransition] = useTransition();
	const [confirmDelete, setConfirmDelete] = useState(false);
	const [problem, setProblem] = useState("");
	const set = (change: Partial<ExchangeTemplate>) =>
		setValues((current) => ({ ...current, ...change }));

	const copy = template ? (
		<Button
			onClick={async () => {
				await navigator.clipboard.writeText(serializeTemplate(template));
				toast.success("Vorlage kopiert. Sie lässt sich in jeder MDScribe-Installation einfügen.");
			}}
			size="sm"
			variant="outline"
		>
			<CopyIcon /> <span className="max-sm:sr-only">Vorlage kopieren</span>
		</Button>
	) : null;

	return (
		<PageArea>
			<form
				className="flex flex-col gap-5"
				onSubmit={(event) => {
					event.preventDefault();
					setProblem("");
					startTransition(async () => {
						try {
							// TipTap keeps an empty line below a section or table that ends the text.
							const content = values.content.replace(/(?:\s*&nbsp;)+\s*$/u, "\n");
							const savedId = await saveTemplate(template?.id ?? null, { ...values, content });
							await reload();
							toast.success("Gespeichert.");
							navigate(`/templates/${savedId}`);
						} catch (error) {
							setProblem((error as Error).message || "Das Speichern hat nicht geklappt.");
						}
					});
				}}
			>
				<div className="flex flex-wrap items-end gap-2">
					<div className="mr-auto flex flex-1 flex-col gap-1.5 max-sm:basis-full">
						<Label htmlFor="title">Titel</Label>
						<Input
							id="title"
							onChange={(event) => set({ title: event.target.value })}
							required
							value={values.title}
						/>
					</div>
					{copy}
					{template ? (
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
									try {
										await deleteTemplate(template.id);
										await reload();
										navigate("/templates");
									} catch (error) {
										toast.error((error as Error).message || "Löschen fehlgeschlagen.");
									}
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
				{problem ? (
					<div
						className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
						role="alert"
					>
						<p className="font-medium text-destructive">Nicht gespeichert</p>
						<p className="whitespace-pre-line">{problem}</p>
					</div>
				) : null}
				<div className="flex flex-col gap-1.5">
					<span className="font-medium text-sm">Inhalt</span>
					<Suspense fallback={<Skeleton className="h-64 w-full" />}>
						<ContentEditor content={values.content} onChange={(content) => set({ content })} />
					</Suspense>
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
		</PageArea>
	);
};
