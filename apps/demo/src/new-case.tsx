import { Button, buttonVariants } from "@repo/design-system/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { cn } from "@repo/design-system/lib/utils";
import {
	CircleCheckIcon,
	FilePlus2Icon,
	LoaderCircleIcon,
	Trash2Icon,
	TriangleAlertIcon,
} from "lucide-react";
import { Link } from "wouter";

import { usePanels, useCase } from "./case";

/** What the files still need, the most urgent first; nothing once all are read. */
const fileState = (panels: ReturnType<typeof usePanels>) => {
	const entries = panels.flatMap((panel) => panel.entries);
	const waiting = panels.find((panel) => panel.entries.some(({ status }) => status === "waiting"));
	if (entries.some(({ status }) => status === "error")) {
		return { icon: TriangleAlertIcon, label: "Datei nicht gelesen", tone: "text-solarized-red" };
	}
	if (waiting) {
		return {
			icon: TriangleAlertIcon,
			label: waiting.waiting ?? "Datei wartet auf dich",
			tone: "text-solarized-orange",
		};
	}
	if (entries.some(({ status }) => status === "pending")) {
		return {
			icon: LoaderCircleIcon,
			label: "Datei wird gelesen …",
			tone: "animate-spin text-solarized-blue",
		};
	}
	return null;
};

const count = (number: number, one: string, many: string) =>
	number > 0 && `${number} ${number === 1 ? one : many}`;

/**
 * Starts a new case on the start page. While a case holds text, files or a letter, a line under
 * the button says what is in it and leads back to it, and starting anew asks first.
 */
export const NewCase = ({ onNavigate }: { onNavigate: () => void }) => {
	const { background, clear, filled, letters } = useCase();
	const panels = usePanels();
	const label = (
		<>
			<FilePlus2Icon className="size-4" />
			Neuer Fall
		</>
	);
	if (!filled) {
		return (
			<Link
				className={cn(buttonVariants({ variant: "outline" }), "w-full")}
				href="/"
				onClick={onNavigate}
			>
				{label}
			</Link>
		);
	}

	const summary = [
		background.trim() && "Text",
		count(
			panels.reduce((sum, panel) => sum + panel.entries.length, 0),
			"Datei",
			"Dateien",
		),
		count(Object.keys(letters).length, "Brief", "Briefe"),
	]
		.filter(Boolean)
		.join(" · ");
	const state = fileState(panels);
	const Icon = state?.icon ?? CircleCheckIcon;
	return (
		<div className="overflow-hidden rounded-md border border-solarized-blue/40 bg-solarized-blue/5">
			<DropdownMenu>
				<DropdownMenuTrigger
					render={<Button className="w-full rounded-none border-0 border-b" variant="outline" />}
				>
					{label}
				</DropdownMenuTrigger>
				<DropdownMenuContent align="start" className="w-64">
					<p className="px-2 py-1.5 text-muted-foreground text-xs">
						Der aktuelle Fall ({summary}) geht dabei verloren.
					</p>
					<DropdownMenuItem
						className="font-medium text-solarized-red data-highlighted:text-solarized-red"
						onClick={() => {
							clear();
							onNavigate();
						}}
						render={<Link href="/" />}
					>
						<Trash2Icon className="size-4" />
						Leeren und neu beginnen
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<Link
				className="flex items-start gap-2 px-3 py-2 text-xs outline-none hover:bg-solarized-blue/10 focus-visible:bg-solarized-blue/10"
				href="/"
				onClick={onNavigate}
				title="Aktuellen Fall öffnen"
			>
				<Icon
					aria-hidden
					className={`mt-px size-3.5 shrink-0 ${state?.tone ?? "text-solarized-green"}`}
				/>
				<span className="min-w-0">
					<span className="block font-medium">Aktueller Fall</span>
					<span className="block text-muted-foreground">{summary}</span>
					{state ? <span className="block">{state.label}</span> : null}
				</span>
			</Link>
		</div>
	);
};
