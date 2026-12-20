"use client";

import type { AnchorHTMLAttributes, ComponentType, ReactNode } from "react";
import { createContext, lazy, Suspense, useContext, useSyncExternalStore } from "react";

/**
 * How the screens link to each other, under `/templates` and `/aiscribe`. Without a
 * provider, links are plain anchors and `navigate` loads the page; a host's router
 * makes them client-side, as `@mdscribe/ui/next` does for Next.js.
 */
export interface Navigation {
	Link: ComponentType<AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }>;
	/** Opens a page from code, such as after a template is saved. */
	navigate: (href: string) => void;
}

const NavigationContext = createContext<Navigation>({
	// oxlint-disable-next-line jsx-a11y/anchor-has-content -- the caller passes the content
	Link: (props) => <a {...props} />,
	navigate: (href) => window.location.assign(href),
});

export const NavigationProvider = ({
	children,
	value,
}: {
	children: ReactNode;
	value: Navigation;
}) => <NavigationContext value={value}>{children}</NavigationContext>;

export const useNavigation = () => useContext(NavigationContext);

// Being in the browser never changes once hydrated, so nothing is subscribed.
// oxlint-disable-next-line no-empty-function
const subscribe = () => () => {};

/**
 * A component loaded only in the browser, such as a TipTap editor, which cannot render
 * on a server. `fallback` shows on the server and while it loads.
 */
export const browserOnly = <Props extends object>(
	load: () => Promise<{ default: ComponentType<Props> }>,
	fallback: ReactNode,
) => {
	const Loaded = lazy(load) as unknown as ComponentType<Props>;
	return function BrowserOnly(props: Props) {
		const inBrowser = useSyncExternalStore(
			subscribe,
			() => true,
			() => false,
		);
		return inBrowser ? (
			<Suspense fallback={fallback}>
				<Loaded {...props} />
			</Suspense>
		) : (
			fallback
		);
	};
};
