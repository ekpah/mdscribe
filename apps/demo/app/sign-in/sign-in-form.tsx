"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "@/lib/auth-client";

const errorMessage = (status: number) => {
	if (status === 403) {
		return "Dieses Konto ist gesperrt.";
	}
	if (status === 429) {
		return "Zu viele Versuche. Warten Sie einen Moment.";
	}
	return status >= 500
		? "Der Server antwortet nicht. Versuchen Sie es später noch einmal."
		: "Benutzername oder Passwort stimmen nicht.";
};

export const SignInForm = () => {
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={async (event) => {
				event.preventDefault();
				const form = new FormData(event.currentTarget);
				setPending(true);
				setError(null);
				const { error: signInError } = await authClient.signIn.username({
					username: String(form.get("username")),
					password: String(form.get("password")),
				});
				setPending(false);
				if (signInError) {
					setError(errorMessage(signInError.status));
					return;
				}
				router.replace("/");
				router.refresh();
			}}
		>
			<div className="flex flex-col gap-1.5">
				<Label htmlFor="username">Benutzername</Label>
				<Input
					autoCapitalize="none"
					autoComplete="username"
					id="username"
					name="username"
					required
					spellCheck={false}
				/>
			</div>
			<div className="flex flex-col gap-1.5">
				<Label htmlFor="password">Passwort</Label>
				<Input
					autoComplete="current-password"
					id="password"
					name="password"
					required
					type="password"
				/>
			</div>
			{error ? (
				<p className="text-destructive text-sm" role="alert">
					{error}
				</p>
			) : null}
			<Button disabled={pending} type="submit">
				{pending ? "Anmelden…" : "Anmelden"}
			</Button>
			<p className="text-muted-foreground text-xs">Passwort vergessen? Ein Admin setzt es neu.</p>
		</form>
	);
};
