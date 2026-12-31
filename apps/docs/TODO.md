# markdoc-md: open to-dos

The docs on `main` describe what `main` ships. This list tracks the proposals in flight, each with the thread that owns it, and the work needed to ship the site. Agents update it whenever a tag is proposed, changed or merged (see `AGENT.md`, "Proposing or changing a tag"). Remove an item once it is done; do not mark it done.

The full target design is on the branch `docs/markdoc-md-draft`. Its pages for the tags below are the starting point for each proposal's draft.

## Proposals in flight

- [ ] Sources: the editor could show a `?regex=` pattern readable and encode `+`, `&`, `#` and `%` on save.
- [ ] `list` follow-ups, each its own proposal (`list` with `join` ships; thread T-01a24d52-6cc9-746b-86c8-c15f4681335f):
  - A list inside an entry (two levels, fields `outer.inner.field`); today `list-nested`.
  - A last separator for "A, B and C"; today `join` is the same between all entries.
  - Formulas over all entries (count, sum, min, max); today `calc-variable-not-numeric`. `timeline` will read a list through `variable({ type: "list" })`.
  - A collection `source` with entry fields read relative to each item; today a list's `source` is metadata only.
- [ ] `pathway`: built in the app, uncommitted (thread T-01a1d19b-5878-749c-a1bf-d3a95ca4c66c).
- [ ] Field references in limits, such as `lt="[fev1_lln]"`: proposal (thread T-01a24d52-6490-73e4-a335-6c5385d12367).
- [ ] `normbar` and `normtable`: proposal (thread T-01a246af-4e47-765f-8e39-45a5b8561196).
- [ ] `bands` and `band`, and `switchValues`: proposal (thread T-01a246af-5658-7385-b995-275cb22e1395).
- [ ] `chart` and `line`: proposal (thread T-01a246af-6d4c-7512-9d56-8db2357209e5).
- [ ] `plane` and `region`: proposal (thread T-01a246af-759a-7265-94f8-89382fb6ef6d).
- [ ] `timeline`: proposal, depends on `list` (thread T-01a246af-7ed0-757d-8396-344f6bfd38a8).
- [ ] `checklist`, `breakdown`, `textdiff`: proposals (thread T-01a246af-94aa-766d-9f32-be5a61a29711; the live checklist in thread T-01a24334-dd0c-730c-b96b-0135ed3cb45f).
- [ ] `label` on `condition`: `switch`, `info` and `calc` have one; a condition's menu still shows the variable name. Open whether a condition label titles its one field or, for an array primary, the group.
- [ ] Tags as folders follow-ups (thread T-01a2be7a-a6fd-73e2-923f-2d578475a756):
  - Replace `parseMarkdocToInputs` with an object of the values a template needs, which the AI fills (working name `parseMarkdocToValues`); input extraction still names the built-in tags.
  - The app's prompts (`orpc/scribe/context/template/guidance.ts`, `orpc/template-agent/prompt.ts`) and German diagnostics (`lib/user-messages.ts`) still keep their own copies of the texts in the tag definitions' `prompt`, `authoring` and `message`.
  - The tag pages of these docs stay in `src/content/markdoc-md/tags/`, outside the tag folders, because Nimbus reads its content from there.
- [ ] `ai` as an editable text field whose placeholder is the instruction, `info` `options` and `optional`, value origins: designed in the docs draft, not yet owned by a thread.

## MDScribe: open decisions

The pages under `src/content/mdscribe/` mark these as "Proposed".

- [ ] Calling `next` twice should be an error; Core does not check it yet.
- [ ] `start`, `fill`, `source.read`, `model.call`: the fields of `e` and what happens on an error. Each is built with the first plugin that needs it. The fields of `model.call` are designed in thread T-01a2a3a8-87a6-7065-b0e9-796cd95f12cf.
- [ ] A prompt part: finished text or a list of `sources`, which a citation plugin reads after `fill`. It replaces `citable(ctx)`.
- [ ] A prompt part may have `system` without `context`.
- [ ] `mdscribe.for(labels)`.
- [ ] Whether OCR over HTTP and live transcription use `model.call` or a trigger of their own, with pages or seconds instead of tokens.
- [ ] The new prompt with `<brief>` and `<values>` is not tried with a real model, large or small.

Decided, but not built: the four triggers above, `mdscribe.context`, and `schema` for a plugin's tables with `db` in `createMdscribe`.

## Shipping the site

- [ ] Deploy: the landing page and all docs ship together on `mdscribe.de`, the docs under `/docs` (`base` in `astro.config.ts`); the app moves to `app.mdscribe.de`. Set up the host and the move.
- [ ] Until then, `docs.mdscribe.de` (the old Mintlify site) stops updating, and the editor's help link points at `https://mdscribe.de/docs/markdoc-md/tags/`, which only works after the deploy.
- [ ] Build the docs in CI; `astro check` is off because it does not run with TypeScript 7.
