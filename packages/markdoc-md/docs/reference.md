# markdoc-md reference

Detailed language and integration reference. Start with the [README tutorial](../README.md)
for a complete medical template built step by step.

## Install

```sh
npm install markdoc-md
```

`@markdoc/markdoc` is installed automatically as a production dependency. The React peer is
optional; install `react` and `react-dom` when using `markdoc-md/react`. The package is ESM-only,
supports Node.js 20 or newer, includes TypeScript declarations and source maps, and does not require
React for parsing, validation, citation resolution, or FHIR source evaluation.

## Public entry points

| Import | Purpose | Runtime |
| --- | --- | --- |
| `markdoc-md` | Headless config, validation, input analysis, source and citation helpers | Node or browser |
| `markdoc-md/config` | Default Markdoc schema and the `defineTag` tag catalog | Node or browser |
| `markdoc-md/parse` | Input analysis, validation, and boolean coercion | Node or browser |
| `markdoc-md/citations` | Source parsing and injectable citation resolvers | Browser-oriented; HTTPS/FHIR work in Node |
| `markdoc-md/sources` | The `Source` contract, `resolveSources` and `parseSourceUrl`; deprecated FHIRPath evaluation | Node or browser |
| `markdoc-md/react` | React renderer, providers, hooks, and default components | React client/SSR |

Only these entry points are public. Imports into package-internal directories are intentionally not
supported. markdoc-md contains no editor code: the conversion between templates and editor HTML
(`htmlToMarkdoc`, `renderTipTapHTML`) lives in the template editor package, `markdoc-md-editor/conversion`.

## Quick start

```ts
import {
  analyzeMarkdocTemplate,
  validateMarkdocTemplate,
} from "markdoc-md";

const template = `{% info "patient_name" /%}`;
const diagnostics = validateMarkdocTemplate(template);
const { inputs } = analyzeMarkdocTemplate(template);
```

```tsx
import { DynamicMarkdocRenderer } from "markdoc-md/react";

export function Preview() {
  return (
    <DynamicMarkdocRenderer
      markdocContent={`Hello {% info "patient_name" /%}`}
      variables={{ patient_name: "Ada" }}
    />
  );
}
```

The default React components emit semantic elements, `data-*` hooks, and utility class names. They
remain functional without a CSS framework. Applications can replace any component or pass a
custom wrapper class through `DynamicMarkdocRenderer`.

## Tables and merged cells

Editor tables save as native Markdoc list tables, not raw HTML or Markdown pipe tables:

```markdoc
{% table %}
* Parameter
* Value
---
* Summary{% colspan=2 %}
{% /table %}
```

Native `colspan` and `rowspan` annotations preserve ordinary merged cells without custom table
schemas or layout metadata. The editor limits cells to one paragraph with inline formatting,
line breaks, and dynamic tags. Merging filled cells joins their contents with line breaks.
It prevents edits that fully cover a following row or merge headers into the body, and does not
offer custom column widths or header columns. Tables without a header start their body with `---`.

`renderTipTapHTML` restores editable HTML tables from this source. The React renderer's
`layout="template"` adds portable borders, padding, and header styling, including in rich-text
copies. Dynamic template tags remain supported inside cells.

## Extending the schema

The package exports a regular Markdoc `Config`. Compose it explicitly when adding schemas, and pass
the same resulting config to validation and rendering so both boundaries agree:

```tsx
import { markdocConfig, validateMarkdocTemplate } from "markdoc-md";
import { renderMarkdocAsReact } from "markdoc-md/react";

const config = {
  ...markdocConfig,
  tags: {
    ...markdocConfig.tags,
    badge: {
      attributes: { tone: { type: String } },
      children: ["text"],
      render: "Badge",
    },
  },
};

const diagnostics = validateMarkdocTemplate(source, config);
const output = renderMarkdocAsReact(source, {
  config,
  components: { Badge },
});
```

`layout="template"` keeps its line breaks with such a config. For the rich editor of `markdoc-md-editor`,
render with `renderTipTapHTML(source, { config })` and write the tag back with a renderer for its element:

```ts
import { htmlToMarkdoc } from "markdoc-md-editor/conversion";

const markdoc = htmlToMarkdoc(html, {
  renderers: { badge: (element, content) => `{% badge %}${content}{% /badge %}` },
});
```

Renderers are keyed by lowercase element name and also apply inside `switch` and `condition` cases.

### Tag definitions and catalogs

Instead of writing a schema, a component name, placement rules, and model guidance separately, a host
can declare each tag once with `defineTag` and collect its tags with `createTagCatalog`. Templates never
bring code: only tags the host registers exist.

```ts
import { createTagCatalog, defineTag, markdocConfig, variable } from "markdoc-md/config";
import { validateMarkdocTemplate } from "markdoc-md/parse";

const gauge = defineTag({
  name: "gauge",
  description: "Shows a measured value against its range.",
  asideOnly: true,
  selfClosing: true,
  attributes: { value: variable({ type: "number" }) },
  render: "Gauge", // the host's component map supplies the component
  prompt: "{% gauge /%}: display only; never output.",
});
const scale = defineTag({ name: "scale", description: "Bands.", children: ["band"], render: "Scale" });
const band = defineTag({ name: "band", description: "One band.", selfClosing: true, render: "Band" });

const catalog = createTagCatalog([gauge, scale, band], {
  // Which container counts as an aside is the host's decision.
  aside: (node) => node.type === "tag" && node.tag === "panel",
});

const config = { ...markdocConfig, tags: { ...markdocConfig.tags, ...catalog.tags } };
const diagnostics = validateMarkdocTemplate(source, config); // includes placement errors
```

`TagDefinition` fields:

| Field | Meaning |
| --- | --- |
| `name` | Markdoc tag name. Names must be unique within a catalog. |
| `description` | One line for docs; becomes the schema's `description`. |
| `asideOnly` | The tag may only stand inside a node the catalog's `aside` option accepts, at any depth. |
| `children` | Tags allowed directly inside this one; unset allows any. Every tag listed in some definition's `children` becomes child-only: it may stand only directly inside a tag that lists it (non-tag nodes such as paragraphs and list items in between do not count). |
| `content` | Markdoc node types allowed as children, Markdoc's schema `children`. |
| `attributes` | Markdoc attribute schemas. `variable({ type })` marks an attribute that names a variable the tag only reads. |
| `selfClosing`, `inline`, `transform`, `validate` | Passed to the Markdoc schema; `validate` holds whole-node rules, e.g. across children. |
| `render` | Component name, resolved through the host's component map. |
| `prompt` | Guidance line for a model that fills a template; tags without one are not described. |
| `authoring` | Guidance for a model that writes templates, e.g. syntax and rules with an example. |
| `variables(node)` | The shared variables a node mentions (name, type, role, identity settings, and for an `enum` its `options`); `buildVariableContracts` builds the contracts from them and merges the options of all mentions. |
| `scope(node)` | The scope a node opens, e.g. a list's name; variables inside become `scope.name`. |
| `check(context)` | Template-wide rules for the tag's nodes with the variable contracts, run by `validateMarkdocTagContracts`; returns the tag's own diagnostics. |
| `message(diagnostic)` | German text for one of the tag's diagnostics or schema errors. |
| `sanitize(content)` | Repairs source before rendering (`sanitizeMarkdocForRendering`). |
| `lineFlow` | A block of the tag reads as one more line of the surrounding paragraphs, like `details`. |
| `layout(tag)` | Rewrites a rendered node for the portable template layout, unless the host supplies the component. |

The built-in tags are written the same way: each has a folder `tags/<name>` in the package with its
definition, components and tests, and the package config is the catalog of those folders
(`builtinTagCatalog`).

Placement is part of Markdoc validation. Each generated schema's `validate` runs the definition's own
`validate` and then checks, from Markdoc's `config.validation.parents`, whether the tag stands in an
aside (`tag-aside-only`) and directly inside one of its parents (`tag-parent-invalid`); a tag with
`children` also checks the nearest tags inside it (`tag-child-invalid`, located at the child), which
catches tags outside the catalog, such as `info`. All three surface through `validateMarkdocTemplate`
with the merged config as `markdoc-schema` errors.

A catalog returns:

- `tags`: the Markdoc `Config["tags"]` entries, with the placement rules above.
- `guidance`: every definition's `prompt`, in catalog order.
- `authoring`: every definition's `authoring`, in catalog order.
- `message(diagnostic)`: the German text a definition gives the diagnostic, if any.
- `variableReferences(content)`: each variable a `variable()` attribute names, with its tag, attribute, and type. These references do not yet take part in `buildVariableContracts` or input extraction; a host that needs them as inputs reads them here.

For `info`, `switch`, and `case`, the first positional string is the `primary` attribute. These two
`info` forms are therefore equivalent:

```markdoc
{% info "patient_name" /%}
{% info primary="patient_name" /%}
```

## Custom tag renderers

Replace how a built-in tag looks without reimplementing what it means. Each tag exposes a headless
hook that applies the package's rules (value resolution, rounding, placeholders, case selection);
the component only decides the markup. `MarkdocComponentMap` types the built-in render names, so a
replacement must accept that tag's props (`InfoProps`, `CalcProps`, `SwitchProps`, …).

| Hook | Returns |
|---|---|
| `useInfoTag(props)` | `name`, raw `value`, formatted `display`, `isPending`, `isComputed`, `contract` |
| `useCalcTag(props)` | the same, plus `formulaLabel` |
| `useBranchTag(props, "switch" \| "condition")` | `name`, `cases` (attributes in source order), `selectedIndex`, `selected` (the matching case's content, nested tags included) |

`DynamicMarkdocRenderer` accepts `onVariableChange(name, value)`, which components read from
`useMarkdocInteraction()`. It is undefined when the caller passes none, so one component set can
fall back to text in read-only documents.

```tsx
import {
  DynamicMarkdocRenderer,
  useBranchTag,
  useInfoTag,
  useMarkdocInteraction,
  type MarkdocComponentMap,
} from "markdoc-md/react";

const inlineInputs: MarkdocComponentMap = {
  Info: (props) => {
    const { name, value, display } = useInfoTag(props);
    const { onVariableChange } = useMarkdocInteraction();
    if (!name || !onVariableChange) return <>{display}</>;
    return <input value={String(value ?? "")} onChange={(e) => onVariableChange(name, e.target.value)} />;
  },
  Switch: (props) => {
    const { name, cases, selectedIndex, selected } = useBranchTag(props, "switch");
    const { onVariableChange } = useMarkdocInteraction();
    if (!name || !onVariableChange) return <>{selected}</>;
    return (
      <select
        value={String(cases[selectedIndex ?? -1]?.primary ?? "")}
        onChange={(e) => onVariableChange(name, e.target.value)}
      >
        {cases.map((c) => <option key={c.index} value={c.primary}>{c.primary}</option>)}
      </select>
    );
  },
};

<DynamicMarkdocRenderer
  components={inlineInputs} // keep the map stable; it is a memo dependency
  markdocContent={template}
  onVariableChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))}
  variables={values}
/>;
```

## `cite`

Marks inline content as a citation. Clicking the rendered mark invokes `onCitationSelect`; the
host application decides how to resolve and display the source. Hovering highlights one citation; holding Command on
macOS or Control on other platforms highlights all citations.

```markdoc
{% cite source="mdscribe://file/FILE_ID" quote="The phrase in the source" %}
  visible cited text
{% /cite %}
```

| Attribute | Required | Meaning |
| --- | --- | --- |
| `source` | Yes | Any absolute URL, at most 8,192 characters, with `+` in the query written as `%2B`. |
| `quote` | No | Phrase to find and highlight in the resolved source. Matching is case-insensitive and whitespace-normalized for MDScribe input and file sources. |

The body is the visible citation mark and may contain text, emphasis, strong text, and inline code.
Links, nested citations, other Markdoc tags, and block content are rejected at validation
boundaries. Tolerant rendering keeps the visible body of malformed stored templates but makes an
invalid citation inert. `quote` lookup is best-effort. If the phrase is not found, the source still
opens without a text highlight or document bounding box.

### Citation source forms

markdoc-md validates a citation source only as a URL and defines no schemes; the host resolves it
through the source or plugin that owns the scheme. The deprecated `resolveCitation` still resolves
the forms below, which MDScribe's hosted app uses; it will move into that app.

| Source | Meaning |
| --- | --- |
| `mdscribe://file/<id>` | A file in the current MDScribe file context. Encode the ID as one URI path segment. |
| `mdscribe://input/<id>` | A text field or immutable text snapshot in the current MDScribe text context. |
| `https://...` | An external page reference for the host to display; a preview should use a sandboxed, no-referrer iframe. |
| `fhir://<FHIRPath>` | A non-empty FHIRPath expression evaluated against the configured FHIR Bundle, or handled by a custom FHIR resolver. |

`source` is an application-resolved URI: its scheme selects a resolver and does not by itself
authorize browser navigation. `resolveCitation` only resolves credential-free HTTPS URLs as
external sources; it reports `http://` URLs and HTTPS URLs containing a username or password as
invalid. Custom schemes are never passed to browser navigation. Bare file IDs and the legacy `file` and `url`
attributes are not supported; use `source` and construct internal references with
`createMdscribeSource`.

Examples:

```markdoc
{% cite source="mdscribe://input/anamnese" quote="Keine bekannten Allergien" %}Allergies{% /cite %}

{% cite source="https://example.org/report#results" %}published report{% /cite %}

{% cite source="fhir://Observation/hb-718" %}latest value{% /cite %}
```

### Citation fragments

Everything before `#` is the source identity. The fragment is a source-specific locator. The
following locator conventions are reserved:

| Fragment | Intended source | Meaning |
| --- | --- | --- |
| `#page=<page>&bbox=<x>,<y>,<width>,<height>` | `mdscribe://file/...` | A rectangular document region. Pages are 1-based; bounding-box values use document/page coordinates. |
| `#char=<start>,<end>` | `mdscribe://input/...` | A half-open character range (`start` inclusive, `end` exclusive) in an immutable text snapshot. |
| `#path=<path>` | `fhir://...` | A structured subpath interpreted by a custom FHIR resolver. |
| Any remote-defined fragment, such as `#results` | `https://...` | Passed through to the external page and interpreted by that page. |

Examples:

```text
mdscribe://file/report-123#page=2&bbox=10,20,300,80
mdscribe://input/anamnese#char=120,182
fhir://Patient.where(id='123')#path=name.family
https://example.org/report#results
```

There is currently no fragment allowlist: parsable URI fragments are retained even when they do
not use one of these conventions. Unknown fragments have no built-in MDScribe behavior; an HTTPS
page or a custom resolver may give them meaning.

Current built-in behavior:

- The parser preserves file and input fragments separately from their IDs.
- The built-in file and input resolvers currently locate `quote` dynamically and do not yet apply
  `page`/`bbox` or `char` fragments.
- The default FHIR resolver evaluates the expression before `#`; a custom FHIR resolver may
  interpret `#path`.
- HTTPS fragments are part of the iframe URL and behave according to the remote page.

Use a `quote` when a citation should locate content with the current built-in resolvers. Use a
fragment when the application has a resolver that understands it, or when storing a stable locator
for future/persisted resolution. Character offsets only remain valid when the referenced input is
immutable or revisioned. Citations that must survive source edits should resolve against an
immutable snapshot, content hash, or revision. The host registry owns source content, labels, MIME
types, revisions, and access policy while the Markdoc citation stays compact.

Citation sources are limited to 8,192 characters and quotes to 4,000 characters. The built-in
input resolver accepts up to 2 MiB of source text. Matching is Unicode-normalized,
case/diacritic-insensitive, whitespace-tolerant, and handles words hyphenated across line breaks.

## `details`

Collapsible section, matching GitHub's collapsed sections. The rendered document uses native
`<details>`/`<summary>` elements, so the section expands without JavaScript and the document DOM
matches GitHub's output.

```markdoc
{% details summary="Laborwerte" open=true %}
**CRP** 12 mg/l

- Leukozyten 9,8/nl
{% /details %}
```

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `summary` | No | — | Section label. Without it the section renders the label `Details`. |
| `open` | No | `false` | Expands the section by default. |

Write the tag in block form, with the opening and closing tags on their own lines. The inline form
(`{% details %}Text{% /details %}`) is reported as `tag-placement-invalid`, because Markdoc would
otherwise nest the section inside a paragraph.

The summary renders with the body font and line height, so it reads like one more line of text.
A section written directly below or above a paragraph or another section, without a blank line
between them, continues those lines without a paragraph gap; a blank line keeps the gap. This lets a
run of lines mix plain lines and expandable ones:

```markdoc
01/24 Erstdiagnose
{% details summary="02/24 Chemotherapie" %}
Zyklus 1–4
{% /details %}
05/24 Gastrektomie
```

`renderTipTapHTML` shows each such blank line as an empty paragraph next to the section, and
`htmlToMarkdoc` turns it back into the blank line, so the layout roundtrips through the editor.

The body accepts rich Markdown, nested `details` sections, and nested template tags. Variables inside
a collapsed section are still discovered as inputs, because input extraction reads the parsed
document rather than the rendered one. Collapsed content is hidden from the rendered layout, so hosts
that derive text from rendered HTML — copy actions and printing — must expand sections first.

## `section`

One titled part of a document, such as the Anamnese of a letter, or with `type="aside"` a working
view beside it that is never part of the text.

```markdoc
{% section id="anamnese" title="Anamnese" %}
Seit drei Tagen zunehmende Dyspnoe.
{% /section %}

{% section id="lufu" type="aside" title="Lungenfunktion" %}
FEV1 {% info "fev1" type="number" unit="l" /%}
{% /section %}
```

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `id` | Yes | — | Stable key: letters, digits, `-` and `_` (`section-id-invalid`); unique in the template. |
| `title` | No | the `id` | Heading shown above the section. |
| `type` | No | `"text"` | `"text"` for a part of the document, `"aside"` for a working view. |

`validateMarkdocTemplate` checks the whole template: sections stand at the top level
(`section-nested`), have unique ids (`section-duplicate-id`), and once a template has one, all
content belongs to a section (`section-content-outside`); empty lines between sections are allowed.
`markdoc-md/parse` reads the structure: `getTemplateSections` returns the text sections in order (none
for fewer than two), `getTemplateAsides` each aside with the text section it sits above,
`removeAsideSections` the template without asides, and `splitSectionOutput` the section texts of a
possibly still streaming text, keyed by id. `isAsideSection(node)` is the `aside` option for a
catalog of `asideOnly` tags.

## `info`

Renders one value from the renderer's `variables` object. The `primary` value is the variable key.
If the key is absent, the tag renders an empty value.

```markdoc
{% info "weight" type="number" description="Current body weight" unit="kg" round=1 renderUnit=true /%}
```

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `primary` | Yes | — | Variable/input key. It may be written as the first positional string. |
| `type` | No | `string` | Input contract: `string`, `number`, or `date`. |
| `label` | No | — | Short shared name, such as `"FEV1"` or `"06/26"`. Input UIs show it as the field title instead of `primary`; display tags label rows, legends, and compared values with it. Independent of `description`. |
| `description` | No | — | Human-readable input guidance/metadata. |
| `unit` | No | — | Unit metadata. |
| `round` | No | — | For numeric inputs, rounds the rendered value to this many decimal places. `false` leaves it unrounded. |
| `renderUnit` | No | `false` | Appends `unit` to the rendered value when true. |
| `source` | No | — | Source metadata, for example a `fhir://...` expression used by an upstream value-population flow. The renderer itself does not fetch it. |

## `switch`, `condition`, and `case`

`switch` selects an immediate categorical `case`. `condition` selects numeric cases. A `case` is
only meaningful inside one of those tags.

```markdoc
{% switch "smoking" type="boolean" %}
  {% case "true" %}Current smoker{% /case %}
  {% case "false" %}Not a current smoker{% /case %}
{% /switch %}
```

### `switch` attributes

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `primary` | Yes | — | Variable/input key. It may be written as the first positional string. |
| `type` | No | – | `boolean` for a yes/no choice; left out, a choice among the cases (`enum`). Older templates' `checkbox` reads as `boolean` and `string` as no type, with the warning `switch-type-legacy`. Numeric and array switches are unsupported. |
| `source` | No | — | Source metadata used by an upstream value-population flow. The renderer itself does not fetch it. |
| `unit` | No | — | Shared variable unit metadata. |
| `description` | No | — | Shared variable guidance/metadata. |

For `boolean`, boolean values, `0`/`1`, and the strings `"false"`/`"true"` or
`"0"`/`"1"` are normalized to the matching case name. Switches without `type` match the case name.
Only immediate `case` children are rendered; unrelated child tags are discarded by the transform.

### `case` attributes

| Attribute | Required | Meaning |
| --- | --- | --- |
| `primary` | For string/boolean cases | The value that must equal the enclosing switch value. It may be written as the first positional string. |
| `value` | No | Finite numeric weight for a categorical option in calculations. Not allowed in conditions or on default cases. |
| `eq` | No | Numeric equality condition inside `condition`. |
| `gt`, `gte` | No | Exclusive or inclusive numeric lower bound inside `condition`. |
| `lt`, `lte` | No | Exclusive or inclusive numeric upper bound inside `condition`. |
| `default` | No | Fallback when no earlier case matched. Put this case last. |

The body may contain inline text and formatting. Categorical cases may have a finite numeric `value`
for calculations. Repeated switch occurrences merge these mappings globally by variable and case key,
but each occurrence renders only its own matching body. Boolean cases default to true → 1 and false → 0
only when no explicit mapping exists.

### Numeric conditions

`condition` accepts a scalar primary or an array of numeric field names; no `type` is needed. Array
members are individual inputs, never a combined input name. Every comparison array has equal length;
finite numbers compare that member and `null` skips it. All active comparisons in one case must
match (AND). Ordered alternative cases provide OR behavior; only the first matching case renders.

```markdoc
{% condition ["ivsd", "lvpwd"] description="Wall measurements" unit="mm" %}
{% case gt=[11,null] %}First measurement exceeds 11.{% /case %}
{% case gt=[null,14] %}Second measurement exceeds 14.{% /case %}
{% case default=true %}Neither condition matched.{% /case %}
{% /condition %}
```

For asymmetric ranges, `gte=[8,7] lte=[11,14]` requires both 8 ≤ ivsd ≤ 11 and
7 ≤ lvpwd ≤ 14. A missing constrained value fails; a skipped missing value has no effect.
Fallback does not establish that measurements are complete or normal. Default must be last and
have no comparisons. Identical sibling predicates, string bounds and all-null cases are errors;
overlapping nonidentical predicates are allowed. Scalar conditions use scalar bounds such as
`gte=18 lt=65`. Conditions never accept case `value`; mappings belong to categorical switches.

Array-condition `description` and `unit` describe that occurrence, not its member field contracts.
Declare member metadata on individual `info` tags. Group `source` is rejected: put a source on
each individual field. Reordering members also reorders every comparison.

## `calc`

Evaluates an `fparser` formula against the renderer's variables and displays the result. Boolean
values and the strings `"true"`/`"false"` become `1`/`0`. Numeric results are rounded to at most two
decimal places by default. Set `round` to another number of decimal places or to `false` to leave the
result unrounded. Named calculations publish a dependency-resolved, rounded result globally, even
when nested in a hidden case. Dependents consume that rounded publication. Formula references need
not be children: an undeclared reference becomes a numeric input. A calculation stays unset until
every input is filled in (an unchecked checkbox counts as `false`), and so do calculations that
depend on it; `calc` and `info` tags then show `CALC_PLACEHOLDER` (`…`, exported from
`markdoc-md/config`), and conditions on it fall back to their default case. Non-finite results such
as a division by zero are unset too. Every `info` a formula uses must have `type="number"`; a text
or date field is reported as `calc-variable-not-numeric`, since its value would otherwise silently
count as 0. A non-empty value for a named calculation overrides its formula and is rounded the same way; an
empty value resumes calculation. Switch variables use globally merged case mappings:

```markdoc
{% calc primary="risk_score" formula="[age] + [age_group] + [smoker]" unit="points" %}
{% /calc %}
{% switch "age_group" %}{% case "under-65" value=0 %}Under 65{% /case %}{% /switch %}
{% switch "age_group" %}{% case "65-plus" value=2 %}65 or older{% /case %}{% /switch %}
{% switch "smoker" type="boolean" %}{% case "true" value=1 %}Yes{% /case %}{% case "false" value=0 %}No{% /case %}{% /switch %}
```

| Attribute | Required | Default | Meaning |
| --- | --- | --- | --- |
| `formula` | Yes | — | Formula evaluated by `fparser`; bracketed names refer to variables. |
| `primary` | Yes | — | Non-empty stable name for the calculated value. Calculations without child declarations are supported. |
| `unit` | No | — | Display unit. |
| `label` | No | — | Short shared name of the result, as on `info`. |
| `round` | No | `2` | Number of decimal places, from `0` to `100`; `false` disables rounding. |
| `renderUnit` | No | `false` | Appends `unit` to the result when true. |

## Shared input contracts

Repeated `info`, `switch`, scalar `condition`, or named `calc` tags with the same `primary` refer to one logical value.
They share a value type (`string`, `enum`, `number`, `boolean`, `date`, or `list`) and must agree on
non-empty identity settings: `unit`, `label` (on `info` and `calc`), `description`, `source`, and `formula`. Repeated enum cases
must also agree on their numeric weights.

Numeric `info`, `condition`, and `calc` mentions can share a primary; a categorical `switch` cannot
share its primary with a numeric variable. Input analysis collapses compatible mentions into one
variable per input list. Info `round` and `renderUnit` are presentation-only and may differ;
named calculations must agree on `formula` and `round` (omitted means 2).

Named calculations are global rather than branch-owned: hiding a branch does not stop its calculation.
A manual or AI value remains an override; resetting it resumes dependency updates. Multiple compatible
calc mentions share one result. `DynamicMarkdocRenderer` resolves dependencies and makes the rounded
result available to compatible tags sharing its name.

## Rendering and validation

Validate templates at editor and mutation boundaries with `validateMarkdocTemplate`. It combines
Markdoc syntax/schema diagnostics, citation-source validation, and the shared input-contract checks
used by `validateMarkdocTagContracts`:

```ts
const diagnostics = validateMarkdocTemplate(template);
const blocksSave = diagnostics.some((item) => item.severity === "error");
```

Rendering intentionally remains tolerant for older stored templates. Invalid citations render as
annotated, non-interactive text instead of throwing or invoking a resolver. Invalid or missing
attributes on `info`, `switch`, `condition`, `case`, and `calc` also render inertly or with the calculation `…`
fallback. Malformed calc formulas are reported as `calc-formula-invalid` schema diagnostics.

`layout="template"` and the editor HTML from `renderTipTapHTML` show paragraphs and `details`
sections as one flow of lines: a line break continues on the next line, and a blank line between
two of them is one empty line. `&nbsp;` paragraphs are explicit extra empty lines; `htmlToMarkdoc`
writes runs of two or more empty lines that way.

`score` remains accepted as a legacy alias for `calc`. Rendering and editor serialization normalize
legacy `{% score %}` tags to canonical `{% calc %}` syntax.
`analyzeMarkdocTemplate` returns the same complete diagnostics alongside discovered inputs.

The package root and `markdoc-md/citations` export `parseCitationSource`, `createMdscribeSource`,
`resolveCitation`, resolver types, limits, and quote-search helpers. `resolveCitation` always
returns a resolution result, normalizes custom-resolver failures, and accepts an optional
`AbortSignal` through its context. Context capabilities are optional: an HTTPS citation can be
resolved with `{}`, while text, file, and FHIR sources only require their corresponding context.

Document quote lookup can use the default HTTP endpoint or a host-provided resolver:

```ts
const result = await resolveCitation(citation, {
  files,
  createFileUrl: (file) => URL.createObjectURL(file),
  documentResolver: async (file, quote, signal) => {
    // Return a validated CitationDocumentLocation or null.
    return locateQuoteInYourDocumentService(file, quote, signal);
  },
});
```

File persistence, authentication, extraction, caching, request limits, and object-URL revocation
remain host-application responsibilities. Hosts should display external HTTPS previews in a sandboxed, no-referrer
iframe; sites that deny embedding through CSP or `X-Frame-Options` may not display in the modal.

Errors have a stable `code` discriminator suitable for localization; the bundled English message
is a safe fallback. Host resolver exceptions are not exposed verbatim.

`DynamicMarkdocRenderer` is exported from `markdoc-md/react` and receives the template and its
current variables:

```tsx
<DynamicMarkdocRenderer
  markdocContent={template}
  variables={{ age: 42, smoker: true }}
  onCitationSelect={(citation) => openCitation(citation)}
  onTagSelect={(primary) => focusInput(primary)}
/>
```

`onCitationSelect` receives `{ source: string, quote?: string }`. Citation source resolution and the
modal are host-application responsibilities; the renderer only emits the selection event. The
library does not bundle a source picker or preview modal. A host can offer inputs for every built-in
source form—file registry entry, text snapshot, HTTPS URL, or FHIRPath—and serialize the selection
with `createMdscribeSource` or the documented URI syntax.

`renderMarkdocAsReact` is the lower-level SSR-safe renderer. It accepts custom `config` and
`components` maps. `renderTipTapHTML` from `markdoc-md-editor/conversion` produces editor HTML without requiring a DOM.
`htmlToMarkdoc` performs the reverse conversion and deliberately throws outside an environment with
`DOMParser`; use `isHtmlToMarkdocSupported()` before offering that editor action.

## Sources

A `source` on `info`, `switch` or a scalar `condition` is a URL that says where the value can be
read. markdoc-md defines no sources: the host registers one per URL scheme and reads every sourced
variable with `resolveSources`.

```ts
import { resolveSources, type Source } from "markdoc-md/sources";

const deviceSource: Source = {
  scheme: "device",
  read: (url) => [{ value: "86", citation: { source: url.href } }],
};
const { values, citations, diagnostics } = await resolveSources(template, {
  sources: [deviceSource],
});
```

A variable gets a value only when its source finds exactly one value that fits the variable's type;
numbers and booleans are converted with the same rules as manual input. Every place it was found is
kept in `citations`. Misses leave the variable out. `multiple-results`, `unsupported-result`,
`read-error`, `unsupported-source`, `invalid-source` and `invalid-template` diagnostics explain the
rest; none of them makes the template invalid. Validation reports a source that is not an absolute
URL, is longer than 8,192 characters or has a raw `+` in its query as `source-invalid`.

`resolveMarkdocSources`, `inspectMarkdocSources` and `evaluateFhirSource` still evaluate the old
`fhir://<FHIRPath>` form and are deprecated; FHIR moves into a source outside this package.
