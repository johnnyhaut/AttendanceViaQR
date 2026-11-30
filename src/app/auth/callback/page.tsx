"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleAlertIcon, LoaderCircleIcon } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";

function CallbackContent() {
	const router = useRouter();
	const search = useSearchParams();
	const { completeSignIn, signIn } = useAuth();
	const initialError =
		search.get("error_description") ??
		(!search.get("code") || !search.get("state") ? "Cognito did not return the expected authorization response." : "");
	const [error, setError] = useState(initialError);

	useEffect(() => {
		const code = search.get("code");
		const state = search.get("state");
		if (!code || !state) return;
		void completeSignIn(code, state)
			.then((returnTo) => router.replace(returnTo))
			.catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Authentication failed."));
	}, [completeSignIn, router, search]);

	return (
		<main className="flex min-h-svh items-center justify-center bg-muted p-6">
			<Card className="w-full max-w-md">
				<CardHeader>
					{error ? <CircleAlertIcon className="text-destructive" /> : <LoaderCircleIcon className="animate-spin" />}
					<CardTitle>{error ? "Sign-in could not be completed" : "Completing secure sign-in"}</CardTitle>
					<CardDescription>{error ? "Your account was not changed." : "Presently is exchanging the one-time authorization code."}</CardDescription>
				</CardHeader>
				{error ? <CardContent className="text-sm text-destructive">{error}</CardContent> : null}
				{error ? (
					<CardFooter>
						<Button className="w-full" onClick={() => void signIn("/")}>
							Try again
						</Button>
					</CardFooter>
				) : null}
			</Card>
		</main>
	);
}

export default function AuthCallbackPage() {
	return (
		<Suspense fallback={<main className="min-h-svh bg-muted" />}>
			<CallbackContent />
		</Suspense>
	);
}
