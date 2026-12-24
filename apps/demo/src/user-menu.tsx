import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { SidebarMenuButton, useSidebar } from "@repo/design-system/components/ui/sidebar";
import { ChevronsUpDownIcon, KeyRoundIcon, LogOutIcon, UserIcon, UsersIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Link } from "wouter";

import { PasswordDialog } from "./password-dialog";
import { authClient, useSession } from "./session";

export const UserMenu = () => {
	const {
		reload,
		user: { isAdmin, username },
	} = useSession();
	const { setOpenMobile } = useSidebar();
	const [passwordOpen, setPasswordOpen] = useState(false);

	const signOut = async () => {
		const { error } = await authClient.signOut();
		if (error) {
			toast.error("Abmelden hat nicht geklappt. Versuch es noch einmal.");
			return;
		}
		await reload();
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
			<PasswordDialog onOpenChange={setPasswordOpen} open={passwordOpen} />
		</>
	);
};
