import { NavigationProvider } from "@mdscribe/ui";
import { DesignSystemProvider } from "@repo/design-system/providers";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Link } from "wouter";
import { navigate } from "wouter/use-browser-location";

import { App } from "./app";

import "./styles.css";

// The screens of @mdscribe/ui link through the same router as the pages.
const navigation = { Link, navigate };

// No analytics or widgets: the demo must work without internet.
createRoot(document.querySelector("#root") as HTMLElement).render(
	<StrictMode>
		<DesignSystemProvider attribute="class" defaultTheme="light" enableSystem={false}>
			<NavigationProvider value={navigation}>
				<App />
			</NavigationProvider>
		</DesignSystemProvider>
	</StrictMode>,
);
