"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2Icon, QrCodeIcon } from "lucide-react";

import { useAuth } from "@/components/auth-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { createApi, type CheckInConfirmation } from "@/lib/api";
import { runtimeConfig } from "@/lib/runtime-config";

export function CheckInForm() {
	const { getAccessToken, user } = useAuth();
	const token = useSearchParams().get("token") ?? "";
	const [name, setName] = useState(user?.name ?? "");
	const [studentId, setStudentId] = useState("");
	const [confirmation, setConfirmation] = useState<CheckInConfirmation | null>(null);
	const [error, setError] = useState(token ? "" : "This check-in link is invalid.");
	const [saving, setSaving] = useState(false);

	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setSaving(true);
		setError("");
		try {
			const result = await createApi(runtimeConfig.apiUrl, getAccessToken).checkIn({
				token,
				studentId,
				studentName: name,
			});
			setConfirmation(result.attendance);
		} catch (reason) {
			setError(reason instanceof Error ? reason.message : "Could not record attendance.");
		} finally {
			setSaving(false);
		}
	};

	return (
		<main className="flex min-h-svh items-center justify-center bg-muted p-4">
			<div className="flex w-full max-w-md flex-col gap-4">
				<Link href="/" className="mx-auto flex items-center gap-2 font-semibold">
					<QrCodeIcon />
					Presently
				</Link>
				<Card>
					{confirmation ? (
						<>
							<CardHeader className="text-center">
								<CheckCircle2Icon className="mx-auto size-12 text-primary" />
								<CardTitle>Attendance recorded</CardTitle>
								<CardDescription>
									{confirmation.courseCode} · {confirmation.courseName}
								</CardDescription>
							</CardHeader>
							<CardContent className="text-center text-sm text-muted-foreground">Checked in as {confirmation.studentName}.</CardContent>
							<CardFooter>
								<Button className="w-full" variant="outline" nativeButton={false} render={<Link href="/" />}>
									Done
								</Button>
							</CardFooter>
						</>
					) : (
						<form onSubmit={submit}>
							<CardHeader>
								<CardTitle>Check in</CardTitle>
								<CardDescription className="mb-2">Enter the information associated with your account.</CardDescription>
							</CardHeader>
							<CardContent className="mb-4">
								<FieldGroup>
									<Field>
										<FieldLabel htmlFor="student-name">Full name</FieldLabel>
										<Input id="student-name" value={name} onChange={(event) => setName(event.target.value)} required disabled={saving} />
									</Field>
									<Field>
										<FieldLabel htmlFor="student-id">Student ID</FieldLabel>
										<Input
											id="student-id"
											value={studentId}
											onChange={(event) => setStudentId(event.target.value)}
											inputMode="numeric"
											pattern="[0-9]{7}"
											required
											disabled={saving}
										/>
									</Field>
									{error ? (
										<Field data-invalid>
											<FieldError>{error}</FieldError>
										</Field>
									) : null}
								</FieldGroup>
							</CardContent>
							<CardFooter>
								<Button className="w-full" type="submit" disabled={saving || !token}>
									{saving ? <Spinner data-icon="inline-start" /> : null}
									{saving ? "Recording" : "Confirm attendance"}
								</Button>
							</CardFooter>
						</form>
					)}
				</Card>
			</div>
		</main>
	);
}
