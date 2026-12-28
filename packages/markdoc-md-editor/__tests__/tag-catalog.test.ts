import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("the tag editor catalog lists exactly the folders in tags/", () => {
	const script = fileURLToPath(new URL("../scripts/generate-tag-editors.mjs", import.meta.url));
	const result = spawnSync(process.execPath, [script, "--check"], { encoding: "utf8" });
	expect(result.stderr).toBe("");
	expect(result.status).toBe(0);
});
