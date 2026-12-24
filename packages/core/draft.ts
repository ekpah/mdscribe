import { streamText } from "ai";
import type { LanguageModel, LanguageModelUsage } from "ai";

import type { ExchangeTemplate } from "./exchange";
import { templateSections } from "./sections";
import type { TemplateSection } from "./sections";

/**
 * Drafting: a template plus the patient context in, a document out. Core's prompt
 * follows MDScribe's AI Scribe tag for tag: what the user wrote into the document,
 * section by section, is the primary input and the draft, and the background is a
 * fact source that is not copied. Plugins add their part through the hook: `system` follows
 * Core's system prompt, `context` follows the patient context.
 */

/** A plugin's contribution to one draft, such as the text read from an uploaded file. */
export interface PromptPart {
	/** Already rendered by the plugin, such as `<datei_kontext>…</datei_kontext>`. */
	context: string;
	pluginId: string;
	/** How the model should treat this plugin's context. */
	system?: string;
}

/** What one draft knows about the patient. Core never stores it. */
export interface PatientContext {
	/** Hintergrundinformationen from before this presentation, such as earlier letters, diagnoses or lab lists. */
	background?: string;
	/**
	 * What the user wrote into the document, by section id: the primary input. One
	 * entry per `{% section %}` of a letter with several parts; a template without
	 * sections is one text, kept under any id.
	 */
	sections?: Record<string, string>;
}

export interface DraftInput {
	parts?: PromptPart[];
	patient: PatientContext;
	/** Rewrite only this section of a letter; its text is the draft, the others are context. Without it, all sections are written. */
	targetSectionId?: string;
	template: ExchangeTemplate;
	/** Defaults to today in German format. */
	todaysDate?: string;
}

const hasContent = (value: string | undefined): value is string =>
	typeof value === "string" && value.trim().length > 0;

// Asides are working views of AI Scribe, rendered from the inputs; the model never sees them.
const ASIDE_SECTION =
	/\{%\s*section\b[^%]*?\btype=\s*"aside"[^%]*?%\}[\s\S]*?\{%\s*\/section\s*%\}\s*/gu;

const CORE_PROMPT = `<system_role>
Sie sind ein erfahrener Klinikarzt mit ausgeprägter schriftlicher Ausdrucksfähigkeit und fundierter medizinischer Beurteilungskompetenz. Sie erstellen ärztliche Dokumente anhand der Vorlage in <template>.
</system_role>

<grundregeln>
- Inhalte stammen AUSSCHLIESSLICH aus den Eingaben (<dokument> bzw. <entwurf>, <kontext> und den weiteren Quellen, deren Verwendung unten beschrieben ist). Keine Spekulationen, keine erfundenen Fakten und keine Standardannahmen (z. B. „keine Allergien“, Normalwerte, unauffällige Befunde), wenn sie nicht belegt sind.
- Bei unklaren oder widersprüchlichen Angaben die Information weglassen oder die Unsicherheit bzw. die Möglichkeiten ausdrücken.
- Die Vorlage gibt Struktur, Form und Stil vor. Inhalte aus Vorlage und Beispielen NIEMALS übernehmen.
- <anweisungen> der Vorlage sind verbindlich.
- <dokument> bzw. <entwurf> ist die primäre Eingabe: was der Arzt zur aktuellen Vorstellung bereits in die Abschnitte geschrieben hat, als Stichpunkte oder Text. Es ist Entwurf und Faktenquelle des jeweiligen Abschnitts.
- <kontext> enthält Hintergrundinformationen von vor der aktuellen Vorstellung (z. B. Vorbriefe, Vordiagnosen, Vorbefunde, Laborlisten). Es ist Faktenquelle, wird aber nicht abgeschrieben: nur medizinisch Relevantes in eigenen Worten übernehmen; keine Listen normwertiger Laborwerte, keine organisatorischen oder privaten Notizen, keine teaminternen Bemerkungen; im Verlauf verworfene Verdachtsdiagnosen nicht als Diagnose führen.
- Geschlecht und Name des Patienten nur verwenden, wenn sie in den Eingaben belegt sind; sonst neutral formulieren.
- Fachlich korrekte, vollständige Begriffe statt Notiz-Kürzeln, sofern die Vorlage nichts anderes vorgibt.
</grundregeln>

<stil>
- Ärztlich-sachlich, kompakt und ohne Ausschmückungen; natürliches medizinisches Deutsch.
- Konsistente Zeitform, Perspektive und Formulierung innerhalb des Dokuments.
- Medizinische Fachterminologie korrekt; Abkürzungen nur, wenn etabliert.
</stil>`;

// How the template's tags read; prod's catalog, minus the app-only tags Core does not know.
const TAG_RULES = `- {% ai %}...{% /ai %} und ((...)): Anweisung zum Formulieren; befolgen, aber nie selbst ausgeben.
- {% info ... /%}: durch passenden Wert ersetzen; falls unbekannt: [nicht dokumentiert].
- {% switch ... %}{% case ... %}{% /switch %}: nur Text des passenden case ausgeben; passt keine Option, den default-Fall (falls vorhanden); falls unklar: [nicht dokumentiert].
- Bei {% switch ... type="boolean" %} oder type="checkbox": case "true" für wahr, case "false" für falsch verwenden.
- {% condition ... %}{% case ... %}{% /condition %}: Zahlenvergleich (eq =, gt >, gte ≥, lt <, lte ≤); nur den Text des ersten Falls ausgeben, dessen Vergleiche alle zutreffen, sonst den default-Fall. Bei einer Feldliste gilt je Feld ein Wert, null bedeutet beliebig. Fehlen die verglichenen Werte: [nicht dokumentiert].
- {% calc ... /%} oder {% calc ... %}...{% /calc %}: Formel mit belegten Angaben berechnen ([Name] ist der Wert des gleichnamigen Felds, bei einer Auswahl der value= der gewählten Option, Checkbox 1/0) und wie angegeben runden (round, Standard 2 Stellen); enthaltene Tags sind nur Berechnungskomponenten; falls nicht sicher berechenbar: [nicht berechenbar].`;

const PLAIN_PROMPT = `<markdoc_tags>
Markdoc-Tags in der Vorlage sind nur Platzhalterlogik.
- Gib in der finalen Ausgabe niemals Markdoc-Syntax aus (kein {% ... %}).
${TAG_RULES}
</markdoc_tags>

<ausgabe>
Geben Sie ausschließlich den fertigen Text gemäß <template> als Markdown aus – ohne Titel der Vorlage, ohne Vorbemerkungen, Erklärungen, XML-Tags oder Metakommentare.
</ausgabe>`;

// A letter with several parts is answered in the template's own section frames, as in prod.
const SECTION_PROMPT = `<markdoc_tags>
Markdoc-Tags in der Vorlage sind nur Platzhalterlogik.
- Gib in der finalen Ausgabe außer den {% section %}-Rahmen niemals Markdoc-Syntax aus (kein weiteres {% ... %}).
${TAG_RULES}
</markdoc_tags>

<ausgabe>
Die Vorlage besteht aus {% section %}-Abschnitten. Geben Sie jeden verlangten Abschnitt genau einmal in der Reihenfolge der Vorlage aus:
{% section id="…" %}fertiger Text des Abschnitts{% /section %}
Keine Abschnittstitel, keine Vorbemerkungen, kein Text außerhalb der Abschnitte. Abschnitte bauen aufeinander auf; Fakten nicht unnötig zwischen Abschnitten wiederholen.
</ausgabe>`;

const todaysDateDE = (): string =>
	new Date().toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

const renderTemplate = (template: ExchangeTemplate): string => {
	const blocks = [
		`<content>\n${template.content.replaceAll(ASIDE_SECTION, "").trim()}\n</content>`,
		hasContent(template.information)
			? `<anweisungen>\n${template.information.trim()}\n</anweisungen>`
			: "",
		template.examples.some(hasContent)
			? `<examples>\n${template.examples
					.filter(hasContent)
					.map((example) => `<example>\n${example.trim()}\n</example>`)
					.join("\n")}\n</examples>`
			: "",
	].filter(hasContent);
	return `<template titel="${template.title.replaceAll('"', "'")}">\n${blocks.join("\n")}\n</template>`;
};

// The background as MDScribe's AI Scribe renders it.
const renderBackground = (background: string | undefined): string =>
	hasContent(background) ? `<kontext id="background">\n${background.trim()}\n</kontext>` : "";

const renderDocument = (sections: TemplateSection[], values: Record<string, string>): string => {
	const written = sections.filter((section) => hasContent(values[section.id]));
	if (written.length === 0) {
		return "";
	}
	return `<dokument>\n${written
		.map(
			(section) =>
				`{% section id="${section.id}" title="${section.title}" %}\n${values[section.id]?.trim()}\n{% /section %}`,
		)
		.join("\n")}\n</dokument>`;
};

/** One draft's prompt: Core's instructions with plugin parts, then the inputs, in prod's order. */
export const composeDraftPrompt = (input: DraftInput): { instructions: string; prompt: string } => {
	const parts = (input.parts ?? []).filter((part) => hasContent(part.context));
	const sections = templateSections(input.template.content);
	const written = input.patient.sections ?? {};
	const target = sections.find((section) => section.id === input.targetSectionId);
	// A template without sections is one text; rewriting it starts from its current draft.
	const draftText = sections.length === 0 ? (Object.values(written).find(hasContent) ?? "") : "";
	const anyWritten = sections.some((section) => hasContent(written[section.id]));
	const system = [
		`${CORE_PROMPT}\n\n${sections.length > 0 ? SECTION_PROMPT : PLAIN_PROMPT}`,
		...parts.map((part) => part.system),
	].filter(hasContent);
	const user = [
		`Das heutige Datum ist der ${input.todaysDate ?? todaysDateDE()}.`,
		renderTemplate(input.template),
		renderDocument(sections, written),
		target
			? `<aufgabe>Schreiben Sie ausschließlich den Abschnitt „${target.title}“ (id="${target.id}") neu. Sein bisheriger Text in <dokument> ist Entwurf und Faktenquelle; die übrigen Abschnitte sind verbindlicher Kontext.</aufgabe>`
			: "",
		!target && anyWritten
			? "<aufgabe>Schreiben Sie alle Abschnitte. Was in <dokument> in einem Abschnitt steht, ist Entwurf und Faktenquelle dieses Abschnitts.</aufgabe>"
			: "",
		hasContent(draftText)
			? `<entwurf>\n${draftText.trim()}\n</entwurf>\n<aufgabe>Schreiben Sie den Text neu. Der bisherige Text in <entwurf> ist Entwurf und Faktenquelle.</aufgabe>`
			: "",
		renderBackground(input.patient.background),
		...parts.map((part) => part.context.trim()),
	].filter(hasContent);
	return {
		// A plugin's instructions apply only while its context is present.
		instructions: [...new Set(system)].join("\n\n"),
		prompt: user.join("\n\n"),
	};
};

export interface DraftOptions extends DraftInput {
	abortSignal?: AbortSignal;
	model: LanguageModel;
	/** Reports the tokens one draft used; the host decides whether to keep them. */
	onUsage?: (usage: LanguageModelUsage) => void | Promise<void>;
}

/** Streams a draft; read it from `textStream` or return `toTextStreamResponse()`. */
export const draft = ({ abortSignal, model, onUsage, ...input }: DraftOptions) =>
	streamText({
		...composeDraftPrompt(input),
		abortSignal,
		model,
		onFinish: onUsage ? ({ totalUsage }) => onUsage(totalUsage) : undefined,
	});
