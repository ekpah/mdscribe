import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { accountFields, MIN_PASSWORD_LENGTH, USERNAME_PATTERN } from "../../shared";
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

/** Admins create accounts, set start passwords, lock accounts and pick roles. */
export const UsersPage = () => {
	const currentUserId = useSession().user.id;
	const [users, setUsers] = useState<UserRow[]>([]);
	const [passwordFor, setPasswordFor] = useState<string | null>(null);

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

	const run = async (
		action: Promise<{ error: { code?: string; message?: string } | null }>,
		success: string,
	) => {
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
			<div className="flex flex-col gap-8">
				<section className="flex flex-col gap-3">
					<h1 className="font-semibold text-lg">Nutzer</h1>
					<ul className="divide-y rounded-md border">
						{users.map((user) => (
							<li className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm" key={user.id}>
								<div className="min-w-32 flex-1">
									<p className="font-medium">{user.username}</p>
								</div>
								<span className="rounded-full border px-2 py-0.5 text-xs">
									{user.role === "admin" ? "Admin" : "Nutzer"}
								</span>
								{user.banned ? (
									<span className="rounded-full bg-destructive/10 px-2 py-0.5 text-destructive text-xs">
										Gesperrt
									</span>
								) : null}
								{user.id === currentUserId ? (
									<span className="text-muted-foreground text-xs">Du</span>
								) : (
									<div className="flex flex-wrap gap-1.5">
										<Button
											onClick={() => setPasswordFor(passwordFor === user.id ? null : user.id)}
											size="sm"
											variant="outline"
										>
											Passwort setzen
										</Button>
										<Button
											onClick={() =>
												run(
													authClient.admin.setRole({
														role: user.role === "admin" ? "user" : "admin",
														userId: user.id,
													}),
													"Rolle geändert.",
												)
											}
											size="sm"
											variant="outline"
										>
											{user.role === "admin" ? "Zum Nutzer machen" : "Zum Admin machen"}
										</Button>
										<Button
											onClick={() =>
												run(
													user.banned
														? authClient.admin.unbanUser({ userId: user.id })
														: authClient.admin.banUser({ userId: user.id }),
													user.banned ? "Entsperrt." : "Gesperrt und abgemeldet.",
												)
											}
											size="sm"
											variant="outline"
										>
											{user.banned ? "Entsperren" : "Sperren"}
										</Button>
									</div>
								)}
								{passwordFor === user.id ? (
									<form
										className="flex w-full items-center gap-2"
										onSubmit={async (event) => {
											event.preventDefault();
											const password = String(new FormData(event.currentTarget).get("password"));
											const done = await run(
												authClient.admin.setUserPassword({
													newPassword: password,
													userId: user.id,
												}),
												"Passwort gesetzt, alle Sitzungen beendet. Gib es persönlich weiter.",
											);
											if (done) {
												setPasswordFor(null);
											}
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
						))}
					</ul>
				</section>
				<section className="flex max-w-md flex-col gap-3">
					<h2 className="font-medium">Nutzer anlegen</h2>
					<form
						className="flex flex-col gap-3"
						onSubmit={async (event) => {
							event.preventDefault();
							const formElement = event.currentTarget;
							const form = new FormData(formElement);
							const created = await run(
								authClient.admin.createUser({
									...accountFields(String(form.get("username"))),
									password: String(form.get("password")),
									role: form.get("admin") ? "admin" : "user",
								}),
								"Nutzer angelegt. Gib das Startpasswort persönlich weiter.",
							);
							if (created) {
								formElement.reset();
							}
						}}
					>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="new-username">Benutzername</Label>
							<Input
								aria-describedby="new-username-hint"
								autoCapitalize="none"
								autoComplete="off"
								id="new-username"
								name="username"
								pattern={USERNAME_PATTERN}
								required
								spellCheck={false}
							/>
							<p className="text-muted-foreground text-xs" id="new-username-hint">
								3 bis 30 Zeichen: Buchstaben ohne Umlaute, Ziffern, Punkt, Unterstrich. Zum Beispiel
								emuster.
							</p>
						</div>
						<div className="flex flex-col gap-1.5">
							<Label htmlFor="new-password">Startpasswort</Label>
							<Input
								aria-describedby="new-password-hint"
								autoComplete="off"
								id="new-password"
								minLength={MIN_PASSWORD_LENGTH}
								name="password"
								required
								spellCheck={false}
							/>
							<p className="text-muted-foreground text-xs" id="new-password-hint">
								Mindestens {MIN_PASSWORD_LENGTH} Zeichen. Es bleibt sichtbar, damit du es
								weitergeben kannst.
							</p>
						</div>
						<label className="flex items-center gap-2 text-sm">
							<input name="admin" type="checkbox" /> Admin (verwaltet Nutzer und Vorlagen)
						</label>
						<Button className="self-start" type="submit">
							Anlegen
						</Button>
					</form>
				</section>
			</div>
		</PageArea>
	);
};
