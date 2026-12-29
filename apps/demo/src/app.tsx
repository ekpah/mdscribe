import { SidebarProvider } from "@repo/design-system/components/ui/sidebar";
import type { ComponentType, CSSProperties } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";

import { CaseProvider } from "./case";
import { EditPage } from "./pages/edit";
import { SignInPage } from "./pages/sign-in";
import { StartPage } from "./pages/start";
import { TemplatePage } from "./pages/template";
import { TemplatesPage } from "./pages/templates";
import { UsersPage } from "./pages/users";
import { loadSession, SessionContext, useSession } from "./session";
import type { SessionData, Template } from "./session";
import { AppSidebar, MobileBar } from "./sidebar";

const NotFound = () => (
	<main className="m-auto flex flex-col items-center gap-2 p-6 text-sm">
		<p>Diese Seite gibt es nicht.</p>
		<Link className="text-solarized-blue underline" href="/">
			Zum aktuellen Fall
		</Link>
	</main>
);

const TemplateRoute = ({
	id,
	page: Page,
}: {
	id: string;
	page: ComponentType<{ template: Template }>;
}) => {
	const template = useSession().templates.find((item) => item.id === id);
	return template ? <Page key={id} template={template} /> : <NotFound />;
};

/** The page the address names. Pages only admins may open do not exist for anyone else. */
const Pages = () => {
	const { user } = useSession();
	return (
		<Switch>
			<Route component={StartPage} path="/" />
			<Route path="/sign-in">
				<Redirect replace to="/" />
			</Route>
			<Route component={TemplatesPage} path="/templates" />
			{user.isAdmin ? <Route component={UsersPage} path="/users" /> : null}
			{user.isAdmin ? (
				<Route path="/templates/new">
					<EditPage />
				</Route>
			) : null}
			{user.isAdmin ? (
				<Route path="/templates/:id/edit">
					{({ id }) => <TemplateRoute id={id} page={EditPage} />}
				</Route>
			) : null}
			<Route path="/templates/:id">
				{({ id }) => <TemplateRoute id={id} page={TemplatePage} />}
			</Route>
			<Route component={NotFound} />
		</Switch>
	);
};

/**
 * The sign-in page, or the frame of every other page: the template list on the left, the page
 * beside it. The frame stays while users move between pages, so the current case stays too;
 * signing out removes it, so the case never reaches the next user.
 */
export const App = () => {
	const [location] = useLocation();
	const [session, setSession] = useState<SessionData | null>();
	const [unreachable, setUnreachable] = useState(false);
	const [caseNumber, setCaseNumber] = useState(1);
	const startNewCase = useCallback(() => setCaseNumber((current) => current + 1), []);
	const latest = useRef(0);
	const reload = useCallback(async () => {
		latest.current += 1;
		const run = latest.current;
		try {
			const next = await loadSession();
			// A slower, older answer must not bring back a user who has signed out since.
			if (run === latest.current) {
				setSession(next);
			}
		} catch {
			// Whoever is signed in keeps the page and the case; the next change of page asks again.
			setUnreachable(true);
		}
	}, []);
	// Every change of page asks again, so other admins' changes and an ended session show.
	useEffect(() => {
		void reload();
	}, [location, reload]);

	if (session === undefined) {
		return unreachable ? (
			<p className="p-6 text-sm" role="alert">
				Der Server antwortet nicht. Lade die Seite später noch einmal.
			</p>
		) : null;
	}
	if (session === null) {
		return (
			<Switch>
				<Route path="/sign-in">
					<SignInPage onSignedIn={reload} />
				</Route>
				<Route>
					<Redirect replace to="/sign-in" />
				</Route>
			</Switch>
		);
	}
	return (
		<SessionContext value={{ ...session, reload }}>
			<SidebarProvider
				className="h-dvh"
				key={session.user.id}
				style={{ "--sidebar-width": "15rem" } as CSSProperties}
			>
				<CaseProvider key={caseNumber} onClear={startNewCase}>
					<AppSidebar />
					<div className="flex h-full min-w-0 flex-1 flex-col">
						<MobileBar />
						<Pages />
					</div>
				</CaseProvider>
			</SidebarProvider>
		</SessionContext>
	);
};
