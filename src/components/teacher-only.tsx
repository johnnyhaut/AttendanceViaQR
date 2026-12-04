"use client";

import { ReactNode, useEffect, useState } from "react";
import { CheckCircle2Icon, LogOutIcon } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function readGroups(token: string | null | undefined): string[] {
	if (!token) return [];
	try {
		const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
		const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
		const groups = JSON.parse(atob(padded))["cognito:groups"];
		return Array.isArray(groups) ? groups.map(String) : [];
	} catch {
		return [];
	}
}

export function TeacherOnly({ children }: { children: ReactNode }) {
	const { getAccessToken, signOut } = useAuth();
	const [isTeacher, setIsTeacher] = useState<boolean | null>(null);

	useEffect(() => {
		let cancelled = false;
		Promise.resolve(getAccessToken())
			.then((token) => {
				if (!cancelled) setIsTeacher(readGroups(token).includes("teachers"));
			})
			.catch(() => {
				if (!cancelled) setIsTeacher(false);
			});
		return () => {
			cancelled = true;
		};
	}, [getAccessToken]);

	if (isTeacher === null) {
		return (
			<main className="flex min-h-svh items-center justify-center bg-muted p-6">
				<Card className="w-full max-w-md">
					<CardHeader>
						<Skeleton className="size-10 rounded-lg" />
						<Skeleton className="h-7 w-48" />
					</CardHeader>
				</Card>
			</main>
		);
	}

	if (!isTeacher) {
		return (
			<main className="flex min-h-svh items-center justify-center bg-muted p-6">
				<Card className="w-full max-w-md">
					<CardHeader>
						<span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
							<CheckCircle2Icon />
						</span>
						<CardTitle className="mt-1">Your attendance has been tracked, you may now sign out.</CardTitle>
					</CardHeader>
					<CardFooter>
						<Button className="w-full" size="lg" onClick={() => signOut()}>
							<LogOutIcon data-icon="inline-start" />
							Sign out
						</Button>
					</CardFooter>
				</Card>
			</main>
		);
	}

	return <>{children}</>;
}