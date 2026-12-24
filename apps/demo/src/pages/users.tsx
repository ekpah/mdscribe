import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import type { ComponentProps } from "react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { accountFields, MIN_PASSWORD_LENGTH, USERNAME_PATTERN } from "../../shared";
import { Field, Form } from "../form";
import { PageArea } from "../page-area";
import { authClient, useSession } from "../session";

interface UserRow {
	banned?: boolean | null;
	id: string;
	role?: string | null;
	username?: string | null;
}

// better-auth's messages are English; the two a typo in the form causes get German ones.
const MESSAGES: Record<string, string> = {
	USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Diesen Benutzernamen gibt es schon.",
	USERNAME_IS_ALREADY_TAKEN: "Diesen Benutzernamen gibt es schon.",
};

/** Runs a change and says how it went; resolves to whether it worked. */
type Run = (
	action: Promise<{ error: { code?: string; message?: string } | null }>,
	success: string,
) => Promise<boolean>;

const RowButton = (props: ComponentProps<typeof Button>) => (
	<Button size="sm" variant="outline" {...props} />
);

const User = ({ run, user }: { run: Run; user: UserRow }) => {
	const [settingPassword, setSettingPassword] = useState(false);
	const isAdmin = user.role === "admin";
	const userId = user.id;
	return (
		<li className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
			<p className="min-w-32 flex-1 font-medium">{user.username}</p>
			<span className="rounded-full border px-2 py-0.5 text-xs">
				{isAdmin ? "Admin" : "Nutzer"}
			</span>
			{user.banned ? (
				<span className="rounded-full bg-destructive/10 px-2 py-0.5 text-destructive text-xs">
					Gesperrt
				</span>
			) : null}
			{userId === useSession().user.id ? (
				<span className="text-muted-foreground text-xs">Du</span>
			) : (
				<div className="flex flex-wrap gap-1.5">
					<RowButton onClick={() => setSettingPassword(!settingPassword)}>
						Passwort setzen
					</RowButton>
					<RowButton
						onClick={() =>
							run(
								authClient.admin.setRole({ role: isAdmin ? "user" : "admin", userId }),
								"Rolle geändert.",
							)
						}
					>
						{isAdmin ? "Zum Nutzer machen" : "Zum Admin machen"}
					</RowButton>
					<RowButton
						onClick={() =>
							user.banned
								? run(authClient.admin.unbanUser({ userId }), "Entsperrt.")
								: run(authClient.admin.banUser({ userId }), "Gesperrt und abgemeldet.")
						}
					>
						{user.banned ? "Entsperren" : "Sperren"}
					</RowButton>
				</div>
			)}
			{settingPassword ? (
				<form
					className="flex w-full items-center gap-2"
					onSubmit={async (event) => {
						event.preventDefault();
						const newPassword = String(new FormData(event.currentTarget).get("password"));
						const done = await run(
							authClient.admin.setUserPassword({ newPassword, userId }),
							"Passwort gesetzt, alle Sitzungen beendet. Gib es persönlich weiter.",
						);
						setSettingPassword(!done);
					}}
				>
					<Input
						aria-label={`Neues Passwort für ${user.username}`}
						autoComplete="off"
						autoFocus
						className="max-w-xs"
						minLength={MIN_PASSWORD_LENGTH}
						name="password"
						placeholder={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen`}
						required
						spellCheck={false}
					/>
					<Button size="sm" type="submit">
						Speichern
					</Button>
				</form>
			) : null}
		</li>
	);
};

/** Admins create accounts, set start passwords, lock accounts and pick roles. */
export const UsersPage = () => {
	const [users, setUsers] = useState<UserRow[]>([]);
	const load = useCallback(async () => {
		const { data, error } = await authClient.admin.listUsers({
			query: { limit: 500, sortBy: "username", sortDirection: "asc" },
		});
		if (error) {
			toast.error("Die Nutzer konnten nicht geladen werden.");
			return;
		}
		setUsers(data.users as UserRow[]);
	}, []);
	useEffect(() => {
		void load();
	}, [load]);

	const run: Run = async (action, success) => {
		const { error } = await action;
		if (error) {
			toast.error(MESSAGES[error.code ?? ""] ?? (error.message || "Das hat nicht geklappt."));
			return false;
		}
		toast.success(success);
		await load();
		return true;
	};

	return (
		<PageArea>
			<h1 className="mb-3 font-semibold text-lg">Nutzer</h1>
			<ul className="mb-8 divide-y rounded-md border">
				{users.map((user) => (
					<User key={user.id} run={run} user={user} />
				))}
			</ul>
			<section className="flex max-w-md flex-col gap-3">
				<h2 className="font-medium">Nutzer anlegen</h2>
				<Form
					buttons={(pending) => (
						<Button className="self-start" disabled={pending} type="submit">
							Anlegen
						</Button>
					)}
					onSubmit={async (value, form) => {
						const created = await run(
							authClient.admin.createUser({
								...accountFields(value("username")),
								password: value("password"),
								role: value("admin") ? "admin" : "user",
							}),
							"Nutzer angelegt. Gib das Startpasswort persönlich weiter.",
						);
						if (created) {
							form.reset();
						}
						return null;
					}}
				>
					<Field
						autoCapitalize="none"
						autoComplete="off"
						hint="3 bis 30 Zeichen: Buchstaben ohne Umlaute, Ziffern, Punkt, Unterstrich. Zum Beispiel emuster."
						label="Benutzername"
						name="username"
						pattern={USERNAME_PATTERN}
						spellCheck={false}
					/>
					<Field
						autoComplete="off"
						hint={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen. Es bleibt sichtbar, damit du es weitergeben kannst.`}
						label="Startpasswort"
						minLength={MIN_PASSWORD_LENGTH}
						name="password"
						spellCheck={false}
					/>
					<label className="flex items-center gap-2 text-sm">
						<input name="admin" type="checkbox" /> Admin (verwaltet Nutzer und Vorlagen)
					</label>
				</Form>
			</section>
		</PageArea>
	);
};
