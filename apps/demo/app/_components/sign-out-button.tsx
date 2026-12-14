"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";

export const SignOutButton = () => {
	const router = useRouter();
	return (
		<Button
			onClick={async () => {
				await authClient.signOut();
				router.replace("/sign-in");
			}}
			size="sm"
			variant="outline"
		>
			Abmelden
		</Button>
	);
};
