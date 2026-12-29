import { DesignSystemProvider } from "@repo/design-system/providers";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app";

import "./styles.css";

// No analytics or widgets: the demo must work without internet.
createRoot(document.querySelector("#root") as HTMLElement).render(
	<StrictMode>
		<DesignSystemProvider attribute="class" defaultTheme="light" enableSystem={false}>
			<App />
		</DesignSystemProvider>
	</StrictMode>,
);
