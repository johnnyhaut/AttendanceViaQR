export type Course = {
	id: string;
	code: string;
	name: string;
	schedule: string;
	createdAt: string;
};

export type AttendanceSession = {
	id: string;
	courseId: string;
	courseCode: string;
	courseName: string;
	token: string;
	expiresAt: string;
	durationSeconds: number;
	createdAt?: string;
};

export type AttendanceRecord = {
	studentId: string;
	studentName: string;
	studentEmail: string;
	checkedInAt: string;
	status: string;
};

export type CheckInConfirmation = {
	sessionId: string;
	courseCode: string;
	courseName: string;
	checkedInAt: string;
	studentName: string;
};

export class ApiError extends Error {
	status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

async function request<T>(apiUrl: string, token: string, path: string, init?: RequestInit): Promise<T> {
	const response = await fetch(`${apiUrl}${path}`, {
		...init,
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
			...init?.headers,
		},
	});
	const body = (await response.json().catch(() => ({}))) as { message?: string };
	if (!response.ok) {
		throw new ApiError(response.status, body.message ?? `Request failed with status ${response.status}.`);
	}
	return body as T;
}

export function createApi(apiUrl: string, getAccessToken: () => Promise<string>) {
	const authenticatedRequest = async <T>(path: string, init?: RequestInit) => request<T>(apiUrl, await getAccessToken(), path, init);

	return {
		listCourses: () => authenticatedRequest<{ courses: Course[] }>("/classes"),
		createCourse: (course: Pick<Course, "code" | "name" | "schedule">) =>
			authenticatedRequest<{ course: Course }>("/classes", {
				method: "POST",
				body: JSON.stringify(course),
			}),
		createSession: (courseId: string, durationSeconds = 180) =>
			authenticatedRequest<{ session: AttendanceSession }>(`/courses/${courseId}/sessions`, {
				method: "POST",
				body: JSON.stringify({ durationSeconds }),
			}),
		listSessions: (courseId: string) => authenticatedRequest<{ sessions: AttendanceSession[] }>(`/courses/${courseId}/sessions`),
		getAttendance: (courseId: string, sessionId: string) =>
			authenticatedRequest<{ records: AttendanceRecord[] }>(`/sessions/${sessionId}/attendance?courseId=${encodeURIComponent(courseId)}`),
		checkIn: (input: { token: string; studentId: string; studentName: string }) =>
			authenticatedRequest<{ attendance: CheckInConfirmation }>("/checkins", {
				method: "POST",
				body: JSON.stringify(input),
			}),
	};
}
