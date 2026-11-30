export const runtimeConfig = {
	apiUrl: (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, ""),
	cognitoDomain: (process.env.NEXT_PUBLIC_COGNITO_DOMAIN ?? "").replace(/\/$/, ""),
	cognitoClientId: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID ?? "",
	cognitoRedirectUri: process.env.NEXT_PUBLIC_COGNITO_REDIRECT_URI ?? "",
	cognitoLogoutUri: process.env.NEXT_PUBLIC_COGNITO_LOGOUT_URI ?? "",
};

export const awsIsConfigured = Object.values(runtimeConfig).every(Boolean);
