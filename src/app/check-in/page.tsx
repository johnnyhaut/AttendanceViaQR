import { Suspense } from "react";

import { AuthGate } from "@/components/auth-gate";
import { CheckInForm } from "@/components/check-in-form";

export default function CheckInPage() {
	return (
		<Suspense fallback={<div className="min-h-svh bg-muted" />}>
			<AuthGate>
				<CheckInForm />
			</AuthGate>
		</Suspense>
	);
}
