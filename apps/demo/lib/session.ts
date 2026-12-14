import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getServer } from "./server";

export const getSession = async (requestHeaders?: Headers) => {
	const { auth } = await getServer();
	return auth.api.getSession({ headers: requestHeaders ?? (await headers()) });
};

export type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

export const isAdmin = (session: Session): boolean => session.user.role === "admin";

/** The signed-in user, or a redirect to the sign-in page. */
export const requireUser = async (): Promise<Session> => {
	const session = await getSession();
	if (!session) {
		redirect("/sign-in");
	}
	return session;
};

/** Only admins change the shared template library and the users. */
export const requireAdmin = async (): Promise<Session> => {
	const session = await requireUser();
	if (!isAdmin(session)) {
		throw new Error("Nur Admins dürfen das.");
	}
	return session;
};
