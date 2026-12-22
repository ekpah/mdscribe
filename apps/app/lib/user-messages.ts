import type {
	MarkdocContractAttribute,
	MarkdocTemplateDiagnostic,
	VariableType,
} from "markdoc-md/parse";

const MARKDOC_ATTRIBUTE_LABELS: Record<MarkdocContractAttribute, string> = {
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

// Read at render time: a date fixed at module load goes stale on a long-running
// server, and the browser's newer date then breaks hydration.
const formatLandingDate = () =>
	new Intl.DateTimeFormat("de-DE", {
		day: "2-digit",
		month: "2-digit",
		timeZone: "Europe/Berlin",
	}).format(new Date());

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
const MARKDOC_SCHEMA_MESSAGES: Record<
	string,
	(name: string, other: string, message: string) => string
> = {
	"attribute-missing-required": (name) => `Pflichtattribut „${name}“ fehlt.`,
	"attribute-type-invalid": (name, other) =>
		`Attribut „${name}“ hat den falschen Typ (erwartet: ${other
			.split(" | ")
			.map((type) => MARKDOC_TYPE_LABELS[type] ?? type)
			.join(" oder ")}).`,
	"attribute-undefined": (name) => `Unbekanntes Attribut „${name}“.`,
	"attribute-value-invalid": (name, _other, message) =>
		`Attribut „${name}“ hat einen ungültigen Wert${formatAllowedValues(message)}.`,
	"calc-formula-invalid": () =>
		"Die Formel eines Calc-Tags ist ungültig. Prüfen Sie Klammern und Operatoren.",
	"calc-primary-invalid": () => "Ein Calc-Tag braucht einen Namen.",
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
	"section-content-outside": () =>
		"Text außerhalb der Abschnitte wird nie erzeugt. Bitte in einen Abschnitt verschieben.",
	"section-duplicate-id": (name) => `Die Abschnitts-ID „${name}“ ist mehrfach vergeben.`,
	"section-id-invalid": () =>
		"Die ID eines Abschnitts darf nur Buchstaben, Ziffern, Bindestriche und Unterstriche enthalten.",
	"section-nested": () =>
		"Abschnitte stehen auf oberster Ebene, nicht in anderen Tags, Listen oder Abschnitten.",
	"tag-placement-invalid": (name) =>
		`Tag „${name}“ steht an einer ungültigen Stelle (eigene Zeile oder innerhalb einer Zeile).`,
	"tag-selfclosing-has-children": (name) => `Tag „${name}“ muss selbstschließend sein (mit /%}).`,
	"switch-type-legacy": (name) =>
		name === "checkbox"
			? 'Switch-Typ „checkbox“ ist veraltet. Bitte type="boolean" schreiben.'
			: `Switch-Typ „${name}“ ist veraltet. Bitte type weglassen.`,
	"tag-undefined": (name) => `Unbekannter Tag „${name}“.`,
	"variable-undefined": (name) => `Unbekannte Variable „${name}“.`,
};

/**
 * Markdoc only provides English messages; unknown errors fall back to them.
 */
const formatMarkdocSchemaDiagnostic = (id: string, message: string): string => {
	const [name = "", other = ""] = [...message.matchAll(/(?:^|\s)'([^']*)'/gu)].map(
		(match) => MARKDOC_NODE_LABELS[match[1] ?? ""] ?? match[1] ?? "",
	);
	return MARKDOC_SCHEMA_MESSAGES[id]?.(name, other, message) ?? message;
};

export const formatMarkdocTagDiagnostic = (diagnostic: MarkdocTemplateDiagnostic): string => {
	switch (diagnostic.code) {
		case "markdoc-schema": {
			return formatMarkdocSchemaDiagnostic(diagnostic.id, diagnostic.message);
		}
		case "source-invalid": {
			return `Die Quelle „${diagnostic.source}“ ist keine gültige URL. Ein „+“ in der Abfrage bitte als %2B schreiben.`;
		}
		case "citation-source-invalid": {
			return `Die Zitatquelle „${diagnostic.source}“ ist ungültig.`;
		}
		case "citation-malformed": {
			return "Ein Zitat benötigt eine Quelle oder eine Liste von Quellen mit Zitaten.";
		}
		case "citation-quote-too-long": {
			// The limit is part of the message, so this module never loads markdoc-md.
			const limit = /\d+/u.exec(diagnostic.message)?.[0];
			return `Zitate dürfen höchstens ${limit ?? "die erlaubte Anzahl"} Zeichen enthalten.`;
		}
		case "variable-type-conflict": {
			return `„${diagnostic.name}“ wird sowohl als ${VARIABLE_TYPE_LABELS[diagnostic.firstType]} als auch als ${VARIABLE_TYPE_LABELS[diagnostic.conflictingType]} verwendet.`;
		}
		case "variable-settings-conflict": {
			const attributes = diagnostic.conflicts
				.map((conflict) => MARKDOC_ATTRIBUTE_LABELS[conflict.attribute])
				.join(", ");
			return `„${diagnostic.name}“ verwendet widersprüchliche Einstellungen: ${attributes}.`;
		}
		case "case-condition-invalid": {
			const reasons = {
				"array-switch-unsupported": "mehrere Feldnamen; bitte condition statt switch verwenden",
				"comparison-in-switch":
					"numerische Vergleiche; dafür bitte condition statt switch verwenden",
				"condition-case-value":
					"einen Fall mit value; Conditions wählen nur Inhalte aus und vergeben keine Werte",
				"conflicting-operators": "widersprüchliche Bedingungsoperatoren",
				"duplicate-predicate": "eine mehrfach verwendete Fallbedingung",
				"empty-range": "einen leeren Wertebereich",
				"group-source-unsupported":
					"eine Gruppen-Quelle; Quellen müssen einzelnen Feldern zugeordnet werden",
				"invalid-case-value": "ungültige oder nicht passend zugeordnete numerische Fallwerte",
				"invalid-literal": "ungültige Vergleichswerte oder eine falsche Anzahl von Werten",
				"invalid-members": "leere oder doppelte Feldnamen",
				"missing-condition":
					"eine fehlende Bedingung (condition benötigt eq/gt/gte/lt/lte oder default=true)",
				"missing-option": "einen Fall ohne Optionsnamen",
				"number-switch-unsupported": "type=number; bitte condition ohne type verwenden",
				"primary-and-condition": "sowohl einen Options-Namen als auch eine Bedingung",
			} as const;
			return `Tag „${diagnostic.switch}“ enthält ${reasons[diagnostic.reason]}.`;
		}
		case "case-unreachable": {
			return `Tag „${diagnostic.switch}“ enthält nach dem Standardfall einen unerreichbaren Fall.`;
		}
		case "orphan-case": {
			return diagnostic.caseKey
				? `Case „${diagnostic.caseKey}“ steht außerhalb eines Switch- oder Condition-Tags.`
				: "Ein Case steht außerhalb eines Switch- oder Condition-Tags.";
		}
		case "calc-variable-not-numeric": {
			const field = { date: "ein Datumsfeld", list: "eine Liste", string: "ein Textfeld" }[
				diagnostic.type
			];
			return `„${diagnostic.variable}“ wird in der Formel von Calc „${diagnostic.calc}“ verwendet, ist aber ${field} – bitte type="number" ergänzen.`;
		}
		case "calc-case-values-missing": {
			return `Switch „${diagnostic.switch}“ im Calc „${diagnostic.calc}“ benötigt numerische Werte für: ${diagnostic.caseKeys.join(", ")}.`;
		}
		case "calc-cycle": {
			return `Calc „${diagnostic.calc}“ hängt von sich selbst ab.`;
		}
		case "list-nested": {
			return `Liste „${diagnostic.list}“ enthält eine weitere Liste; Listen lassen sich nicht verschachteln.`;
		}
		case "list-field-shadows-variable": {
			return `Feld „${diagnostic.variable}“ in Liste „${diagnostic.list}“ heißt wie ein Feld außerhalb der Liste; bitte umbenennen.`;
		}
		case "case-value-conflict": {
			return `Switch „${diagnostic.switch}“ verwendet für Option „${diagnostic.caseKey}“ widersprüchliche numerische Werte.`;
		}
		default: {
			const exhaustive: never = diagnostic;
			throw new Error(`Unbekannte Markdoc-Diagnose: ${JSON.stringify(exhaustive)}`);
		}
	}
};

/** Single source of truth for all user-facing German messages. */
export const USER_MESSAGES = {
	adminByok: {
		ariaLabel: "BYOK für diese Verbindung erlauben",
		credentialCounts: (stored: number, active: number) => `${stored} hinterlegt, ${active} aktiv`,
		label: "BYOK - Nutzer können eigene API-Schlüssel verwenden",
		toggleError: "BYOK-Einstellung konnte nicht gespeichert werden.",
		toggleSuccess: "BYOK-Einstellung gespeichert",
	},
	adminEmails: {
		broadcastAccepted: "vom SMTP-Relay angenommen",
		broadcastDialogDescription:
			"Sendet den ausgewählten Marketing-Entwurf über den konfigurierten SMTP-Provider an alle verifizierten Nutzerkonten.",
		broadcastFailed: "fehlgeschlagen",
		broadcastPartialTitle: "E-Mail-Broadcast teilweise versendet",
		broadcastSuccessTitle: "E-Mail-Broadcast versendet",
	},
	adminTemplates: {
		allAuthors: "Alle Autoren",
		author: "Autor",
		authors: "Autoren",
		description: "Übersicht aller Vorlagen und Autoren",
		empty: "Keine Vorlagen für die aktuellen Filter gefunden.",
		loadError: "Seite konnte nicht geladen werden",
		loading: "Vorlagenverwaltung wird geladen...",
		of: "von",
		overviewDescription: "Filterbar nach Autor",
		overviewTitle: "Template-Übersicht",
		searchPlaceholder: "Vorlage oder Autor suchen...",
		template: "Vorlage",
		templates: "Vorlagen",
		title: "Vorlagenverwaltung",
		totalTemplates: "Vorlagen gesamt",
		unknown: "Unbekannt",
		updated: "Aktualisiert",
	},
	adminUsers: {
		monthlyAiUsage: "KI-Nutzung",
	},
	aiscribeGenerationSuccess: "Erfolgreich generiert",
	audioNotSupported: "Das ausgewählte Modell unterstützt keine Audio-Eingabe.",
	byok: {
		active: "Aktiv",
		activeDescription:
			"Generierungen über diese Verbindung verwenden deinen eigenen API-Schlüssel und verbrauchen dafür keine MDScribe-Quota. Kosten und Limits des Anbieters gelten weiterhin.",
		apiKeyLabel: "API-Schlüssel",
		apiKeyPlaceholder: "API-Schlüssel eingeben",
		assignedModelsDescription:
			"Wenn dein Schlüssel aktiv ist, wird er für diese vom Administrator festgelegten Modelle verwendet.",
		assignedModelsHeading: "Zugeordnete Modelle",
		cancel: "Abbrechen",
		connectionUnavailable: "Diese Verbindung ist für eigene API-Schlüssel nicht verfügbar.",
		connectionUnavailableStatus: "Nicht mehr freigeschaltet",
		credentialDeleted: "Eigener API-Schlüssel gelöscht",
		credentialDescription:
			"Der Schlüssel wird verschlüsselt gespeichert und niemals wieder angezeigt.",
		credentialDisabled: "Eigener API-Schlüssel deaktiviert",
		credentialEnabled: "Eigener API-Schlüssel aktiviert",
		credentialMissing: "Für diese Verbindung ist kein eigener API-Schlüssel hinterlegt.",
		credentialSaved: "API-Schlüssel geprüft und gespeichert",
		deactivate: "Deaktivieren",
		delete: "Verbindung löschen",
		deleteConfirm: "Löschen bestätigen",
		disabledDescription:
			"Der eigene API-Schlüssel ist gespeichert, wird aber nicht für Anfragen verwendet.",
		displayNameLabel: "Name",
		displayNamePlaceholder: "Bezeichnung der Verbindung",
		emptyDescription:
			"Hinterlege einen eigenen API-Schlüssel für diese vom Administrator konfigurierte Verbindung.",
		enable: "Aktivieren",
		hasApiKey: "API-Schlüssel hinterlegt",
		heading: "KI-Zugang",
		inactive: "Deaktiviert",
		intro:
			"Verwalte eigene API-Schlüssel für die vom Administrator freigeschalteten KI-Verbindungen.",
		keyRejected: "Der API-Schlüssel wurde vom Anbieter abgelehnt. Bitte prüfe den Schlüssel.",
		modelRoles: {
			agent: "Agent",
			audio: "Audio",
			decisions: "Entscheidungen",
			documents: "Dokumente",
			text: "Standardgenerierung",
		},
		noAssignedModels:
			"Der Administrator hat dieser Verbindung aktuell kein verwendetes Modell zugeordnet.",
		noConnections:
			"Der Administrator hat keine Verbindungen für eigene API-Schlüssel freigeschaltet.",
		providerRateLimited:
			"Der Anbieter begrenzt derzeit die Schlüsselprüfung. Bitte versuche es später erneut.",
		providerUnavailable:
			"Der Anbieter konnte den API-Schlüssel nicht prüfen. Bitte versuche es später erneut.",
		rename: "Name speichern",
		renamed: "Name gespeichert",
		replace: "API-Schlüssel ersetzen",
		save: "Verbindung prüfen und speichern",
		unavailableDescription:
			"Der Administrator hat diese Verbindung deaktiviert. Der Schlüssel bleibt gespeichert, wird aber nicht verwendet.",
		unlimited: "Unbegrenzte Generierungen über diese Verbindung",
		usageBadge: "BYOK",
		verified: "API-Schlüssel gespeichert und geprüft",
	},
	checkingTemplateTags: "Tags werden geprüft...",
	dashboard: {
		activity: {
			eventTitles: {
				admin_scribe_playground: "Historische Admin-Generierung",
				ai_input_fill: "Eingaben mit KI ausgefüllt",
				ai_input_fill_inputs: "Eingaben mit KI ausgefüllt",
				ai_pdf_document_enhancement: "PDF-Formular mit KI optimiert",
				ai_pdf_form_parsing: "PDF-Formular analysiert",
				ai_scribe_agent: "Brief-Baukasten mit KI bearbeitet",
				ai_scribe_generation: "KI-Dokumentation generiert",
				ai_scribe_ocr: "Dokument mit OCR verarbeitet",
				ai_scribe_stt: "Audio transkribiert",
			},
			templateUsed: "Textbaustein verwendet",
			unknown: "KI-Funktion verwendet",
		},
	},
	documentEditor: {
		addCheckboxAsOption: "Checkbox als Option hinzufügen",
		aiDefinitionTooLarge: "Das PDF enthält zu viele Formulardaten für eine KI-Optimierung.",
		aiEnhancementFailed: "Eingaben konnten nicht mit KI optimiert werden.",
		aiModelUnavailable: "Kein kompatibles KI-Modell für PDF-Analyse verfügbar.",
		aiProposalInvalid: "Der KI-Vorschlag konnte nicht angewendet werden.",
		cancelAddingCheckbox: "Hinzufügen abbrechen",
		contentTabsLabel: "Dokumentinhalt",
		detachCheckboxOption: "Als einzelne Checkbox abtrennen",
		editDocument: "Dokument bearbeiten",
		forkDocument: "Dokument kopieren und bearbeiten",
		informationDescription:
			"Hinweise und Vorgaben zum Ausfüllen. Sie werden auch beim automatischen Ausfüllen als KI-Anweisungen berücksichtigt.",
		informationEmpty: "Keine Informationen hinterlegt.",
		informationEmptyDescription: "Dieses Dokument kann trotzdem direkt ausgefüllt werden.",
		informationLabel: "Informationen",
		informationPlaceholder: "Beschreiben Sie, wie dieses Dokument ausgefüllt werden soll.",
		pdfTabLabel: "PDF",
		pdfUploadFailed: "PDF konnte nicht verarbeitet werden.",
		pdfUploadSuccess: "Dokument hochgeladen",
		selectCheckboxAsOption: "Als Option hinzufügen",
	},
	filesNotSupported: "Das ausgewählte Modell unterstützt keine Datei-Eingabe.",
	inputInvalid: "Die Eingaben konnten nicht verarbeitet werden. Bitte prüfen Sie Ihre Angaben.",
	invalidTemplateTags: "Der Textbaustein enthält ungültige Tags.",
	landing: {
		features: {
			description:
				"Bewährte Textbausteine geben deiner Dokumentation Struktur und passen sich den Angaben an, die du im Alltag bereits erfasst.",
			eyebrow: "DOKUMENTATION, DIE MITDENKT",
			frame: {
				ai: {
					badge: "KI-strukturiert",
					inputLabel: "Notiz",
					inputText:
						"110/80 96 38,9°C 99%\ndyspnoe, fieber, produktiver husten seit 3 tagen, keine thoraxschmerzen",
					outputLabel: "Dokumentation",
					outputText:
						"Vorstellung bei seit drei Tagen bestehender Dyspnoe, Fieber und produktivem Husten. Thoraxschmerzen werden verneint.",
					templateIntro: `# Anamnese Notaufnahme

(( Formuliere aus den Notizen eine strukturierte Anamnese. ))`,
					templateLabel: "Vorlage",
					templateVitals: `## Vitalparameter bei Aufnahme am {% info "Datum" type="date" /%}
RR {% info "RR" unit="mmHg" renderUnit=true /%}, Puls {% info "Puls" unit="/min" renderUnit=true /%}, Temperatur {% info "Temperatur" unit="°C" renderUnit=true /%}, SpO₂ {% info "SpO2" unit="%" renderUnit=true /%}`,
					title: "Notaufnahme · Anamnese",
					vitals: ["RR 110/80 mmHg", "Puls 96/min", "Temperatur 38,9 °C", "SpO₂ 99 %"],
					vitalsLabel: () => `Vitalparameter bei Aufnahme am ${formatLandingDate()}`,
				},
				document: {
					badge: "PDF live ausgefüllt",
					consentLabel: "Einwilligung dokumentiert",
					diagnosisInitial: "Kardiologische Rehabilitation",
					diagnosisLabel: "Reha-Indikation",
					documentMeta: "Reha-Antrag · Seite 1/4",
					documentTitle: "Antrag auf medizinische Rehabilitation",
					inputLabel: "Dokumentfelder",
					patientInitial: "Anna Becker",
					patientLabel: "Patientin/Patient",
					previewLabel: "PDF-Vorschau",
					signatureLabel: "Digital vorbereitet",
					title: "Rehabilitation · Antrag",
				},
				markdown: {
					badge: "Textbaustein",
					previewLabel: "Fertige Dokumentation",
					source: `# Synkope

## Anamnese
Die notfallmäßige Vorstellung erfolgt bei Synkope am **XX.XX.XXXX**. Die Synkope ereignete sich **XX**. Prodromi: **XX**. Fremdanamnese: **XX**.

## San Francisco Syncope Rule
- **C:** Kardiale Vorerkrankung: XX
- **H:** Hb XX g/dl
- **E:** EKG-Auffälligkeiten: XX
- **S:** RR bei Triage XX/XX mmHg
- **S:** Dyspnoe vor oder nach Synkope: XX`,
					sourceLabel: "Textbaustein",
					title: "Synkope · Anamnese",
				},
				preview: "Live-Vorschau",
				score: {
					badge: "Live berechnet",
					content: `# Diagnosen

- **I48.0 – Paroxysmales Vorhofflimmern**
  - CHA₂DS₂-VASc-Score: {% calc "CHA₂DS₂-VASc-Score" formula="[Herzinsuffizienz] + [Hypertonie] + [Alter] + [Diabetes] + [Schlaganfall] * 2 + [Gefaesserkrankung] + [Geschlecht]" unit="Punkte" renderUnit=true %}{% switch "Alter" %}{% case "< 65" value=0 %}Unter 65 Jahre{% /case %}{% case "65–74" value=1 %}65 bis 74 Jahre{% /case %}{% case "≥ 75" value=2 %}Mindestens 75 Jahre{% /case %}{% /switch %}{% switch "Geschlecht" %}{% case "Männlich" value=0 %}Männlich{% /case %}{% case "Weiblich" value=1 %}Weiblich{% /case %}{% /switch %}{% switch "Herzinsuffizienz" type="boolean" %}{% case "true" %}Ja{% /case %}{% case "false" %}Nein{% /case %}{% /switch %}{% switch "Hypertonie" type="boolean" %}{% case "true" %}Ja{% /case %}{% case "false" %}Nein{% /case %}{% /switch %}{% switch "Diabetes" type="boolean" %}{% case "true" %}Ja{% /case %}{% case "false" %}Nein{% /case %}{% /switch %}{% switch "Schlaganfall" type="boolean" %}{% case "true" %}Ja{% /case %}{% case "false" %}Nein{% /case %}{% /switch %}{% switch "Gefaesserkrankung" type="boolean" %}{% case "true" %}Ja{% /case %}{% case "false" %}Nein{% /case %}{% /switch %}{% /calc %}
  - Orale Antikoagulation mit Apixaban
  - Symptomatisch mit Palpitationen und Belastungsdyspnoe`,
					inputLabel: "Score-Eingabe",
					outputLabel: "Diagnoseblock",
					title: "Vorhofflimmern · Diagnoseblock",
				},
				template: {
					badge: "Dynamische Vorlage",
					content: `# Elektrische Kardioversion

{% switch "Geschlecht" %}{% case "weiblich" %}Die Patientin{% /case %}{% case "männlich" %}Der Patient{% /case %}{% /switch %} {% info "Nachname" /%} wurde zur elektrischen Kardioversion bei symptomatischem Vorhofflimmern aufgenommen.

Nach TEE ohne Nachweis intrakavitärer Thromben erfolgte die synchronisierte elektrische Kardioversion in Kurznarkose.

{% switch "Ergebnis" %}{% case "Sinusrhythmus" %}Erfolgreiche Konversion in den Sinusrhythmus.{% /case %}{% case "Vorhofflimmern" %}Persistierendes Vorhofflimmern nach Kardioversionsversuch.{% /case %}{% /switch %}

Die Patientin oder der Patient war anschließend kardiorespiratorisch stabil; unmittelbare Komplikationen traten nicht auf.`,
					inputLabel: "Kardioversion",
					outputLabel: "Prozedur-Dokumentation",
					title: "Vorhofflimmern · Kardioversion",
				},
			},
			steps: {
				ai: {
					description:
						"Aus knappen Stichpunkten entsteht eine lesbare medizinische Dokumentation. Die Vorlage gibt Struktur und Ton vor.",
					detail: "Notizen hinein. Strukturierte Dokumentation heraus.",
					label: "KI-ASSISTENZ",
					number: "04",
					title: "KI ergänzt den Workflow – nicht die Kontrolle.",
				},
				document: {
					description:
						"MDScribe verbindet strukturierte Eingaben mit den passenden Feldern eines ausfüllbaren PDF-Dokuments und macht das Ausfüllen zum Kinderspiel.",
					detail: "Einmal anlegen und in Zukunft die Formulare ganz einfach ausfüllen.",
					label: "DOKUMENTE",
					number: "05",
					title: "PDF-Formulare ausfüllen, genau so leicht wie alles andere.",
				},
				markdown: {
					description:
						"Starte mit einem bewährten Textbaustein und halte fest, was für den aktuellen Fall wichtig ist.",
					detail: "",
					label: "TEXTBAUSTEINE",
					number: "01",
					title: "Dokumentation beginnt mit passenden Textbausteinen.",
				},
				score: {
					description:
						"Die Angaben aus der Dokumentation fließen direkt in den passenden Score ein.",
					detail: "Werte einmal erfassen, konsistent weiterverwenden.",
					label: "BERECHNUNGEN",
					number: "03",
					title: "Scores werden Teil der Dokumentation.",
				},
				template: {
					description:
						"Mit wenigen Angaben entsteht aus deinem Textbaustein eine vollständige, passende Dokumentation.",
					detail: "",
					label: "PASSEND ERGÄNZEN",
					number: "02",
					title: "Textbausteine passen sich deinen Angaben an.",
				},
			},
			title: "Textbausteine, die im Klinikalltag mitdenken.",
		},
		footer: {
			brand: "MDScribe",
			github: "GitHub",
			legal: "Impressum und Nutzungsbedingungen",
			tagline: "Open-Source-Werkzeuge für bessere medizinische Dokumentation.",
		},
		hero: {
			demo: {
				diagnosis: "Pneumonie, nicht näher bezeichnet",
				diagnosisCode: "J18.9",
				filename: "Notaufnahme · Anamnese",
				output:
					() => `Vorstellung bei seit drei Tagen bestehender Dyspnoe, Fieber und produktivem Husten. Thoraxschmerzen werden verneint.

Vitalparameter bei Aufnahme am ${formatLandingDate()}:
RR 110/80 mmHg, Puls 96/min, Temperatur 38,9 °C, SpO₂ 99 %.`,
				outputLabel: "Dokumentation",
				source: `# Anamnese Notaufnahme

110/80 96 38,9°C 99%

- Dyspnoe seit 3 Tagen
- produktiver Husten
- Fieber 38,9 °C
- keine Thoraxschmerzen`,
				sourceLabel: "Stichpunkte",
			},
			description:
				"MDScribe macht aus Stichpunkten, Diktaten und Textbausteinen eine strukturierte medizinische Dokumentation – damit mehr Zeit für deine Patientinnen und Patienten bleibt.",
			githubCta: "Quellcode ansehen",
			primaryCta: "Kostenlos starten",
			primaryCtaAuthenticated: "Dokumentation starten",
			scrollHint: "Scrollen, um MDScribe kennenzulernen",
			titleAccent: "Mehr Medizin.",
			titleLead: "Weniger tippen.",
			trust: ["Für Praxis und Klinik", "Anpassbar", "Ihre Daten im Blick"],
		},
		metadata: {
			description:
				"MDScribe erleichtert medizinische Dokumentation mit KI, Textbausteinen und anpassbaren Vorlagen.",
			title: "MDScribe – Open Source für medizinische Dokumentation",
		},
		pricing: {
			description:
				"Online starten oder auf der eigenen Infrastruktur betreiben. Der klinische Workflow bleibt derselbe.",
			eyebrow: "PASSEND ZU DEINEM SETUP",
			monthly: "Monatlich",
			perMonth: "/ Monat",
			plans: {
				free: {
					caption: "Für immer kostenlos",
					cta: "Kostenlos starten",
					description: "Zum Ausprobieren und Teilen deiner Vorlagen",
					features: [
						"Monatliches KI-Kontingent",
						"Eigene öffentliche Textbausteine",
						"Vorlagen aus der Community",
					],
					name: "MDScribe Free",
					price: "Kostenlos",
				},
				plus: {
					captionMonthly: "Monatlich kündbar",
					captionYearly: "Jährlich abgerechnet",
					cta: "Upgrade zu Plus",
					description: "Für umfangreichere Organisation deiner KI-Funktionen",
					features: [
						"Alle kostenlosen Funktionen",
						"Alle Textbausteine und AI Vorlagen",
						"Erhöhtes monatliches KI-Kontingent",
						"Private Vorlagen",
						"Zero Data Retention bei unterstützten Modellen",
					],
					name: "MDScribe Plus",
					priceMonthly: "9 €",
					priceYearly: "7,50 €",
				},
				selfHosted: {
					caption: "Apache-2.0 · Open Source",
					cta: "Repository öffnen",
					description: "Für deinen klinischen Alltag und volle Datenkontrolle",
					features: [
						"Open Source unter Apache-2.0",
						"Eigene API-Schlüssel",
						"Lokale KI-Modelle",
						"Community Support",
					],
					name: "Self-Hosting",
					price: "Open Source",
				},
			},
			title: "Starte so, wie du arbeiten möchtest.",
			yearly: "Jährlich",
			yearlyDiscount: "−17 %",
		},
		source: {
			benefits: [
				"Open Source unter Apache-2.0",
				"Erweitere MDScribe wie du willst",
				"Eigene API-Schlüssel und lokale Modelle",
			],
			cta: "MDScribe auf GitHub",
			description:
				"Du kannst den Quelltext checken, MDScribe online nutzen oder ganz einfach in deinem Krankenhaus oder deiner Praxis selbst hosten.",
			eyebrow: "KEINE BLACKBOX",
			terminal: {
				command: "git clone https://github.com/ekpah/mdscribe.git",
				license: "Lizenz: Apache-2.0",
				models: "Modelle: eigene Provider oder lokal",
				status: "Bereit für dein Setup.",
			},
			title: "Open Source bis ins Detail. Unter deiner Kontrolle.",
		},
	},
	lowScribeUsageRemaining:
		"Weniger als 10 % Ihres monatlichen KI-Budgets sind verfügbar. Das Budget wird zum Beginn des nächsten Nutzungszeitraums zurückgesetzt.",
	lowScribeUsageSubscriptionAction: "Abo ansehen",
	missingInput: "Bitte füllen Sie mindestens ein Pflichtfeld aus.",
	modelUnavailable:
		"Kein geeignetes KI-Modell verfügbar. Bitte konfigurieren Sie ein Modell in den Einstellungen.",
	privateDocumentRequiresPlus:
		"Private Dokumente sind für Ihr Konto nicht verfügbar. Speichern Sie das Dokument öffentlich.",
	privateTemplateRequiresPlus:
		"Private Textbausteine sind für Ihr Konto nicht verfügbar. Speichern Sie den Textbaustein öffentlich.",
	providerAuthFailed:
		"Der API-Schlüssel wurde vom Anbieter abgelehnt. Bitte prüfen Sie die Konfiguration.",
	providerUnavailable: "Der KI-Anbieter ist nicht erreichbar. Bitte prüfen Sie die Verbindung.",
	publicDocumentVisibilityWarning:
		"Öffentlich: Alle Nutzer können dieses Dokument sehen, verwenden und kopieren.",
	publicTemplateVisibilityWarning:
		"Öffentlich: Alle Nutzer können diesen Textbaustein sehen, verwenden und kopieren.",
	resolveTemplateTagErrors: "Tag-Konflikte vor dem Speichern beheben",
	searchableSelect: {
		empty: "Keine passenden Optionen gefunden.",
		search: "Auswahl durchsuchen...",
		templateEmpty: "Keine passenden Templates gefunden.",
		templateSearch: "Template suchen...",
		userEmpty: "Keine passenden Nutzer gefunden.",
		userSearch: "Nutzer suchen...",
	},
	signIn: {
		emailNotVerified: "Bitte bestätigen Sie Ihre E-Mail-Adresse.",
		failed: "E-Mail-Adresse, Benutzername oder Passwort ist ungültig.",
	},
	subscriptionRequired: "Diese Funktion ist für Ihr Konto nicht verfügbar.",
	templateInformationDescription:
		"Hinweise und Vorgaben für die KI. Sie werden als Anweisungen in den Vorlagenkontext aufgenommen.",
	templateInformationEmpty: "Keine Informationen hinterlegt.",
	templateInformationEmptyDescription:
		"Für diesen Textbaustein gelten keine zusätzlichen Anweisungen.",
	templateInformationLabel: "Informationen",
	templateInformationPlaceholder:
		"Beschreiben Sie, wie die Vorlage ausgefüllt werden soll, und ergänzen Sie relevante Vorgaben.",
	templateInformationTooLong: "Informationen dürfen höchstens 10.000 Zeichen lang sein.",
	templateSearch: {
		badge: "Vorlagenbibliothek",
		description: "Durchsuchen Sie alle für Sie verfügbaren Textbausteine.",
		emptyDescription: "Probieren Sie einen allgemeineren Begriff oder einen anderen Titel.",
		emptyTitle: "Noch kein passender Textbaustein",
		label: "Textbausteine durchsuchen",
		placeholder: "Zum Beispiel Entlassungsbrief oder Hypertonie",
		quickSearchLabel: "Schnellsuche",
		quickSearches: [
			{ label: "Entlassbrief", query: "Entlassbrief" },
			{ label: "Anamnese", query: "Anamnese" },
			{ label: "Diagnose", query: "Diagnose" },
		],
		results: "Treffer",
		resultsFor: "für",
		searchAction: "Suchen",
		searchScope: "Titel",
		title: "Textbaustein finden",
	},
	unauthorized: "Bitte melden Sie sich an, um diese Funktion zu nutzen.",
	unknownError: "Es ist ein unbekannter Fehler aufgetreten. Bitte versuchen Sie es später erneut.",
	usageLimitReached:
		"Monatliche Nutzungsgrenze erreicht. Warten Sie bis zum nächsten Nutzungszeitraum oder verwenden Sie eigene API-Schlüssel für alle beteiligten KI-Modelle.",
	userNameAlreadyTaken: "Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.",
	userNameFallbackHint:
		"Wenn du keinen Benutzernamen einträgst, verwenden wir den Teil vor dem @ deiner E-Mail-Adresse.",
	userNameMaxLength: "Benutzername darf nicht länger als 30 Zeichen sein.",
	userNameMaxLengthHint: "Maximal 30 Zeichen erlaubt.",
	weeklyUsageProjectionHint:
		"Die gestrichelte Linie zeigt die auf sieben Tage hochgerechnete Nutzung der laufenden Woche.",
	weeklyUsageProjectionLabel: "Prognose KI-Anfragen (Woche)",
};

export const formatGeneratedAiFormActivity = (name: string): string => `${name} generiert`;
