"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@repo/design-system/components/ui/avatar";
import { Button } from "@repo/design-system/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@repo/design-system/components/ui/card";
import { cn } from "@repo/design-system/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { LaptopIcon, Loader2, SmartphoneIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { useCase } from "@/app/_components/input-context/case-context";
import { authClient, useSession } from "@/lib/auth-client";
import type { Session } from "@/lib/auth-types";
import type { ActiveSessionView } from "@/lib/session-device";
import { sessionQueryKey } from "@/lib/session-query";

export default function UserCard(props: {
	session: Session | null;
	activeSessions: ActiveSessionView[];
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { clear: clearCase } = useCase();
	const { data: sessionData } = useSession();
	const session = sessionData ?? props.session;
	const userDisplayName = session?.user
		? session.user.name?.trim() || session.user.email.split("@")[0] || session.user.email
		: "";
	const [isLoading, setIsLoading] = useState<string>();

	const [activeSessions, setActiveSessions] = useState(props.activeSessions);
	const removeActiveSession = useCallback((id: string) => {
		setActiveSessions((currentSessions) =>
			currentSessions.filter((activeSession) => activeSession.id !== id),
		);
	}, []);

	const handleRevokeSession = useCallback(
		async (activeSession: Session["session"]) => {
			const isCurrentSession = activeSession.id === session?.session?.id;
			setIsLoading(activeSession.id);

			if (isCurrentSession) {
				await authClient.signOut({
					fetchOptions: {
						onSuccess: () => {
							clearCase();
							queryClient.setQueryData(sessionQueryKey, null);
							router.refresh();
							router.push("/");
						},
					},
				});
				return;
			}

			try {
				const res = await authClient.revokeSession({
					token: activeSession.token,
				});

				if (res.error) {
					toast.error(res.error.message || "Sitzung konnte nicht beendet werden");
					setIsLoading(undefined);
				} else {
					toast.success("Sitzung erfolgreich beendet");
					removeActiveSession(activeSession.id);
				}
			} catch {
				toast.error("Sitzung konnte nicht beendet werden");
				setIsLoading(undefined);
			}
		},
		[clearCase, queryClient, removeActiveSession, router, session?.session?.id],
	);

	const handleRevokeSessionById = useMemo<Record<string, () => Promise<void>>>(() => {
		const handlers: Record<string, () => Promise<void>> = {};
		for (const activeSession of activeSessions) {
			handlers[activeSession.id] = async () => {
				try {
					await handleRevokeSession(activeSession);
				} catch (error) {
					console.error("Error revoking session:", error);
				}
			};
		}
		return handlers;
	}, [activeSessions, handleRevokeSession]);

	return (
		<Card>
			<CardHeader>
				<CardTitle>Benutzer</CardTitle>
			</CardHeader>
			<CardContent className="grid grid-cols-1 gap-8">
				<div className="flex flex-col gap-2">
					<div className="flex items-start justify-between">
						<div className="flex items-center gap-4">
							<Avatar className="hidden h-9 w-9 sm:flex ">
								<AvatarImage
									alt="Avatar"
									className="object-cover"
									src={session?.user.image || undefined}
								/>
								<AvatarFallback>{userDisplayName.charAt(0).toUpperCase()}</AvatarFallback>
							</Avatar>
							<div className="grid">
								<div className="flex items-center gap-1">
									<p className="font-medium text-sm leading-none">{userDisplayName}</p>
								</div>
								<p className="text-sm">{session?.user.email}</p>
							</div>
						</div>
					</div>
				</div>

				<div className="flex flex-col gap-3">
					<p className="font-medium text-xs">Aktive Sitzungen</p>
					{activeSessions.map((activeSession) => {
						const isCurrentSession = activeSession.id === session?.session?.id;
						const isMobile = activeSession.deviceType === "mobile";
						const sessionClientLabel = activeSession.clientLabel;
						return (
							<Card
								key={activeSession.id}
								className={cn("flex flex-row items-center gap-3 px-4 py-3")}
							>
								{isMobile ? (
									<SmartphoneIcon className="size-4" />
								) : (
									<LaptopIcon className="size-4" />
								)}

								<div className="flex flex-col">
									<span className="font-semibold text-sm">
										{isCurrentSession ? "Aktuelle Sitzung" : activeSession.ipAddress || "Unbekannt"}
									</span>

									<span className="text-muted-foreground text-xs">{sessionClientLabel}</span>
								</div>

								<Button
									className="relative ms-auto"
									disabled={isLoading === activeSession.id}
									size="sm"
									variant="outline"
									onClick={handleRevokeSessionById[activeSession.id]}
								>
									{isLoading === activeSession.id && <Loader2 className="animate-spin" />}
									{isCurrentSession ? "Abmelden" : "Beenden"}
								</Button>
							</Card>
						);
					})}
				</div>
			</CardContent>
		</Card>
	);
}
