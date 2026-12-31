import { Button } from "@repo/design-system/components/ui/button";
import { useSidebar } from "@repo/design-system/components/ui/sidebar";
import { Textarea } from "@repo/design-system/components/ui/textarea";
import { cn } from "@repo/design-system/lib/utils";
import { ArrowLeftIcon, ShieldCheckIcon } from "lucide-react";

import { usePanels, useCase } from "../case";
import nightPanorama from "../images/panorama-nacht.webp";
import dayPanorama from "../images/panorama-tag.webp";
import { useSession } from "../session";
import { isDayShift } from "../shift";

/** What is known about the patient; the template is chosen in the sidebar afterwards. */
const CaseForm = () => {
	const { background, filled, setBackground } = useCase();
	const hasTemplates = useSession().templates.length > 0;
	const { setOpenMobile } = useSidebar();
	const panels = usePanels();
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
				{panels.map((panel) => (
					<div className="flex min-w-0 flex-col gap-1.5" key={panel.id}>
						<span className="font-medium text-sm">{panel.title}</span>
						{panel.panel}
					</div>
				))}
			</div>
			<div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
				{/* On phones the template list is behind the menu, so a button opens it. */}
				{hasTemplates ? (
					<Button
						className="w-full md:hidden"
						onClick={() => setOpenMobile(true)}
						size="lg"
						variant={filled ? "default" : "outline"}
					>
						Vorlage wählen
					</Button>
				) : null}
				<p
					className={cn(
						"flex items-center gap-2",
						hasTemplates && "max-md:hidden",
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

/** The start page is the current case, below Würzburg by day or by night. */
export const StartPage = () => (
	<main className="relative flex-1 overflow-y-auto">
		<img
			alt=""
			className="absolute inset-x-0 top-0 h-56 w-full object-cover object-[45%_58%] [mask-image:linear-gradient(to_bottom,black_55%,transparent)] md:h-[27rem]"
			src={isDayShift(new Date()) ? dayPanorama : nightPanorama}
		/>
		<div className="relative mx-auto max-w-4xl px-4 pt-36 pb-8 md:pt-60">
			<section className="flex flex-col gap-5 rounded-2xl border border-solarized-base1/50 bg-solarized-base3 p-6 shadow-xl md:p-8">
				<h1 className="font-serif text-3xl text-solarized-base03 italic">
					Um wen geht es<span className="text-solarized-orange">?</span>
				</h1>
				<CaseForm />
			</section>
		</div>
	</main>
);
