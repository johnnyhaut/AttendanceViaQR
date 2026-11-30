import { AttendanceDashboard } from "@/components/attendance-dashboard";
import { AuthGate } from "@/components/auth-gate";

export default function Home() {
	return (
		<AuthGate>
			<AttendanceDashboard />
		</AuthGate>
	);
}
