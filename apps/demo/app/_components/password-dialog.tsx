"use client";

import { Button } from "@repo/design-system/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@repo/design-system/components/ui/dialog";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";

const errorMessage = ({ code, status }: { code?: string; status: number }) => {
	if (code === "INVALID_PASSWORD") {
		return "Das aktuelle Passwort stimmt nicht.";
	}
	if (status === 429) {
		return "Zu viele Versuche. Warten Sie einen Moment.";
	}
	return "Das Passwort konnte nicht geändert werden.";
};

/** Users change their own password; whoever forgot it asks an admin. */
export const PasswordDialog = ({
	minPasswordLength,
	onOpenChange,
	open,
	username,
}: {
	minPasswordLength: number;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	username: string;
}) => {
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	const change = (next: boolean) => {
		setError(null);
		onOpenChange(next);
	};

	return (
		<Dialog onOpenChange={change} open={open}>
			<DialogContent showCloseButton={false}>
				<DialogHeader>
					<DialogTitle>Passwort ändern</DialogTitle>
					<DialogDescription>
						Auf allen anderen Geräten werden Sie dabei abgemeldet.
					</DialogDescription>
				</DialogHeader>
				<form
					className="flex flex-col gap-4"
					onSubmit={async (event) => {
						event.preventDefault();
						const form = new FormData(event.currentTarget);
						const newPassword = String(form.get("new-password"));
						if (newPassword !== String(form.get("repeat-password"))) {
							setError("Die neuen Passwörter stimmen nicht überein.");
							return;
						}
						setPending(true);
						setError(null);
						const { error: changeError } = await authClient.changePassword({
							currentPassword: String(form.get("current-password")),
							newPassword,
							revokeOtherSessions: true,
						});
						setPending(false);
						if (changeError) {
							setError(errorMessage(changeError));
							return;
						}
						change(false);
						toast.success("Passwort geändert.");
					}}
				>
					{/* Tells password managers which account the new password belongs to. */}
					<input autoComplete="username" hidden name="username" readOnly value={username} />
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="current-password">Aktuelles Passwort</Label>
						<Input
							autoComplete="current-password"
							id="current-password"
							name="current-password"
							required
							type="password"
						/>
					</div>
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="own-new-password">Neues Passwort</Label>
						<Input
							aria-describedby="own-new-password-hint"
							autoComplete="new-password"
							id="own-new-password"
							minLength={minPasswordLength}
							name="new-password"
							required
							type="password"
						/>
						<p className="text-muted-foreground text-xs" id="own-new-password-hint">
							Mindestens {minPasswordLength} Zeichen
						</p>
					</div>
					<div className="flex flex-col gap-1.5">
						<Label htmlFor="repeat-password">Neues Passwort wiederholen</Label>
						<Input
							autoComplete="new-password"
							id="repeat-password"
							name="repeat-password"
							required
							type="password"
						/>
					</div>
					{error ? (
						<p className="text-destructive text-sm" role="alert">
							{error}
						</p>
					) : null}
					<DialogFooter>
						<Button onClick={() => change(false)} type="button" variant="outline">
							Abbrechen
						</Button>
						<Button disabled={pending} type="submit">
							Speichern
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
};
