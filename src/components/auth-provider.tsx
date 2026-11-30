"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { awsIsConfigured, runtimeConfig } from "@/lib/runtime-config";

type Tokens = {
	accessToken: string;
	idToken: string;
	refreshToken?: string;
	expiresAt: number;
};

export type AuthUser = {
	sub: string;
	email: string;
	name: string;
};

type AuthContextValue = {
	configured: boolean;
	loading: boolean;
	user: AuthUser | null;
	signIn: (returnTo?: string) => Promise<void>;
	signOut: () => void;
	completeSignIn: (code: string, state: string) => Promise<string>;
	getAccessToken: () => Promise<string>;
};

const TOKEN_KEY = "presently_tokens";
const VERIFIER_KEY = "presently_pkce_verifier";
const STATE_KEY = "presently_oauth_state";
const RETURN_KEY = "presently_auth_return";

const AuthContext = createContext<AuthContextValue | null>(null);

function encodeBase64Url(bytes: Uint8Array) {
	let binary = "";
	bytes.forEach((byte) => {
		binary += String.fromCharCode(byte);
	});
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomValue(length = 48) {
	return encodeBase64Url(crypto.getRandomValues(new Uint8Array(length)));
}

async function codeChallenge(verifier: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
	return encodeBase64Url(new Uint8Array(digest));
}

function decodeJwt(token: string) {
	const payload = token.split(".")[1];
	if (!payload) throw new Error("Cognito returned an invalid identity token.");
	const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
	return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="))) as Record<string, unknown>;
}

function userFromTokens(tokens: Tokens): AuthUser {
	const claims = decodeJwt(tokens.idToken);
	return {
		sub: String(claims.sub ?? ""),
		email: String(claims.email ?? ""),
		name: String(claims.name ?? claims.email ?? "Presently user"),
	};
}

function loadTokens() {
	try {
		const raw = localStorage.getItem(TOKEN_KEY);
		return raw ? (JSON.parse(raw) as Tokens) : null;
	} catch {
		return null;
	}
}

async function exchangeToken(body: URLSearchParams) {
	const response = await fetch(`${runtimeConfig.cognitoDomain}/oauth2/token`, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body,
	});
	const result = (await response.json()) as {
		access_token?: string;
		id_token?: string;
		refresh_token?: string;
		expires_in?: number;
		error_description?: string;
	};
	if (!response.ok || !result.access_token || !result.id_token) {
		throw new Error(result.error_description ?? "Cognito could not complete authentication.");
	}
	return result;
}

export function AuthProvider({ children }: { children: ReactNode }) {
	const [tokens, setTokens] = useState<Tokens | null>(null);
	const [loading, setLoading] = useState(true);

	useEffect(() => {
		queueMicrotask(() => {
			setTokens(loadTokens());
			setLoading(false);
		});
	}, []);

	const saveTokens = useCallback((nextTokens: Tokens | null) => {
		setTokens(nextTokens);
		if (nextTokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(nextTokens));
		else localStorage.removeItem(TOKEN_KEY);
	}, []);

	const signIn = useCallback(async (returnTo?: string) => {
		if (!awsIsConfigured) throw new Error("AWS authentication is not configured for this build.");
		const verifier = randomValue();
		const state = randomValue(24);
		sessionStorage.setItem(VERIFIER_KEY, verifier);
		sessionStorage.setItem(STATE_KEY, state);
		sessionStorage.setItem(RETURN_KEY, returnTo ?? `${window.location.pathname}${window.location.search}`);
		const params = new URLSearchParams({
			response_type: "code",
			client_id: runtimeConfig.cognitoClientId,
			redirect_uri: runtimeConfig.cognitoRedirectUri,
			scope: "openid email profile",
			state,
			code_challenge_method: "S256",
			code_challenge: await codeChallenge(verifier),
		});
		window.location.replace(`${runtimeConfig.cognitoDomain}/oauth2/authorize?${params}`);
	}, []);

	const completeSignIn = useCallback(
		async (code: string, state: string) => {
			const expectedState = sessionStorage.getItem(STATE_KEY);
			const verifier = sessionStorage.getItem(VERIFIER_KEY);
			if (!expectedState || state !== expectedState || !verifier) {
				throw new Error("The authentication response could not be verified. Please sign in again.");
			}
			const result = await exchangeToken(
				new URLSearchParams({
					grant_type: "authorization_code",
					client_id: runtimeConfig.cognitoClientId,
					code,
					code_verifier: verifier,
					redirect_uri: runtimeConfig.cognitoRedirectUri,
				}),
			);
			saveTokens({
				accessToken: result.access_token!,
				idToken: result.id_token!,
				refreshToken: result.refresh_token,
				expiresAt: Date.now() + (result.expires_in ?? 3600) * 1000,
			});
			const returnTo = sessionStorage.getItem(RETURN_KEY) ?? "/";
			sessionStorage.removeItem(VERIFIER_KEY);
			sessionStorage.removeItem(STATE_KEY);
			sessionStorage.removeItem(RETURN_KEY);
			return returnTo.startsWith("/") ? returnTo : "/";
		},
		[saveTokens],
	);

	const getAccessToken = useCallback(async () => {
		const current = loadTokens();
		if (!current) throw new Error("Sign in to continue.");
		if (current.expiresAt > Date.now() + 30_000) return current.accessToken;
		if (!current.refreshToken) {
			saveTokens(null);
			throw new Error("Your session expired. Sign in again.");
		}
		const result = await exchangeToken(
			new URLSearchParams({
				grant_type: "refresh_token",
				client_id: runtimeConfig.cognitoClientId,
				refresh_token: current.refreshToken,
			}),
		);
		const refreshed: Tokens = {
			accessToken: result.access_token!,
			idToken: result.id_token!,
			refreshToken: current.refreshToken,
			expiresAt: Date.now() + (result.expires_in ?? 3600) * 1000,
		};
		saveTokens(refreshed);
		return refreshed.accessToken;
	}, [saveTokens]);

	const signOut = useCallback(() => {
		saveTokens(null);
		if (!awsIsConfigured) return;
		const params = new URLSearchParams({
			client_id: runtimeConfig.cognitoClientId,
			logout_uri: runtimeConfig.cognitoLogoutUri,
		});
		window.location.replace(`${runtimeConfig.cognitoDomain}/logout?${params}`);
	}, [saveTokens]);

	const value = useMemo<AuthContextValue>(
		() => ({
			configured: awsIsConfigured,
			loading,
			user: tokens ? userFromTokens(tokens) : null,
			signIn,
			signOut,
			completeSignIn,
			getAccessToken,
		}),
		[completeSignIn, getAccessToken, loading, signIn, signOut, tokens],
	);

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
	const value = useContext(AuthContext);
	if (!value) throw new Error("useAuth must be used within AuthProvider.");
	return value;
}
