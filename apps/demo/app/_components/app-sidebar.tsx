"use client";

import type { TemplateLink } from "@mdscribe/ui";
import { buttonVariants } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import {
	Sidebar,
	SidebarContent,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarTrigger,
	useSidebar,
} from "@repo/design-system/components/ui/sidebar";
import { LayoutDashboardIcon, PlusIcon, SearchIcon, ZapIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { UserMenu } from "./user-menu";

const Brand = () => (
	<Link className="font-bold text-2xl tracking-tight" href="/">
		md<span className="text-solarized-blue">scribe</span>
	</Link>
);

/** On phones the sidebar opens from this bar. */
export const MobileBar = () => (
	<header className="flex shrink-0 items-center gap-2 border-b px-3 py-2 md:hidden">
		<SidebarTrigger aria-label="Menü öffnen" />
		<Brand />
	</header>
);

/** The template list with search, and the user's menu at the bottom. */
export const AppSidebar = ({
	isAdmin,
	minPasswordLength,
	templates,
	username,
}: {
	isAdmin: boolean;
	minPasswordLength: number;
	templates: TemplateLink[];
	username: string;
}) => {
	const pathname = usePathname();
	const { setOpenMobile } = useSidebar();
	const [search, setSearch] = useState("");

	const close = () => setOpenMobile(false);
	const query = search.trim().toLocaleLowerCase("de");
	const shown = templates.filter(({ title }) => title.toLocaleLowerCase("de").includes(query));
	// Switching templates inside AI Scribe stays in AI Scribe.
	const section = pathname.startsWith("/aiscribe") ? "/aiscribe" : "/templates";

	return (
		<Sidebar>
			<SidebarHeader className="gap-3 p-3">
				<Brand />
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							isActive={pathname === "/"}
							onClick={close}
							render={<Link href="/" />}
						>
							<LayoutDashboardIcon />
							Übersicht
						</SidebarMenuButton>
					</SidebarMenuItem>
					<SidebarMenuItem>
						<SidebarMenuButton
							isActive={section === "/aiscribe"}
							onClick={close}
							render={<Link href="/aiscribe" />}
						>
							<ZapIcon />
							AI Scribe
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
				<div className="flex h-7 items-center justify-between pl-2">
					<Link
						className="font-medium text-sm hover:text-solarized-blue"
						href="/templates"
						onClick={close}
					>
						Vorlagen
					</Link>
					{isAdmin ? (
						<Link
							aria-label="Neue Vorlage"
							className={buttonVariants({ size: "icon-sm", variant: "ghost" })}
							href="/templates/new"
							onClick={close}
						>
							<PlusIcon />
						</Link>
					) : null}
				</div>
				<div className="relative">
					<SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
					<Input
						aria-label="Vorlagen suchen"
						className="pl-8"
						onChange={(event) => setSearch(event.target.value)}
						placeholder="Suchen"
						type="search"
						value={search}
					/>
				</div>
			</SidebarHeader>
			<SidebarContent className="px-3 pb-3">
				<nav aria-label="Vorlagen">
					<SidebarMenu>
						{shown.map(({ id, title }) => (
							<SidebarMenuItem key={id}>
								<SidebarMenuButton
									isActive={pathname.startsWith(`${section}/${id}`)}
									onClick={close}
									render={<Link href={`${section}/${id}`} />}
								>
									<span className="truncate">{title}</span>
								</SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
					{shown.length === 0 ? (
						<p className="px-2 py-1 text-muted-foreground text-sm">
							{templates.length === 0 ? "Noch keine Vorlagen." : "Keine Vorlage gefunden."}
						</p>
					) : null}
				</nav>
			</SidebarContent>
			<div className="border-t p-3">
				<UserMenu isAdmin={isAdmin} minPasswordLength={minPasswordLength} username={username} />
			</div>
		</Sidebar>
	);
};
