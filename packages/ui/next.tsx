"use client";

/** For Next.js hosts: links and `navigate` go through Next's router, without page loads. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useMemo } from "react";

import { NavigationProvider } from "./navigation";

export const NextNavigation = ({ children }: { children: ReactNode }) => {
	const router = useRouter();
	const value = useMemo(() => ({ Link, navigate: (href: string) => router.push(href) }), [router]);
	return <NavigationProvider value={value}>{children}</NavigationProvider>;
};
