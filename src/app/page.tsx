import { AttendanceDashboard } from "@/components/attendance-dashboard";
import { AuthGate } from "@/components/auth-gate";
import { TeacherOnly } from "@/components/teacher-only";

export default function Home() {
	return (
		<AuthGate>
			<TeacherOnly>
				<AttendanceDashboard />
			</TeacherOnly>
		</AuthGate>
	);
}
