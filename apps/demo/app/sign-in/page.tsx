import { Libre_Baskerville } from "next/font/google";
import Image from "next/image";
import { redirect } from "next/navigation";

import { getSession } from "@/lib/session";
import { isDayShift } from "@/lib/shift";

import nightShift from "./nachtdienst.webp";
import { SignInForm } from "./sign-in-form";
import dayShift from "./tagdienst.webp";

export const dynamic = "force-dynamic";

// Bundled at build time like Inter, so the page loads nothing from outside.
const serif = Libre_Baskerville({
	display: "swap",
	style: "italic",
	subsets: ["latin"],
	weight: "400",
});

/** A doctor's desk above Würzburg beside the form, by day or by night. */
export default async function SignInPage() {
	if (await getSession()) {
		redirect("/");
	}
	const day = isDayShift(new Date());
	return (
		<main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
			{/* The paint runs out into the page on the right, so that edge is never cropped. */}
			<Image
				alt=""
				className="h-56 w-full object-cover object-[100%_30%] [mask-image:linear-gradient(to_right,black_94%,transparent)] lg:h-dvh lg:object-right"
				priority
				src={day ? dayShift : nightShift}
				unoptimized
			/>
			<div className="flex flex-col p-6 lg:p-10">
				<p className="font-bold text-2xl tracking-tight">
					md<span className="text-solarized-blue">scribe</span>
				</p>
				<div className="m-auto flex w-full max-w-sm flex-col gap-7 py-8">
					<div>
						<h1
							className={`${serif.className} mb-4 text-4xl text-solarized-base03 leading-tight lg:text-5xl`}
						>
							{day ? "Guten Dienst" : "Ruhigen Dienst"}
							<span className="text-solarized-orange">.</span>
						</h1>
						<p className="text-solarized-base01">
							Melde dich mit dem Konto an, das dein Admin angelegt hat.
						</p>
					</div>
					<SignInForm />
				</div>
			</div>
		</main>
	);
}
