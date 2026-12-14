import { redirect } from "next/navigation";

import { getSession } from "@/lib/session";

import { SignInForm } from "./sign-in-form";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
	if (await getSession()) {
		redirect("/");
	}
	return (
		<main className="flex min-h-dvh items-center justify-center p-4">
			<div className="w-full max-w-sm rounded-xl border p-6 shadow-xs">
				<h1 className="mb-1 font-semibold text-lg">MDScribe</h1>
				<p className="mb-5 text-muted-foreground text-sm">
					Melden Sie sich mit dem Konto an, das Ihr Admin angelegt hat.
				</p>
				<SignInForm />
			</div>
		</main>
	);
}
