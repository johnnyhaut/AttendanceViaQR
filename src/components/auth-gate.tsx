"use client";

import { ReactNode } from "react";
import { CloudIcon, LogInIcon, QrCodeIcon } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AuthGate({ children }: { children: ReactNode }) {
	const { configured, loading, signIn, user } = useAuth();

	if (loading) {
		return (
			<main className="flex min-h-svh items-center justify-center bg-muted p-6">
				<Card className="w-full max-w-md">
					<CardHeader>
						<Skeleton className="size-10 rounded-lg" />
						<Skeleton className="h-7 w-48" />
						<Skeleton className="h-4 w-full" />
					</CardHeader>
				</Card>
			</main>
		);
	}

	if (!configured) {
		return (
			<main className="flex min-h-svh items-center justify-center bg-muted p-6">
				<Card className="w-full max-w-lg">
					<CardHeader>
						<span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
							<CloudIcon />
						</span>
						<CardTitle>AWS configuration required</CardTitle>
					</CardHeader>
					<CardContent className="text-sm text-muted-foreground">
						This application has not been configured correctly to use its AWS backend.
					</CardContent>
				</Card>
			</main>
		);
	}

	if (!user) {
		return (
			<main className="flex min-h-svh items-center justify-center bg-muted p-6">
				<Card className="w-full max-w-md">
					<CardHeader>
						<span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
							<QrCodeIcon />
						</span>
						<CardTitle className="mt-1">Welcome to Presently</CardTitle>
						<CardDescription>Create an account or sign in to continue.</CardDescription>
					</CardHeader>
					<CardFooter>
						<Button className="w-full" size="lg" onClick={() => signIn()}>
							<LogInIcon data-icon="inline-start" />
							Create account or sign in
						</Button>
					</CardFooter>
				</Card>
			</main>
		);
	}

	return children;
}
