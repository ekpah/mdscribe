"use client";

import { Textarea } from "@repo/design-system/components/ui/textarea";
import { cn } from "@repo/design-system/lib/utils";
import { ArrowLeftIcon, ShieldCheckIcon } from "lucide-react";

import { CaseFiles, useCase } from "@/app/_components/case";

/** What is known about the patient; the template is chosen in the sidebar afterwards. */
export const CaseForm = ({
	hasTemplates,
	maxFileMegabytes,
}: {
	hasTemplates: boolean;
	maxFileMegabytes: number;
}) => {
	const { background, filled, setBackground } = useCase();
	const next = filled
		? "Wähle jetzt eine Vorlage aus der Liste links."
		: "Danach wählst du links eine Vorlage.";
	return (
		<>
			<div className="grid gap-6 md:grid-cols-[1.6fr_1fr]">
				<label className="flex flex-col gap-1.5">
					<span className="font-medium text-sm">Hintergrund</span>
					<Textarea
						className="field-sizing-fixed min-h-[max(13rem,calc(100dvh-34rem))] flex-1 resize-none bg-background text-sm leading-relaxed"
						onChange={(event) => setBackground(event.target.value)}
						placeholder="Vorbriefe, Vordiagnosen, Befunde, Medikation: einfach hineinkopieren …"
						value={background}
					/>
				</label>
				<div className="flex min-w-0 flex-col gap-1.5">
					<span className="font-medium text-sm">Dateien</span>
					<CaseFiles maxFileMegabytes={maxFileMegabytes} />
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
				<p
					className={cn(
						"flex items-center gap-2",
						filled && hasTemplates ? "font-medium text-solarized-blue" : "text-muted-foreground",
					)}
				>
					{hasTemplates ? <ArrowLeftIcon aria-hidden className="size-4" /> : null}
					{hasTemplates ? next : "Es gibt noch keine Vorlagen. Ein Admin legt sie an."}
				</p>
				<p className="ml-auto flex items-center gap-1.5 text-muted-foreground text-xs">
					<ShieldCheckIcon aria-hidden className="size-4 text-solarized-green" />
					Wird nicht gespeichert
				</p>
			</div>
		</>
	);
};
