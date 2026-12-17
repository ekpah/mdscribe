import { join } from "node:path";

/** Browser state of the seeded account, written by `auth.setup.ts`. */
// oxlint-disable-next-line unicorn/prefer-module -- Playwright loads specs as CommonJS, without import.meta.
export const SIGNED_IN_STATE = join(__dirname, "../../playwright/.auth/user.json");
