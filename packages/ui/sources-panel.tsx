"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { FileText, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";

/** A context plugin's tab in the Quellen box, such as the documents plugin's file upload. */
export interface SourcePanel {
	/** What the panel holds, under its title. */
	description: string;
	/** Whether the panel holds anything; its tab then shows a dot. */
	filled: boolean;
	icon: ReactNode;
	id: string;
	/** The tab's label for screen readers and its tooltip. */
	label: string;
	/** The panel itself, such as the plugin's upload list. */
	panel: ReactNode;
	title: string;
}

const BACKGROUND = "background";

const SourceTab = ({
	active,
	filled,
	icon,
	label,
	onClick,
}: {
	active: boolean;
	filled: boolean;
	icon: ReactNode;
	label: string;
	onClick: () => void;
}) => (
	<Button
		aria-label={label}
		aria-pressed={active}
		className="relative shrink-0"
		onClick={onClick}
		size="icon"
		title={label}
		variant={active || filled ? "secondary" : "outline"}
	>
		{icon}
		{filled ? (
			<span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-solarized-green" />
		) : null}
	</Button>
);

/**
 * The Quellen box beside the document, as in MDScribe's AI Scribe: the
 * Hintergrundinformationen, which Core sends as the patient's background, and a tab
 * for each context plugin's panel. ⌘↵ in the background text submits.
 */
export const SourcesPanel = ({
	background,
	notice,
	onBackgroundChange,
	onSubmit,
	panels,
}: {
	background: string;
	/** A line under the title, such as where the case goes. */
	notice: ReactNode;
	onBackgroundChange: (background: string) => void;
	onSubmit: () => void;
	panels: SourcePanel[];
}) => {
	const [active, setActive] = useState(BACKGROUND);
	const panel = panels.find((candidate) => candidate.id === active);

	return (
		<section aria-label="Quellen" className="flex flex-col max-lg:order-first lg:h-full lg:min-h-0">
			<div className="flex min-w-0 items-center gap-2 rounded-t-lg border border-solarized-blue/20 bg-solarized-blue/5 px-3 py-2">
				<span className="mr-auto font-medium text-foreground text-xs">Quellen</span>
				{panels.map((candidate) => (
					<SourceTab
						active={active === candidate.id}
						filled={candidate.filled}
						icon={candidate.icon}
						key={candidate.id}
						label={candidate.label}
						onClick={() => setActive(candidate.id)}
					/>
				))}
				<SourceTab
					active={!panel}
					filled={Boolean(background.trim())}
					icon={<FileText aria-hidden className="size-4" />}
					label="Hintergrundinformationen öffnen"
					onClick={() => setActive(BACKGROUND)}
				/>
			</div>
			<div className="flex items-center gap-1.5 border-x border-b border-solarized-yellow/30 bg-solarized-yellow/10 px-3 py-1.5 text-foreground text-xs">
				<TriangleAlert aria-hidden className="size-3.5 shrink-0 text-solarized-yellow" />
				<p>{notice}</p>
			</div>
			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-b-lg border border-t-0 border-solarized-blue/20 bg-solarized-blue/10 p-4">
				{panel ? (
					<div className="flex flex-col gap-1.5">
						<span className="font-medium text-foreground text-sm">{panel.title}</span>
						<span className="mb-2 text-muted-foreground text-xs">{panel.description}</span>
						{panel.panel}
					</div>
				) : (
					<label className="flex min-h-0 flex-1 flex-col gap-1.5">
						<span className="font-medium text-foreground text-sm">Hintergrundinformationen</span>
						<span className="text-muted-foreground text-xs">
							Alles von vor der aktuellen Vorstellung: Vorbriefe, Vordiagnosen, Vorbefunde,
							Dauermedikation. Die KI nutzt das als Faktenquelle, schreibt es aber nicht ab.
						</span>
						<Textarea
							className="min-h-40 flex-1 resize-y border-dashed bg-background text-xs focus:border-solarized-blue focus:ring-solarized-blue/20"
							onChange={(event) => onBackgroundChange(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
									event.preventDefault();
									onSubmit();
								}
							}}
							placeholder="z. B. Vorbrief, Vordiagnosen oder Vorbefunde einfügen …"
							value={background}
						/>
					</label>
				)}
			</div>
		</section>
	);
};
