# Changelog

## [Unpublished]

### Added

- `defineTag` gains the fields the built-in tags need: `variables` (the shared variables a node mentions, from which `buildVariableContracts` builds the contracts), `scope` (the scope a node opens, such as a list's name), `check` (template-wide rules with the contracts, e.g. switch cases or formula cycles), `message` (German text for the tag's diagnostics and schema errors), `authoring` (guidance for a model that writes templates), `sanitize` (source repair before rendering), `lineFlow` (a block that continues the surrounding lines, as `details` does) and `layout` (the tag's portable template-layout HTML). A catalog adds `authoring` lines and `message(diagnostic)`. `builtinTagCatalog` is the catalog of the built-in tags, `immediateChildTags` and `roundAttribute` are exported from `markdoc-md/config`, and `DiagnosticOf` gives a definition's diagnostic type.
- `switch` accepts `label`, the short name `info` and `calc` already have; before, it was `attribute-undefined`. It joins the variable contract (mentions must agree, otherwise `variable-settings-conflict`), and the switch's extracted input, its `VariableContract` and `SwitchProps` carry it. `htmlToMarkdoc` and the rich editor keep it.
- `info` and `calc` accept `label`, a short name such as `"FEV1"` or `"06/26"`. It is part of the variable contract like `unit` and `description`: all mentions of a variable must agree, a conflict reports `variable-settings-conflict`, and every extracted input and `VariableContract` of the variable carries it. Input UIs show it as the field title instead of `primary`; display tags label rows, legends, and compared values with it. `description` stays the separate, longer guidance. `htmlToMarkdoc` and the rich editor keep it.
- `defineTag` and `createTagCatalog` (from `markdoc-md` and `markdoc-md/config`) declare a host tag once: name, description, `asideOnly`, allowed child tags (`children`), attribute schemas, whole-node rules, render name, and model guidance line. A catalog yields the Markdoc `tags` entries, the guidance lines, and the variables named by read-only `variable({ domain })` attributes. Placement is enforced by the generated schemas' `validate` functions, so `validateMarkdocTemplate` with the merged config reports `tag-aside-only`, `tag-parent-invalid` (a tag listed in another's `children` stands elsewhere) and `tag-child-invalid` like any schema error. Which container counts as an aside is passed by the host as the catalog's `aside` option. The built-in tags are unchanged.
- `{% list "name" %}…{% /list %}` holds a list variable: its content repeats once per entry, written as lines, a bulleted list or running text; `join` is written between entries, not after the last. Inside it every tag except `section` reads and writes that entry's fields by their own names; template variables stay readable. The list's contract has the new domain `list`, and its entry fields' contracts are named `list.field`. A list inside a list (`list-nested`) and an entry field named like a template variable (`list-field-shadows-variable`) are errors. `parseMarkdocToInputs` returns a list as one `ListInputTagType` whose children are the inputs of one entry, `useListTag` and `ListProps` (from `markdoc-md/react`) give custom components the entries, a setter and one rendering per entry, and `onVariableChange` takes a whole list (`ListValue`). A list inside a sentence renders with `inline`, so components can frame it differently. The rich editor shows a list as an inline chip whose entry format opens below it, keeps a one-line list in its sentence and round-trips both forms.
- `htmlToMarkdoc(html, { renderers })` writes the elements of tags a host adds to the config, keyed by lowercase element name, also inside `switch` and `condition` cases. `HtmlToMarkdocRenderer` is exported from `markdoc-md/editor`.
- Headless tag hooks `useInfoTag`, `useCalcTag`, and `useBranchTag` (from `markdoc-md/react`) expose each built-in tag's resolved value, display formatting, and case selection, so custom components can change only the markup. The default components use the same hooks. A custom `Switch` or `Condition` renders its selected case, including nested tags, through `selected`.
- `DynamicMarkdocRenderer` accepts `onVariableChange(name, value)`, available to tag components via `useMarkdocInteraction()`, so custom components such as inline inputs can edit variables.
- `cite` accepts `citations=[{source: "…", quote: "…"}, …]`, a list of excerpts that support the same marked text. The old `source`/`quote` pair stays readable as a single citation. `onCitationSelect` now receives the list. A malformed list, or one mixed with `source`/`quote`, renders the mark inert and reports the new `citation-malformed` diagnostic. The rich editor round-trips the list unchanged. `readCiteCitations` and `serializeCiteCitations` are exported from `markdoc-md/citations`.
- Tag prop types (`InfoProps`, `CalcProps`, `SwitchProps`, `CaseProps`, `CiteProps`, `DetailsProps`) are exported from `markdoc-md/react`.

### Changed

- Update FHIRPath to 6.0.0 without changing the public template or variable contracts. `fhir://` source expressions follow its stricter rules: arithmetic, `sum()` and `avg()` no longer convert strings to numbers, `iif()` on several items and `round()` with a negative precision are errors, and error messages no longer include values.
- `getFormulaVariables`, `evaluateFormula`, `resolveCalculatedValues` and `calculateCalcValue` reuse one parsed fparser formula per formula string, kept in a module-level cache of up to 10,000 formulas, instead of parsing it up to four times per call. Recalculating 300 chained calculations takes about 6 ms instead of 33 ms in Node 24. Results, thrown errors for malformed formulas and the returned variable arrays (still fresh copies) are unchanged.
- **Breaking:** the `markdoc-md/editor` entry is removed, because the package no longer contains editor code. `htmlToMarkdoc`, `isHtmlToMarkdocSupported`, `renderTipTapHTML` and `HtmlToMarkdocRenderer` moved to `markdoc-md-editor/conversion`; `sanitizeMarkdocForRendering` stays in `markdoc-md`, and `showLineGapsAsEmptyLines(tree, config)`, which the editor HTML needs, is exported from `markdoc-md/config`.
- Every built-in tag lives in its own folder under `tags/`, with its definition (`tag.ts`: schema, variables, checks, guidance, messages), its React components (`react.tsx`) and its tests; `switch`, `condition` and `case` share the folder `tags/branching`, and `calc` holds its alias `score`. `scripts/generate-tags.mjs` (run by `build`, or `bun run generate`) writes the catalogs `tags/catalog.ts` and `tags/catalog-react.ts` from the folders, so adding or deleting a folder adds or removes the tag; a test fails while they are stale. The variable contracts and template validation no longer name any tag: `buildVariableContracts(ast, config?)` and `validateMarkdocTagContracts(content, config?)` read the tags' `variables`, `scope` and `check` from the config, and `sanitizeMarkdocForRendering(content, config?)` runs each tag's `sanitize`. Rendering, input extraction, contracts and diagnostics of 332 templates from the seed, the docs and the tests stay identical. `validateMarkdocTagContracts` now also reports the `cite` diagnostics, which only `validateMarkdocTemplate` reported before. `MarkdocTagDiagnostic` is the union of `VariableContractDiagnostic` and the built-in tags' diagnostics; `CaseConditionIssue`, `deriveSwitchDomain` and `DEFAULT_DETAILS_SUMMARY` come from the tag folders through the same entry points as before, and `markdoc-md/react` also exports each tag's components.
- Update Markdoc to 0.7.0 without changing the public template or variable contracts. markdoc-md does not override the built-in `fence` or `code` render values that Markdoc 0.6 changed.
- Update Markdoc to 0.5.14 without changing the public template or variable contracts.
- The `typecheck` script uses `bun check`, which reports the same errors as `tsc` in a fraction of the time.
- Update Markdoc to 0.5.13 without changing the public template or variable contracts.
- Update Markdoc to 0.5.11 and FHIRPath to 5.2.3 without changing the public template or variable contracts.
- `MarkdocComponentMap` types the built-in render names, so a replacement `Info`, `Switch`, `Calc`, … must accept that tag's props. Custom render names still accept any component.
- Remove unused internal calculation-prop exports and the duplicate Score component export. The default component map still renders legacy `score` tags through Calc; public package entrypoints remain unchanged.
- **Breaking:** the template layout and editor HTML follow Markdown's paragraph semantics. A single line break continues the paragraph on the next line, and a blank line between two paragraphs or `details` sections shows as one empty line, in both `renderTipTapHTML` and `layout="template"` (previously, only `&nbsp;` lines and blank lines beside a section did). `htmlToMarkdoc` writes adjacent editor lines as one paragraph with hard breaks, one empty line as a paragraph break, and longer or boundary runs of empty lines as `&nbsp;` paragraphs. Content stored for the previous layout, where each paragraph rendered as one line, now shows an empty line between those paragraphs.

### Fixed

- A schema made by `defineTag` keeps its definition when the config comes from another copy of the package, such as the published build next to the sources. The template layout and line flow of `details` were lost in that case.
- `htmlToMarkdoc` keeps nested lists and multi-paragraph list items inside their item: continuation lines are indented to the marker instead of starting a new top-level list.
- `renderMarkdocAsReact` with a custom `config` and `layout="template"` keeps soft breaks as line breaks, like the package config.
- Input extraction drops a branch-guarded `info` when the same input list already has an unguarded input of that variable, so fields mentioned inside `condition` cases are no longer listed repeatedly.

## [0.2.0] - 2026-10-18

### Fixed

- Editor serialization no longer inserts a blank line before a directly adjacent `details` tag.

### Added

- `serializeMarkdocTable` (exported from `markdoc-md/parse`) serializes rows of cells with colspan/rowspan into built-in Markdoc list tables; `htmlToMarkdoc` and OCR prompt formatting share it.
- Editor HTML tables serialize to built-in Markdoc list tables with colspan/rowspan annotations, inline formatting, and line breaks, without custom table schemas or layout metadata. Template rendering and rich-text copying include portable table styling.
- React renderers support an opt-in `layout="template"` that preserves soft breaks, explicit empty lines, and Details-adjacent gaps as real HTML structure, with portable compact typography for rich-text copying. Standard Markdown rendering remains unchanged.
- `details` tags render GitHub-style collapsible sections with an optional `summary` and an `open` default, using native `<details>`/`<summary>` elements. The summary keeps the body font and line height, and the body follows with normal line spacing. A section written directly next to a paragraph or another section (no blank line) continues those lines without a paragraph gap; a blank line keeps the gap, and `renderTipTapHTML`/`htmlToMarkdoc` roundtrip it as an empty editor paragraph. Sections accept rich Markdown, nested tags, and nested sections; inputs inside a collapsed section are still discovered, and editor HTML roundtrips through `{% details %}` blocks.
- `condition` tags select numeric content: a scalar primary with scalar comparisons, or an array primary with positional comparisons where `null` skips a member. Comparisons within a case are ANDed and the first matching case renders. Members become individual number inputs. Evaluation is shared through `parseConditionCase`, `selectConditionCase`, `matchesCaseCondition`, and `toNumericValue`.
- `renameFormulaVariable` renames a variable in a formula, bracketed or bare, adding brackets when the new name needs them.
- `resolveCalculatedValues` and `calculateCalcValue` resolve named calculations globally in dependency order, including hidden ones, applying merged categorical case mappings. `DynamicMarkdocRenderer` publishes these results to all tags.
- Extracted inputs carry occurrence-local branch `visibility`; `isBranchVisible` and `selectedSwitchCases` evaluate it without merging selections of repeated tags.
- `calc` and numeric `info` tags support a `round` presentation attribute for configurable decimal places or unrounded output.
- Calculated `calc` tags can contain number, option, and checkbox inputs, including numeric case values for formulas.
- Unified variable-contract registry (`buildVariableContracts`, `VariableContract`, `VariableDomain`): every named `info`, `switch`, and `calc` mention contributes to one contract per variable with a value domain, agreeing identity settings, and roles. `analyzeMarkdocTemplate` now also returns `variables`.
- Numeric `info`, `condition`, and `calc` mentions share one variable contract. A formula reference to a declared switch reuses that switch as a calc component.
- `switch` tags accept optional `unit` and `description` attributes.

### Changed

- Update Markdoc to 0.5.10 and FHIRPath to 5.2.1, with React 19.3 and refreshed development types. Explicitly type the custom-schema integration fixture for Markdoc's stricter schema declarations.
- `switch` is categorical only. `type="number"`, array primaries, and comparison cases are rejected (`number-switch-unsupported`, `array-switch-unsupported`, `comparison-in-switch`); repeated options merge globally, conflicting numeric values fail validation, and defaults cannot carry values. Boolean cases count as 1/0 unless mapped individually. Removed the number-switch helpers `toCaseCondition`, `hasCaseCondition`, `resolveMatchedCaseIndex`, and `serializeCaseCondition`.
- `useResolvedVariable` no longer evaluates a variable's contract formula; `DynamicMarkdocRenderer` publishes every named calculation instead, and only a tag carrying its own `formula` (calc) evaluates it.
- Formula constants such as `PI` and `E` are not reported as variables by `getFormulaVariables`, so they never become inputs.
- Named calculations round their result, including explicit overrides, before dependents use it; repeated named calcs must agree on `round` as well as `formula`.
- `calc` requires a non-empty `primary`.
- Calculations stay unset until all formula inputs are filled in (checkboxes always count as filled) and when the result is not finite, instead of treating missing values as 0. `resolveCalculatedValues` leaves such calculations and their dependents `undefined`, `calculateCalcValue` returns `number | undefined`, and `evaluateFormula` returns `undefined` for empty inputs. `calc` and `info` tags show the new `CALC_PLACEHOLDER` (`…`) meanwhile.
- New diagnostics: `calc-variable-not-numeric` for text or date fields used in a formula, `calc-cycle` for named calcs that depend on themselves, and the `case-condition-invalid` reasons `missing-option` for switch cases without a key and `condition-case-value` for condition cases with a `value`; `requires-number-switch` is now `comparison-in-switch`. Keyless switch cases never match. `toNumericSwitchValue` is now `toNumericValue`, which formulas also use.
- Reworked the README around a step-by-step atrial fibrillation template with inputs, checkbox choices, a full CHA₂DS₂-VA calculation, citations, and a developer quick start; moved the detailed reference into packaged documentation.
- Renamed `score` to `calc` as the canonical tag while preserving `score` as a backward-compatible alias.
- Replaced the `tag-kind-conflict` and `tag-settings-conflict` diagnostics with `variable-domain-conflict` and `variable-settings-conflict`; added `case-condition-invalid`, `case-unreachable`, and `orphan-case`. `MarkdocContractAttribute` no longer includes `type` (type disagreements surface as domain conflicts).
- Formula references no longer need child declarations: undeclared references become number inputs, and `calc-components-missing` was removed.
- Build and type-check against TypeScript 7.0.2 (workspace catalog unified on a single TypeScript version).

### Fixed

- A nested mention of a variable no longer suppresses its independent input: input deduplication is per list, and nested inputs keep their branch visibility.
- Editor HTML and Markdoc roundtrips of nested switches and conditions preserve rich case content and comparisons, including inside calc components and tables inside condition cases.
- Info values keep their background across wrapped lines.
- Editor HTML JSON-encodes case values and comparisons and non-string switch/condition primaries, and `htmlToMarkdoc` keeps invalid boolean literals, so invalid stored literals stay invalid after an editor roundtrip.
- Untyped switches with "true"/"false" cases select and map boolean values.
- `round` rounds decimal halves such as `1.005` up instead of down from floating-point error.
- Cases accept rich Markdown and nested template tags without spurious child-schema warnings.
- Editor HTML roundtrips preserve soft and hard line breaks, consecutive and boundary breaks, and empty paragraphs using durable Markdown padding instead of discarded whitespace.
- `calc` and legacy `score` tags accept and preserve their shared `description` and `source` attributes in editor HTML roundtrips.
- Repeated input contracts and calculated-tag components are validated consistently without duplicating independent inputs.
- Boolean switches now resolve an undefined variable to the `false` case.
- Build script: the public-types check now runs through a dedicated `__tests__/tsconfig.json` (`tsc -p`) instead of passing files on the `tsc` command line, which TypeScript 7 rejects with TS5112 when a `tsconfig.json` is present.
