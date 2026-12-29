import { expect, test } from "bun:test";

import { defineTag, markdocMd } from "markdoc-md/config";

import { setupEditor } from "../plugins";

test("refuses a language with a tag the editor cannot show, which saving would delete", () => {
	const stamp = defineTag({ description: "A stamp.", name: "stamp", render: "Stamp" });
	const templateLanguage = markdocMd({ tags: [stamp] });
	expect(() => setupEditor({ templateLanguage })).toThrow("'stamp'");
	expect(() =>
		setupEditor({
			plugins: [{ extensions: [], renderers: {}, tags: ["stamp"] }],
			templateLanguage,
		}),
	).not.toThrow();
});
