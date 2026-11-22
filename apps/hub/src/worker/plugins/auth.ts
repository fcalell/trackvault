import type { AuthCallbacks } from "@slotform/auth/runtime";

const callbacks: AuthCallbacks = {
	sendOTP({ email, code }) {
		console.log(`sign-in code for ${email}: ${code}`);
	},
	sendInvitation({ email, invitationId, organization }) {
		console.log(
			`invitation ${invitationId} for ${email} to ${organization.name}`,
		);
	},
};

export default callbacks;
