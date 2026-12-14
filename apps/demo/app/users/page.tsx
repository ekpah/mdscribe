import { notFound } from "next/navigation";

import { Shell } from "@/app/_components/shell";
import { MIN_PASSWORD_LENGTH } from "@/lib/server";
import { isAdmin, requireUser } from "@/lib/session";

import { UsersAdmin } from "./users-admin";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
	const session = await requireUser();
	if (!isAdmin(session)) {
		notFound();
	}
	return (
		<Shell session={session}>
			<UsersAdmin currentUserId={session.user.id} minPasswordLength={MIN_PASSWORD_LENGTH} />
		</Shell>
	);
}
