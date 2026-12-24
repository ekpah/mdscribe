import { Button } from "@repo/design-system/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@repo/design-system/components/ui/dialog";
import { toast } from "sonner";

import { MIN_PASSWORD_LENGTH } from "../shared";
import { Field, Form } from "./form";
import { authClient, useSession } from "./session";

/** Users change their own password; whoever forgot it asks an admin. */
export const PasswordDialog = (props: { onOpenChange: (open: boolean) => void; open: boolean }) => {
	const { username } = useSession().user;
	const close = () => props.onOpenChange(false);
	const change = async (value: (name: string) => string) => {
		const newPassword = value("new-password");
		if (newPassword !== value("repeat-password")) {
			return "Die neuen Passwörter stimmen nicht überein.";
		}
		const { error } = await authClient.changePassword({
			currentPassword: value("current-password"),
			newPassword,
			revokeOtherSessions: true,
		});
		if (error?.code === "INVALID_PASSWORD") {
			return "Das aktuelle Passwort stimmt nicht.";
		}
		if (error) {
			return error.status === 429
				? "Zu viele Versuche. Warte einen Moment."
				: "Das Passwort konnte nicht geändert werden.";
		}
		close();
		toast.success("Passwort geändert.");
		return null;
	};

	return (
		<Dialog {...props}>
			<DialogContent showCloseButton={false}>
				<DialogHeader>
					<DialogTitle>Passwort ändern</DialogTitle>
					<DialogDescription>
						Auf allen anderen Geräten wirst du dabei abgemeldet.
					</DialogDescription>
				</DialogHeader>
				<Form
					buttons={(pending) => (
						<DialogFooter>
							<Button onClick={close} type="button" variant="outline">
								Abbrechen
							</Button>
							<Button disabled={pending} type="submit">
								Speichern
							</Button>
						</DialogFooter>
					)}
					onSubmit={change}
				>
					{/* Tells password managers which account the new password belongs to. */}
					<input autoComplete="username" hidden name="username" readOnly value={username} />
					<Field
						autoComplete="current-password"
						label="Aktuelles Passwort"
						name="current-password"
						type="password"
					/>
					<Field
						autoComplete="new-password"
						hint={`Mindestens ${MIN_PASSWORD_LENGTH} Zeichen`}
						label="Neues Passwort"
						minLength={MIN_PASSWORD_LENGTH}
						name="new-password"
						type="password"
					/>
					<Field
						autoComplete="new-password"
						label="Neues Passwort wiederholen"
						name="repeat-password"
						type="password"
					/>
				</Form>
			</DialogContent>
		</Dialog>
	);
};
