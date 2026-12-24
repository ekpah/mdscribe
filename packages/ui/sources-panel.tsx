"use client";

import { Textarea } from "@repo/design-system/components/ui/textarea";
import { cn } from "@repo/design-system/lib/utils";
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
	/** The panel itself, such as the plugin's upload list. */
	panel: ReactNode;
	/** The panel's title, also its tab's label. */
	title: string;
}

const BACKGROUND = "background";

// A labelled tab: an icon alone did not read as a tab, and the open one looked inactive.
const SourceTab = ({
	active,
	filled,
	icon,
	onClick,
	title,
}: {
	active: boolean;
	filled: boolean;
	icon: ReactNode;
	onClick: () => void;
	title: string;
}) => (
	<button
		aria-selected={active}
		className={cn(
			"relative flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 font-medium text-xs transition-colors",
			active
				? "bg-background text-foreground shadow-sm"
				: "text-muted-foreground hover:bg-background/60 hover:text-foreground",
		)}
		onClick={onClick}
		role="tab"
		type="button"
	>
		{icon}
		{title}
		{filled ? (
			<span aria-label="enthält Angaben" className="size-1.5 rounded-full bg-solarized-green" />
		) : null}
	</button>
);

/**
 * The Quellen box beside the letter, as in MDScribe: the Hintergrundinformationen, which
 * Core sends as the patient's background, and a tab for each context plugin's panel.
 */
export const SourcesPanel = ({
	background,
	notice,
	onBackgroundChange,
	panels,
}: {
	background: string;
	/** A line under the title, such as where the case goes. */
	notice: ReactNode;
	onBackgroundChange: (background: string) => void;
	panels: SourcePanel[];
}) => {
	const [active, setActive] = useState(BACKGROUND);
	const panel = panels.find((candidate) => candidate.id === active);

	return (
		<section aria-label="Quellen" className="flex flex-col lg:min-h-0 lg:flex-1">
			<div className="flex min-w-0 items-center gap-2 rounded-t-lg border border-solarized-blue/20 bg-solarized-blue/5 px-3 py-2">
				<span className="mr-auto font-medium text-foreground text-xs">Quellen</span>
				<div className="flex flex-wrap gap-1 rounded-lg bg-solarized-blue/10 p-0.5" role="tablist">
					<SourceTab
						active={!panel}
						filled={Boolean(background.trim())}
						icon={<FileText aria-hidden className="size-3.5" />}
						onClick={() => setActive(BACKGROUND)}
						title="Hintergrund"
					/>
					{panels.map((candidate) => (
						<SourceTab
							active={active === candidate.id}
							filled={candidate.filled}
							icon={candidate.icon}
							key={candidate.id}
							onClick={() => setActive(candidate.id)}
							title={candidate.title}
						/>
					))}
				</div>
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
							placeholder="z. B. Vorbrief, Vordiagnosen oder Vorbefunde einfügen …"
							value={background}
						/>
					</label>
				)}
			</div>
		</section>
	);
};
