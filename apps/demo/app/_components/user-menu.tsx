"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { SidebarMenuButton, useSidebar } from "@repo/design-system/components/ui/sidebar";
import { ChevronsUpDownIcon, KeyRoundIcon, LogOutIcon, UserIcon, UsersIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";

import { PasswordDialog } from "./password-dialog";

export const UserMenu = ({
	isAdmin,
	minPasswordLength,
	username,
}: {
	isAdmin: boolean;
	minPasswordLength: number;
	username: string;
}) => {
	const router = useRouter();
	const { setOpenMobile } = useSidebar();
	const [passwordOpen, setPasswordOpen] = useState(false);

	const signOut = async () => {
		const { error } = await authClient.signOut();
		if (error) {
			toast.error("Abmelden hat nicht geklappt. Versuchen Sie es noch einmal.");
			return;
		}
		router.replace("/sign-in");
		// Drops the pages the router still holds for this user.
		router.refresh();
	};

	return (
		<>
			<DropdownMenu>
				<DropdownMenuTrigger render={<SidebarMenuButton aria-label={`Konto ${username}`} />}>
					<UserIcon />
					<span className="truncate">{username}</span>
					<ChevronsUpDownIcon className="ml-auto" />
				</DropdownMenuTrigger>
				<DropdownMenuContent className="w-52" side="top">
					{isAdmin ? (
						<DropdownMenuItem onClick={() => setOpenMobile(false)} render={<Link href="/users" />}>
							<UsersIcon className="size-4" />
							Nutzer verwalten
						</DropdownMenuItem>
					) : null}
					<DropdownMenuItem onClick={() => setPasswordOpen(true)}>
						<KeyRoundIcon className="size-4" />
						Passwort ändern
					</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onClick={signOut}>
						<LogOutIcon className="size-4" />
						Abmelden
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<PasswordDialog
				minPasswordLength={minPasswordLength}
				onOpenChange={setPasswordOpen}
				open={passwordOpen}
				username={username}
			/>
		</>
	);
};
