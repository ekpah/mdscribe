import { letterPieces } from "@mdscribe/core/case";
import { analyzeMarkdocTemplate, getTemplateSections } from "markdoc-md/parse";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CasePage } from "@/app/_components/input-context/case-context";
import { AiscribeTemplate } from "@/app/aiscribe/_components/aiscribe-template";
import { DoctorsNoteEditor } from "@/app/aiscribe/_components/doctors-note-editor";
import type { DoctorsNotePart } from "@/app/aiscribe/_components/doctors-note-editor";
import { redirectLegacyAiscribePath } from "@/app/aiscribe/_lib/legacy-redirect";
import { templateLanguage } from "@/features/template-tags/config";
import { letterTexts } from "@/features/template-tags/letter";
import { doctorsNoteAgentFlag, unifiedAiscribeFlag } from "@/flags";
import { getQueryClient } from "@/lib/get-query-client";
import { orpc } from "@/lib/orpc";
import { LEGACY_BUILT_IN_TITLES } from "@/orpc/aiscribe-redirects";

const getTemplate = (id: string) =>
	getQueryClient().fetchQuery(orpc.templates.get.queryOptions({ input: { id } }));

/** The letter in reading order: sections, asides and the fixed text between them. */
const toParts = (content: string): DoctorsNotePart[] =>
	letterPieces(content).map((piece) => {
		if (!piece.id) {
			return { kind: "text", markdoc: piece.markdoc };
		}
		return piece.aside
			? { id: piece.id, kind: "aside", label: piece.title, template: piece.content }
			: { id: piece.id, kind: "section" };
	});

/** Whether the fixed text or an aside shows a value; sections are written by the model. */
const showsFields = (parts: DoctorsNotePart[]) =>
	parts.some((part) => {
		const text = part.kind === "text" ? part.markdoc : part.kind === "aside" && part.template;
		return text && analyzeMarkdocTemplate(text, templateLanguage.config).variables.length > 0;
	});

interface AiscribeTemplatePageProps {
	params: Promise<{ id: string }>;
}

export const generateMetadata = async (props: AiscribeTemplatePageProps): Promise<Metadata> => {
	const { id } = await props.params;
	const template = await getTemplate(id);
	return { title: template ? `AI Scribe · ${template.title}` : "AI Scribe" };
};

/**
 * Generates text from a template. A template with several `{% section %}`
 * blocks opens as a letter editor with one field per section and the text around
 * them; any other template opens the single-text AI Scribe page, or behind the
 * admin preview flag the letter editor with the whole template as its one section.
 */
export default async function AiscribeTemplatePage(props: AiscribeTemplatePageProps) {
	const { id } = await props.params;
	if (Object.hasOwn(LEGACY_BUILT_IN_TITLES, id)) {
		return redirectLegacyAiscribePath("builtin", [id]);
	}
	const template = await getTemplate(id);
	if (!template) {
		notFound();
	}

	const isLetter = getTemplateSections(template.content).length > 0;
	if (isLetter || (await unifiedAiscribeFlag())) {
		// The model answers a template without sections unframed; that answer fills this one field.
		const texts = isLetter
			? letterTexts(template.content)
			: [{ id: "text", outside: false, template: template.content, title: template.title }];
		const parts: DoctorsNotePart[] = isLetter
			? toParts(template.content)
			: [{ id: "text", kind: "section" }];
		return (
			<CasePage>
				<DoctorsNoteEditor
					fieldTemplate={
						showsFields(parts)
							? {
									content: template.content,
									examples: template.examples ?? [],
									information: template.information ?? "",
								}
							: undefined
					}
					parts={parts}
					// Each empty field shows its text of the template.
					sections={texts.map((text) => ({
						id: text.id,
						label: text.title,
						placeholder: text.outside
							? "Text eingeben …"
							: `${text.title} eingeben oder diktieren …`,
						template: text.template,
					}))}
					showAgent={await doctorsNoteAgentFlag()}
					templateId={template.id}
					title={template.title}
				/>
			</CasePage>
		);
	}

	return (
		<CasePage>
			<AiscribeTemplate
				config={{
					author: template.author?.name ?? "MDScribe",
					templateId: template.id,
					title: template.title,
				}}
			/>
		</CasePage>
	);
}
