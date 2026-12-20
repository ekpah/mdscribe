"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { UploadIcon } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

export interface ImportResult {
	imported: number;
	problems: string[];
}

/** Pastes or loads a template or collection that another MDScribe installation copied. */
export const ImportTemplates = ({
	onImport,
}: {
	/** Imports the pasted text, such as with Core's `parseExchange`. */
	onImport: (text: string) => Promise<ImportResult>;
}) => {
	const [text, setText] = useState("");
	const [problems, setProblems] = useState<string[]>([]);
	const [pending, startTransition] = useTransition();

	return (
		<section className="mt-8 flex flex-col gap-2">
			<h2 className="font-medium text-sm">Importieren</h2>
			<p className="text-muted-foreground text-xs">
				Fügen Sie eine kopierte Vorlage oder Sammlung ein (beginnt mit „mdscribe: template/v1“ oder
				„collection/v1“), oder laden Sie die exportierte .md-Datei.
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
							const result = await onImport(text);
							setProblems(result.problems);
							if (result.imported > 0) {
								toast.success(
									result.imported === 1
										? "1 Vorlage importiert."
										: `${result.imported} Vorlagen importiert.`,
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
