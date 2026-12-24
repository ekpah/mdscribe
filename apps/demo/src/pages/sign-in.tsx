import { Button } from "@repo/design-system/components/ui/button";

import { Field, Form } from "../form";
import nightShift from "../images/nachtdienst.webp";
import dayShift from "../images/tagdienst.webp";
import { authClient } from "../session";
import { isDayShift } from "../shift";
import { Wordmark } from "../sidebar";

const ERRORS: Record<number, string> = {
	403: "Dieses Konto ist gesperrt.",
	429: "Zu viele Versuche. Warte einen Moment.",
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
				<p>
					<Wordmark />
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
					<Form
						buttons={(pending) => (
							<>
								<Button disabled={pending} type="submit">
									{pending ? "Anmelden…" : "Anmelden"}
								</Button>
								<p className="text-muted-foreground text-xs">
									Passwort vergessen? Ein Admin setzt es neu.
								</p>
							</>
						)}
						onSubmit={async (value) => {
							const { error } = await authClient.signIn.username({
								password: value("password"),
								username: value("username"),
							});
							if (!error) {
								await onSignedIn();
								return null;
							}
							return (
								ERRORS[error.status] ??
								(error.status >= 500
									? "Der Server antwortet nicht. Versuch es später noch einmal."
									: "Benutzername oder Passwort stimmen nicht.")
							);
						}}
					>
						<Field
							autoCapitalize="none"
							autoComplete="username"
							label="Benutzername"
							name="username"
							spellCheck={false}
						/>
						<Field
							autoComplete="current-password"
							label="Passwort"
							name="password"
							type="password"
						/>
					</Form>
				</div>
			</div>
		</main>
	);
};
