import { pluginSettings } from "@mdscribe/core";
import { documentsPlugin } from "@mdscribe/plugin-documents";
import Image from "next/image";

import { serif } from "@/app/_components/serif";
import { getServer } from "@/lib/server";
import { requireUser } from "@/lib/session";
import { isDayShift } from "@/lib/shift";

import { CaseForm } from "./case-form";
import nightPanorama from "./panorama-nacht.webp";
import dayPanorama from "./panorama-tag.webp";

export const dynamic = "force-dynamic";

/** The start page is the current case, below Würzburg by day or by night. */
export default async function StartPage() {
	await requireUser();
	const { config, templates } = await getServer();
	const list = await templates.list();
	return (
		<main className="relative flex-1 overflow-y-auto">
			<Image
				alt=""
				className="absolute inset-x-0 top-0 h-56 w-full object-cover object-[45%_58%] [mask-image:linear-gradient(to_bottom,black_55%,transparent)] md:h-[27rem]"
				priority
				src={isDayShift(new Date()) ? dayPanorama : nightPanorama}
				unoptimized
			/>
			<div className="relative mx-auto max-w-4xl px-4 pt-36 pb-8 md:pt-60">
				<section className="flex flex-col gap-5 rounded-2xl border border-solarized-base1/50 bg-solarized-base3 p-6 shadow-xl md:p-8">
					<h1 className={`${serif.className} text-3xl text-solarized-base03`}>
						Um wen geht es<span className="text-solarized-orange">?</span>
					</h1>
					<CaseForm
						hasTemplates={list.length > 0}
						maxFileMegabytes={pluginSettings(config, documentsPlugin).maxFileMegabytes}
					/>
				</section>
			</div>
		</main>
	);
}
