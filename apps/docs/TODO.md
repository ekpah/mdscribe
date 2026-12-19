# markdoc-md: open to-dos

This branch is the full target-design draft (`docs/markdoc-md-draft`); `main` documents only what ships. This list tracks where the docs run ahead of the code, the decisions still open, and the work needed to ship the site. Agents update it whenever a tag is proposed or changed (see `AGENT.md`, "Proposing or changing a tag"). Remove an item once it is done; do not mark it done.

## Decisions

- [ ] **Source schemes.** The docs use `audio://`, `ocr://` and `input://`, each registered by a context plugin. The code accepts only `https:`, `fhir:`, `mdscribe://file` and `mdscribe://input`. Decide, then plan backward compatibility for stored citations. Pages: concepts/sources, concepts/citations, tags/cite.
- [ ] **Field references in limits.** The docs assume a single field name (`lt="[fev1_lln]"`, not a formula) and that an empty limit makes the case not match. Not confirmed. Pages: concepts/tags, tags/case, tags/condition, tags/normbar.
- [ ] **`boundary` on plane.** The docs use per-axis `boundary`; the alternative is "on the boundary" without a new attribute. If adopted, `bands` needs it too. Page: tags/plane.
- [ ] **`label` on switch.** The docs use it (question title, breakdown rows); only `info`/`calc` have it in code. Pages: tags/switch, tags/breakdown, tags/pathway.
- [ ] **checklist "required".** The docs add `optional=true` on `info`; open whether every visible field counts as required otherwise. Pages: tags/checklist, tags/info.
- [ ] **timeline syntax.** The `period`/`event`/`line` tracks are a sketch and depend on list fields. Page: tags/timeline.
- [ ] **bands with many strata.** Seven strata truncate labels to "G1 n…" at normal widths (stress case at `/docs/markdoc-md/review/bands`). Decide whether bands get short labels, a tooltip only, or a stacked layout.
- [ ] **normbar values outside a fixed axis.** Rendered as a clamped tick plus an arrow; confirm this is wanted. Stress case at `/docs/markdoc-md/review/normbar`.

- [ ] **Where `ai` text is stored.** `ai` has no name, so its written text has no variable to live in. Options: key by position, by section id plus index, or an optional name (`{% ai "course_summary" %}`). Pages: tags/ai, concepts/filling.
- [ ] **Very long `ai` text.** The field grows without limit (stress case at `/docs/markdoc-md/review/ai`). Decide whether it caps its height and scrolls, or the instruction can set a length.

- [ ] **"Or" in a condition case.** The GOLD group needs "≥ 2 exacerbations or ≥ 1 hospitalised", which today takes two cases with the same text (tags/condition). Decide whether a case gets an `any` form, or whether repeating the text is fine.

## Language features in the docs but not in code

- [ ] `info` `options` and `optional`.
- [ ] `list` tag: built only in the uncommitted orb of thread T-01a24d52-6cc9-746b-86c8-c15f4681335f; list sources (collection `source`) not built; aggregates (`count`, `sum`, …) planned.
- [ ] `pathway`: built only uncommitted in thread T-01a1d19b-5878-749c-a1bf-d3a95ca4c66c.
- [ ] Display tags `normbar`/`normtable`, `bands`, `chart`/`line`, `plane`/`region`, `timeline`, `checklist`, `breakdown`, `textdiff`: specified, not built.
- [ ] The `display` role in the variable contract, and `bound()` for field references.
- [ ] Moving the core tags (`info`, `switch`, `condition`, `case`, `calc`, `cite`, `details`) to `defineTag`.
- [ ] `ai` tag: not in markdoc-md at all. The docs render it as an editable multiline field whose placeholder is the instruction, with the `((…))` short form.
- [ ] Origins `manual`, `source`, `agent`, `computed` on every filled value, and the open-variables list a filler receives (concepts/filling).
- [ ] Validation codes named in the docs but not emitted yet: `calc-cycle`, `case-unreachable`, `section-nested`, `list-nested`, `source-invalid`.

## Shipping the site

- [ ] Deploy: the landing page and all docs ship together on `mdscribe.de`, markdoc-md under `/docs/markdoc-md` (`base` in `astro.config.ts`); the app moves to `app.mdscribe.de`. Set up the host and the move.
- [ ] Until then, `docs.mdscribe.de` (the old Mintlify site) stops updating, and the editor's help link points at `https://mdscribe.de/docs/markdoc-md/tags/`, which only works after the deploy.
- [ ] Build markdoc-md in CI; `astro check` is off because it does not run with TypeScript 7.
- [ ] Commit `apps/docs` (nothing committed yet).
