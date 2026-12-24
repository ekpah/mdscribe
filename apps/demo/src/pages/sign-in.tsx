import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useState } from "react";

import nightShift from "../images/nachtdienst.webp";
import dayShift from "../images/tagdienst.webp";
import { authClient } from "../session";
import { isDayShift } from "../shift";

const errorMessage = (status: number) => {
	if (status === 403) {
		return "Dieses Konto ist gesperrt.";
	}
	if (status === 429) {
		return "Zu viele Versuche. Warte einen Moment.";
	}
	return status >= 500
		? "Der Server antwortet nicht. Versuch es später noch einmal."
		: "Benutzername oder Passwort stimmen nicht.";
};

const SignInForm = ({ onSignedIn }: { onSignedIn: () => Promise<void> }) => {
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
				if (signInError) {
					setPending(false);
					setError(errorMessage(signInError.status));
					return;
				}
				await onSignedIn();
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

/** A doctor's desk above Würzburg beside the form, by day or by night. */
export const SignInPage = ({ onSignedIn }: { onSignedIn: () => Promise<void> }) => {
	const day = isDayShift(new Date());
	return (
		<main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
			{/* The paint runs out into the page on the right, so that edge is never cropped. */}
			<img
				alt=""
				className="h-56 w-full object-cover object-[100%_30%] [mask-image:linear-gradient(to_right,black_94%,transparent)] lg:h-dvh lg:object-right"
				src={day ? dayShift : nightShift}
			/>
			<div className="flex flex-col p-6 lg:p-10">
				<p className="font-bold text-2xl tracking-tight">
					md<span className="text-solarized-blue">scribe</span>
				</p>
				<div className="m-auto flex w-full max-w-sm flex-col gap-7 py-8">
					<div>
						<h1 className="mb-4 font-serif text-4xl text-solarized-base03 italic leading-tight lg:text-5xl">
							{day ? "Guten Dienst" : "Ruhigen Dienst"}
							<span className="text-solarized-orange">.</span>
						</h1>
						<p className="text-solarized-base01">
							Melde dich mit dem Konto an, das dein Admin angelegt hat.
						</p>
					</div>
					<SignInForm onSignedIn={onSignedIn} />
				</div>
			</div>
		</main>
	);
};
