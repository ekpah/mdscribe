import { adminClient, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// Same origin as the page, so no base URL is needed in the browser bundle.
export const authClient = createAuthClient({ plugins: [adminClient(), usernameClient()] });
