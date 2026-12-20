"use client";

import { buttonVariants } from "@repo/design-system/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@repo/design-system/components/ui/card";
import { cn } from "@repo/design-system/lib/utils";
import { ArrowRight, Brain, FileText, ShieldCheck, Zap } from "lucide-react";
import type { ReactNode } from "react";

import { LiveTime } from "./live-time";
import { useNavigation } from "./navigation";
import type { TemplateLink } from "./template-breadcrumb";

/**
 * The start page, laid out like MDScribe's dashboard. A self-hosted installation stores
 * only templates, so it shows the template library and the model that drafts.
 */
export const Dashboard = ({
	actions,
	canEdit,
	model,
	name,
	templates,
}: {
	/** More buttons beside "AI Scribe starten", such as the host's user administration. */
	actions?: ReactNode;
	/** Whether the reader maintains the library, which changes the empty-library hint. */
	canEdit: boolean;
	/** The model that drafts, as named in the configuration. */
	model: string;
	/** Who is greeted. */
	name: string;
	templates: TemplateLink[];
}) => {
	const { Link } = useNavigation();
	return (
		<div className="flex-1 overflow-y-auto bg-gradient-to-br from-solarized-base3 via-solarized-base2 to-solarized-base2">
			<div className="container mx-auto max-w-6xl space-y-6 p-4 pb-16 sm:p-6">
				<div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
					<div>
						<h1 className="mb-2 font-bold text-2xl text-solarized-base03 sm:text-3xl">
							Willkommen, {name}!
						</h1>
						<div className="flex flex-col gap-2 text-solarized-base1 text-xs sm:flex-row sm:items-center sm:gap-4 sm:text-sm">
							<LiveTime />
						</div>
					</div>
					<div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
						{actions}
						<Link
							className={cn(
								buttonVariants({ size: "sm" }),
								"bg-solarized-blue text-white hover:bg-solarized-blue/90",
							)}
							href="/aiscribe"
						>
							<Zap className="h-4 w-4" />
							AI Scribe starten
						</Link>
					</div>
				</div>

				<div className="grid grid-cols-1 gap-3 sm:gap-6 md:grid-cols-2">
					<Card className="border-solarized-blue/30 bg-solarized-base3 shadow-lg">
						<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
							<CardTitle className="font-medium text-sm text-solarized-base03">Vorlagen</CardTitle>
							<FileText className="h-5 w-5 text-solarized-blue" />
						</CardHeader>
						<CardContent className="space-y-3">
							<p className="font-bold text-2xl text-solarized-base03">{templates.length}</p>
							<p className="text-solarized-base01 text-xs">
								in der gemeinsamen Bibliothek{canEdit ? ", die Sie pflegen" : ""}
							</p>
							<Link
								className="inline-flex items-center gap-1 text-solarized-blue text-xs hover:text-solarized-blue/80"
								href="/templates"
							>
								Alle Vorlagen anzeigen
								<ArrowRight className="h-3 w-3" />
							</Link>
						</CardContent>
					</Card>
					<Card className="border-solarized-violet/30 bg-solarized-base3 shadow-lg">
						<CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
							<CardTitle className="font-medium text-sm text-solarized-base03">KI</CardTitle>
							<Brain className="h-5 w-5 text-solarized-violet" />
						</CardHeader>
						<CardContent className="space-y-3">
							<p className="font-mono text-solarized-base03 text-sm">{model}</p>
							<p className="flex items-start gap-2 text-solarized-base01 text-xs">
								<ShieldCheck className="h-4 w-4 shrink-0 text-solarized-green" />
								Der Fall, also Brieftext, Hintergrundinformationen und Dateien, geht nur an dieses
								Modell und wird nicht gespeichert.
							</p>
						</CardContent>
					</Card>
				</div>

				<Card className="border-0 bg-solarized-base3/80 shadow-xl">
					<CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
						<div>
							<CardTitle className="flex items-center gap-2 font-bold text-solarized-base03 text-xl">
								<FileText className="h-5 w-5 text-solarized-blue" />
								Vorlagen
							</CardTitle>
							<CardDescription className="text-solarized-base01">
								Im Text ausfüllen oder mit AI Scribe schreiben lassen
							</CardDescription>
						</div>
						<Link className={buttonVariants({ size: "sm", variant: "outline" })} href="/templates">
							Alle anzeigen
						</Link>
					</CardHeader>
					<CardContent>
						{templates.length > 0 ? (
							<ul className="divide-y rounded-md border bg-background">
								{templates.map((template) => (
									<li className="flex items-center gap-3 px-4 py-2.5 text-sm" key={template.id}>
										<Link
											className="min-w-0 flex-1 truncate font-medium hover:text-solarized-blue"
											href={`/templates/${template.id}`}
										>
											{template.title}
										</Link>
										<Link
											className={buttonVariants({ size: "sm", variant: "ghost" })}
											href={`/aiscribe/${template.id}`}
										>
											<Zap className="h-3.5 w-3.5 text-solarized-blue" />
											AI Scribe
										</Link>
									</li>
								))}
							</ul>
						) : (
							<p className="py-6 text-center text-solarized-base01 text-sm">
								Noch keine Vorlagen.{" "}
								{canEdit ? (
									<Link className="text-solarized-blue underline" href="/templates">
										Jetzt anlegen oder importieren
									</Link>
								) : (
									"Ein Admin legt sie an."
								)}
							</p>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
};
