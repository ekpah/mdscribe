// Compile-only fixture for the published entry points.
import type { Config } from "@markdoc/markdoc";
import { markdocConfig, type MarkdocTemplateDiagnostic, validateMarkdocTemplate } from "markdoc-md";
import type { CitationRequest } from "markdoc-md/citations";
import parseMarkdocToInputs, { getFormulaVariables } from "markdoc-md/parse";
import type { RenderMarkdocReactOptions } from "markdoc-md/react";
import type { Source } from "markdoc-md/sources";
import type { ReactElement } from "react";

const config: Config = { ...markdocConfig, variables: { locale: "en" } };
const diagnostics: MarkdocTemplateDiagnostic[] = validateMarkdocTemplate("hello", config);
const citation: CitationRequest = { source: "audio://rec-1" };
const source: Source = { scheme: "audio", read: () => [{ citation, value: "42" }] };
const rendererOptions: RenderMarkdocReactOptions = { config };

void markdocConfig;
void getFormulaVariables;
void parseMarkdocToInputs;

export const fixture: ReactElement = <span>{diagnostics.length}</span>;
export const typedIntegration = { rendererOptions, source };
