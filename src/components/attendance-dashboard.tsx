"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ClipboardIcon, LogOutIcon, PlusIcon, QrCodeIcon, RefreshCwIcon } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";

import { useAuth } from "@/components/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createApi, type AttendanceRecord, type AttendanceSession, type Course } from "@/lib/api";
import { runtimeConfig } from "@/lib/runtime-config";

const subscribeToOrigin = () => () => undefined;

function secondsUntil(expiresAt: string) {
	return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

function formatTime(seconds: number) {
	return `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, "0")}`;
}

export function AttendanceDashboard() {
	const { getAccessToken, signOut, user } = useAuth();
	const api = useMemo(() => createApi(runtimeConfig.apiUrl, getAccessToken), [getAccessToken]);
	const origin = useSyncExternalStore(
		subscribeToOrigin,
		() => window.location.origin,
		() => "",
	);
	const [course, setCourse] = useState<Course | null>(null);
	const [session, setSession] = useState<AttendanceSession | null>(null);
	const [records, setRecords] = useState<AttendanceRecord[]>([]);
	const [secondsLeft, setSecondsLeft] = useState(0);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	const loadAttendance = useCallback(
		async (selectedCourse: Course, selectedSession: AttendanceSession) => {
			const result = await api.getAttendance(selectedCourse.id, selectedSession.id);
			setRecords(result.records);
		},
		[api],
	);

	useEffect(() => {
		void api
			.listCourses()
			.then(async ({ courses }) => {
				const savedCourse = courses[0];
				if (!savedCourse) return;
				setCourse(savedCourse);
				const { sessions } = await api.listSessions(savedCourse.id);
				const savedSession = sessions[0];
				if (!savedSession) return;
				setSession(savedSession);
				setSecondsLeft(secondsUntil(savedSession.expiresAt));
				await loadAttendance(savedCourse, savedSession);
			})
			.catch((error: unknown) => toast.error(error instanceof Error ? error.message : "Could not load attendance."))
			.finally(() => setLoading(false));
	}, [api, loadAttendance]);

	useEffect(() => {
		if (!session) return;
		const timer = window.setInterval(() => setSecondsLeft(secondsUntil(session.expiresAt)), 1000);
		return () => window.clearInterval(timer);
	}, [session]);

	useEffect(() => {
		if (!course || !session) return;
		const poll = window.setInterval(() => void loadAttendance(course, session).catch(() => undefined), 5000);
		return () => window.clearInterval(poll);
	}, [course, loadAttendance, session]);

	const createCourse = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setSaving(true);
		const data = new FormData(event.currentTarget);
		try {
			const result = await api.createCourse({
				code: String(data.get("code")),
				name: String(data.get("name")),
				schedule: String(data.get("schedule")),
			});
			setCourse(result.course);
			toast.success("Class saved.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Could not create the class.");
		} finally {
			setSaving(false);
		}
	};

	const createSession = async () => {
		if (!course) return;
		setSaving(true);
		try {
			const result = await api.createSession(course.id);
			setSession(result.session);
			setSecondsLeft(result.session.durationSeconds);
			setRecords([]);
			toast.success("QR check-in is open for three minutes.");
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Could not create the session.");
		} finally {
			setSaving(false);
		}
	};

	const checkInUrl = session && origin ? `${origin}/check-in/?token=${encodeURIComponent(session.token)}` : "";

	if (loading) {
		return (
			<main className="flex min-h-svh items-center justify-center">
				<Spinner />
			</main>
		);
	}

	return (
		<main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
			<header className="flex items-center justify-between gap-4">
				<div className="flex items-center gap-3">
					<span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
						<QrCodeIcon />
					</span>
					<div>
						<h1 className="font-semibold">Presently</h1>
						<p className="text-sm text-muted-foreground">{user?.email}</p>
					</div>
				</div>
				<Button variant="outline" onClick={signOut}>
					<LogOutIcon data-icon="inline-start" />
					Sign out
				</Button>
			</header>

			{!course ? (
				<Card className="mx-auto w-full max-w-lg">
					<CardHeader>
						<CardTitle>Create your class</CardTitle>
						<CardDescription>The class will persist in DynamoDB.</CardDescription>
					</CardHeader>
					<form onSubmit={createCourse}>
						<CardContent>
							<FieldGroup>
								<Field>
									<FieldLabel htmlFor="code">Course code</FieldLabel>
									<Input id="code" name="code" placeholder="CS 1660" required disabled={saving} />
								</Field>
								<Field>
									<FieldLabel htmlFor="name">Course name</FieldLabel>
									<Input id="name" name="name" placeholder="Cloud Computing" required disabled={saving} />
								</Field>
								<Field>
									<FieldLabel htmlFor="schedule">Schedule</FieldLabel>
									<Input id="schedule" name="schedule" placeholder="T/Th at 2:00 PM" disabled={saving} />
								</Field>
							</FieldGroup>
						</CardContent>
						<CardFooter>
							<Button className="w-full" type="submit" disabled={saving}>
								{saving ? <Spinner data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}Create class
							</Button>
						</CardFooter>
					</form>
				</Card>
			) : (
				<>
					<Card>
						<CardHeader>
							<div className="flex items-center justify-between gap-3">
								<Badge variant={secondsLeft > 0 ? "default" : "secondary"}>{secondsLeft > 0 ? "Check-in open" : "Closed"}</Badge>
								<span className="font-mono text-sm">{formatTime(secondsLeft)}</span>
							</div>
							<CardTitle>
								{course.code} · {course.name}
							</CardTitle>
							<CardDescription>{course.schedule || "Attendance session"}</CardDescription>
						</CardHeader>
						<CardContent className="grid gap-6 md:grid-cols-[240px_1fr] md:items-center">
							<div className="mx-auto flex size-60 items-center justify-center rounded-xl border bg-white p-4">
								{secondsLeft > 0 && checkInUrl ? (
									<QRCodeSVG value={checkInUrl} size={205} level="M" />
								) : (
									<QrCodeIcon className="size-16 text-muted-foreground" />
								)}
							</div>
							<div className="flex flex-col gap-4">
								<div>
									<p className="text-3xl font-semibold">{records.length}</p>
									<p className="text-sm text-muted-foreground">students checked in</p>
								</div>
								<Button onClick={() => void createSession()} disabled={saving}>
									{saving ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}New QR code
								</Button>
								<Button
									variant="outline"
									disabled={!checkInUrl}
									onClick={() => void navigator.clipboard.writeText(checkInUrl).then(() => toast.success("Link copied."))}
								>
									<ClipboardIcon data-icon="inline-start" />
									Copy check-in link
								</Button>
								<Button
									variant="outline"
									nativeButton={false}
									disabled={!checkInUrl}
									render={<Link href={checkInUrl || "/check-in/"} target="_blank" />}
								>
									Open student view
								</Button>
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle>Attendance</CardTitle>
							<CardDescription>Updates automatically every five seconds.</CardDescription>
						</CardHeader>
						<CardContent>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Student</TableHead>
										<TableHead>ID</TableHead>
										<TableHead>Time</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{records.length ? (
										records.map((record) => (
											<TableRow key={record.studentId}>
												<TableCell>{record.studentName}</TableCell>
												<TableCell>{record.studentId}</TableCell>
												<TableCell>{new Date(record.checkedInAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</TableCell>
											</TableRow>
										))
									) : (
										<TableRow>
											<TableCell colSpan={3} className="h-20 text-center text-muted-foreground">
												No check-ins yet.
											</TableCell>
										</TableRow>
									)}
								</TableBody>
							</Table>
						</CardContent>
					</Card>
				</>
			)}
		</main>
	);
}
