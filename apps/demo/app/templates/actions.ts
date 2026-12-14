"use server";

import { looksLikeExchange, parseExchange } from "@mdscribe/core";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getServer } from "@/lib/server";
import { requireAdmin } from "@/lib/session";

const templateSchema = z.object({
	content: z.string().max(200_000),
	examples: z.array(z.string().max(50_000)).max(20),
	information: z.string().max(50_000),
	title: z.string().trim().min(1, "Die Vorlage braucht einen Titel.").max(200),
});

export type TemplateFormValues = z.input<typeof templateSchema>;

/** Creates a template, or changes it when `id` is set. Returns its id. */
export const saveTemplate = async (id: string | null, values: TemplateFormValues) => {
	await requireAdmin();
	const input = templateSchema.parse(values);
	const { templates } = await getServer();
	const saved = id ? await templates.update(id, input) : await templates.create(input);
	if (!saved) {
		throw new Error("Die Vorlage gibt es nicht mehr.");
	}
	revalidatePath("/templates");
	return saved.id;
};

export const deleteTemplate = async (id: string) => {
	await requireAdmin();
	const { templates } = await getServer();
	await templates.remove(id);
	revalidatePath("/templates");
};

/** Imports a template or collection in the exchange format; collections import their templates. */
export const importTemplates = async (text: string) => {
	await requireAdmin();
	if (!looksLikeExchange(text)) {
		return { imported: 0, problems: ["Der Text ist keine MDScribe-Vorlage oder -Sammlung."] };
	}
	let parsed: ReturnType<typeof parseExchange>;
	try {
		parsed = parseExchange(text);
	} catch (error) {
		return { imported: 0, problems: [(error as Error).message] };
	}
	const { templates } = await getServer();
	const problems = [...parsed.problems];
	let imported = 0;
	for (const entry of parsed.entries) {
		if (entry.ok) {
			await templates.create(entry.template);
			imported += 1;
		} else {
			problems.push(entry.title ? `${entry.title}: ${entry.error}` : entry.error);
		}
	}
	revalidatePath("/templates");
	return { imported, problems };
};
