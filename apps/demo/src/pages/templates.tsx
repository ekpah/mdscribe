import { looksLikeExchange, parseExchange, serializeCollection } from "@mdscribe/core/exchange";
import { Button } from "@repo/design-system/components/ui/button";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { DownloadIcon, PlusIcon, UploadIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

import { PageArea } from "../page-area";
import { saveTemplate, useSession } from "../session";

const download = (text: string, name: string) => {
	const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
};

/** Creates each template of a text in the exchange format and reports what could not be read. */
const importTemplates = async (text: string) => {
	if (!looksLikeExchange(text)) {
		return { imported: 0, problems: ["Der Text ist keine MDScribe-Vorlage oder -Sammlung."] };
	}
	const problems: string[] = [];
	let imported = 0;
	try {
		const parsed = parseExchange(text);
		problems.push(...parsed.problems);
		for (const entry of parsed.entries) {
			if (entry.ok) {
				try {
					await saveTemplate(null, entry.template);
					imported += 1;
				} catch (error) {
					// One line per problem of the template; the others are still imported.
					problems.push(
						`${entry.template.title}: ${(error as Error).message.replaceAll("\n", " ")}`,
					);
				}
			} else {
				problems.push(entry.title ? `${entry.title}: ${entry.error}` : entry.error);
			}
		}
	} catch (error) {
		problems.push((error as Error).message);
	}
	return { imported, problems };
};

/** Pastes or loads a template or collection that another MDScribe installation copied. */
const Import = () => {
	const { reload } = useSession();
	const [text, setText] = useState("");
	const [problems, setProblems] = useState<string[]>([]);
	const [pending, startTransition] = useTransition();

	return (
		<section className="mt-8 flex flex-col gap-2">
			<h2 className="font-medium text-sm">Importieren</h2>
			<p className="text-muted-foreground text-xs">
				Füge eine kopierte Vorlage oder Sammlung ein (beginnt mit „mdscribe: template/v1“ oder
				„collection/v1“), oder lade die exportierte .md-Datei.
			</p>
			<Textarea
				aria-label="Vorlage oder Sammlung zum Importieren"
				className="min-h-28 font-mono text-xs"
				onChange={(event) => setText(event.target.value)}
				value={text}
			/>
			<div className="flex items-center gap-2">
				<Button
					disabled={!text.trim() || pending}
					onClick={() =>
						startTransition(async () => {
							const { imported, problems: found } = await importTemplates(text);
							setProblems(found);
							if (imported > 0) {
								await reload();
								toast.success(
									imported === 1 ? "1 Vorlage importiert." : `${imported} Vorlagen importiert.`,
								);
								setText("");
							}
						})
					}
					size="sm"
				>
					<UploadIcon /> Importieren
				</Button>
				<label className="cursor-pointer text-muted-foreground text-xs underline">
					Datei laden
					<input
						accept=".md,.txt,text/markdown,text/plain"
						className="sr-only"
						onChange={async (event) => {
							const file = event.target.files?.[0];
							if (file) {
								setText(await file.text());
							}
						}}
						type="file"
					/>
				</label>
			</div>
			{problems.length > 0 ? (
				<ul className="list-disc pl-5 text-destructive text-xs" role="alert">
					{problems.map((problem) => (
						<li key={problem}>{problem}</li>
					))}
				</ul>
			) : null}
		</section>
	);
};

/**
 * The template library: every template with a link to its page, and the export of all of
 * them. Admins also get a button for a new template and the import.
 */
export const TemplatesPage = () => {
	const { templates, user } = useSession();
	return (
		<PageArea>
			<div className="mb-5 flex flex-wrap items-center gap-2">
				<h1 className="mr-auto font-semibold text-lg max-sm:w-full">Vorlagen</h1>
				<Button
					disabled={templates.length === 0}
					onClick={() =>
						download(
							serializeCollection({ title: "MDScribe-Vorlagen" }, templates),
							"mdscribe-vorlagen.md",
						)
					}
					size="sm"
					variant="outline"
				>
					<DownloadIcon /> Alle exportieren
				</Button>
				{user.isAdmin ? (
					<Button render={<Link href="/templates/new" />} size="sm">
						<PlusIcon /> Neue Vorlage
					</Button>
				) : null}
			</div>
			{templates.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					Noch keine Vorlagen.{" "}
					{user.isAdmin ? "Leg eine an oder importiere eine Sammlung." : "Ein Admin legt sie an."}
				</p>
			) : (
				<ul className="divide-y rounded-md border">
					{templates.map((template) => (
						<li key={template.id}>
							<Link
								className="flex items-center justify-between gap-4 px-4 py-3 text-sm hover:bg-muted/50"
								href={`/templates/${template.id}`}
							>
								<span className="font-medium">{template.title}</span>
								<span className="text-muted-foreground text-xs">
									{new Date(template.updatedAt).toLocaleDateString("de-DE")}
								</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			{user.isAdmin ? <Import /> : null}
		</PageArea>
	);
};
