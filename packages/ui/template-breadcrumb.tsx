"use client";

import { Button } from "@repo/design-system/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { Check, ChevronDown } from "lucide-react";

import { useNavigation } from "./navigation";

export interface TemplateLink {
	id: string;
	title: string;
}

/**
 * The library, then a switcher between its templates, as in MDScribe. On AI Scribe
 * pages `base` is `/aiscribe`, so switching stays on AI Scribe.
 */
export const TemplateBreadcrumb = ({
	base,
	current,
	templates,
}: {
	base: "/aiscribe" | "/templates";
	current: TemplateLink;
	templates: TemplateLink[];
}) => {
	const { Link } = useNavigation();
	return (
		<nav aria-label="Brotkrumen" className="flex min-w-0 items-center gap-0.5">
			<Button
				className="shrink-0 text-muted-foreground"
				render={<Link href="/templates" />}
				size="sm"
				variant="ghost"
			>
				Alle Vorlagen
			</Button>
			<span aria-hidden="true" className="text-muted-foreground">
				/
			</span>
			<DropdownMenu>
				<DropdownMenuTrigger
					render={
						<Button
							aria-label="Vorlage wechseln"
							className="min-w-0 shrink justify-start text-left"
							variant="ghost"
						>
							<span className="truncate">{current.title}</span>
							<ChevronDown className="size-4 shrink-0" />
						</Button>
					}
				/>
				<DropdownMenuContent
					align="start"
					className="max-h-[70dvh] w-80 max-w-[90vw] overflow-y-auto"
				>
					{templates.map((template) => (
						<DropdownMenuItem key={template.id} render={<Link href={`${base}/${template.id}`} />}>
							<span className="flex-1 whitespace-normal">{template.title}</span>
							{template.id === current.id ? <Check className="size-4" /> : null}
						</DropdownMenuItem>
					))}
				</DropdownMenuContent>
			</DropdownMenu>
		</nav>
	);
};
