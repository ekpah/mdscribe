import type {
	MarkdocContractAttribute,
	VariableType,
} from "./parse/validate-markdoc-tag-contracts";
import type { MarkdocTemplateDiagnostic } from "./parse/validate-markdoc-template";

/**
 * German texts for the diagnostics no tag owns: Markdoc's schema errors, conflicting variables
 * and sources. Loads nothing else, so a page can show them without Markdoc.
 */

const ATTRIBUTE_LABELS: Record<MarkdocContractAttribute, string> = {
	description: "Beschreibung",
	formula: "Formel",
	label: "Kurzname",
	round: "Rundung",
	source: "Quelle",
	unit: "Einheit",
};

const VARIABLE_TYPE_LABELS: Record<VariableType, string> = {
	boolean: "Checkbox",
	date: "Datum",
	enum: "Auswahl",
	list: "Liste",
	number: "Zahl",
	string: "Text",
};

const MARKDOC_TYPE_LABELS: Record<string, string> = {
	Array: "Liste",
	Boolean: "true oder false",
	Number: "Zahl",
	Object: "Objekt",
	String: "Text",
};

/** Markdoc names untagged Markdown structure by node type. */
const MARKDOC_NODE_LABELS: Record<string, string> = {
	heading: "Überschrift",
	inline: "Textzeile",
	item: "Listeneintrag",
	list: "Liste",
	paragraph: "Absatz",
};

const formatAllowedValues = (message: string): string => {
	try {
		const allowed: unknown = JSON.parse(/one of (\[.*?\])/u.exec(message)?.[1] ?? "null");
		return Array.isArray(allowed) ? ` (erlaubt: ${allowed.join(", ")})` : "";
	} catch {
		return "";
	}
};

/** German text per Markdoc schema error; `name` and `other` are the names quoted in Markdoc's message. */
const SCHEMA_MESSAGES: Record<string, (name: string, other: string, message: string) => string> = {
	"attribute-missing-required": (name) => `Pflichtattribut „${name}“ fehlt.`,
	"attribute-type-invalid": (name, other) =>
		`Attribut „${name}“ hat den falschen Typ (erwartet: ${other
			.split(" | ")
			.map((type) => MARKDOC_TYPE_LABELS[type] ?? type)
			.join(" oder ")}).`,
	"attribute-undefined": (name) => `Unbekanntes Attribut „${name}“.`,
	"attribute-value-invalid": (name, _other, message) =>
		`Attribut „${name}“ hat einen ungültigen Wert${formatAllowedValues(message)}.`,
	"child-invalid": (name, other) => `„${name}“ darf nicht in „${other}“ stehen.`,
	"duplicate-attribute": (name) => `Attribut „${name}“ ist mehrfach gesetzt.`,
	"function-undefined": (name) => `Unbekannte Funktion „${name}“.`,
	"missing-closing": (name) => `Tag „${name}“ wird nicht geschlossen.`,
	"missing-opening": (name) =>
		name && name !== "tag"
			? `Zu „${name}“ fehlt der öffnende Tag.`
			: "Ein schließender Tag hat keinen passenden öffnenden Tag.",
	"parse-error": () => "Ein Tag ist nicht korrekt geschrieben ({% … %}).",
	"round-value-invalid": () => "„round“ muss false oder eine ganze Zahl von 0 bis 100 sein.",
	"tag-placement-invalid": (name) =>
		`Tag „${name}“ steht an einer ungültigen Stelle (eigene Zeile oder innerhalb einer Zeile).`,
	"tag-selfclosing-has-children": (name) => `Tag „${name}“ muss selbstschließend sein (mit /%}).`,
	"tag-undefined": (name) => `Unbekannter Tag „${name}“.`,
	"variable-undefined": (name) => `Unbekannte Variable „${name}“.`,
};

/**
 * The German text of a diagnostic no tag owns. Markdoc only provides English messages;
 * unknown errors fall back to them.
 */
export const describeDiagnostic = (diagnostic: MarkdocTemplateDiagnostic): string => {
	switch (diagnostic.code) {
		case "markdoc-schema": {
			const [name = "", other = ""] = [...diagnostic.message.matchAll(/(?:^|\s)'([^']*)'/gu)].map(
				(match) => MARKDOC_NODE_LABELS[match[1] ?? ""] ?? match[1] ?? "",
			);
			return (
				SCHEMA_MESSAGES[diagnostic.id]?.(name, other, diagnostic.message) ?? diagnostic.message
			);
		}
		case "source-invalid": {
			return `Die Quelle „${diagnostic.source}“ ist keine gültige URL. Ein „+“ in der Abfrage bitte als %2B schreiben.`;
		}
		case "variable-type-conflict": {
			return `„${diagnostic.name}“ wird sowohl als ${VARIABLE_TYPE_LABELS[diagnostic.firstType]} als auch als ${VARIABLE_TYPE_LABELS[diagnostic.conflictingType]} verwendet.`;
		}
		case "variable-settings-conflict": {
			const attributes = diagnostic.conflicts
				.map((conflict) => ATTRIBUTE_LABELS[conflict.attribute])
				.join(", ");
			return `„${diagnostic.name}“ verwendet widersprüchliche Einstellungen: ${attributes}.`;
		}
		default: {
			return "message" in diagnostic ? diagnostic.message : diagnostic.code;
		}
	}
};
