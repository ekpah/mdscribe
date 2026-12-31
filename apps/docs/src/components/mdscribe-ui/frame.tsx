import "@fontsource-variable/inter";
import "./frame.css";
import { DesignSystemProvider } from "@repo/design-system/providers";
import type { ComponentType } from "react";
import { createRoot } from "react-dom/client";

const examples = import.meta.glob<{ default: ComponentType }>("../../ui-examples/*.tsx");

const root = document.querySelector<HTMLElement>("[data-ui-example]");
const load = examples[`../../ui-examples/${root?.dataset.uiExample}.tsx`];
if (root && load) {
  const { default: Example } = await load();
  createRoot(root).render(
    // Shares the docs' theme switch, which stores "light" or "dark" under this key.
    <DesignSystemProvider storageKey="ui-mode">
      <Example />
    </DesignSystemProvider>,
  );
}
