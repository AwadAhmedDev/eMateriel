"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { api, errorMessage } from "../../../services/api";
import { login, type SessionUser } from "../../../services/security_service";
import PasswordInput from "../PasswordInput";

type LoginValues = { email: string; password: string };

export function LoginForm({ onSuccess }: { onSuccess: (user: SessionUser) => void }) {
	const [error, setError] = useState("");
	const {
		register,
		handleSubmit,
		setValue,
		formState: { errors, isSubmitting },
	} = useForm<LoginValues>();

	// démo publique : comptes affichés pour que les visiteurs testent la boutique et le back-office
	const demoAccounts =
		(import.meta.env.VITE_DEMO_MODE ? import.meta.env.VITE_DEMO_MODE === "true" : import.meta.env.PROD)
			? [
					{ label: "Administrateur", email: "demo-admin@emateriel-demo.fr", password: "DemoAdmin2026" },
					{ label: "Client", email: "demo-client@emateriel-demo.fr", password: "DemoClient2026" },
				]
			: [];

	const onSubmit = async (values: LoginValues) => {
		setError("");
		const result = await api<SessionUser>("/api/login", { method: "POST", body: values });
		if (result.status !== 200 || !result.data || !result.token) return setError(errorMessage(result));
		login({ token: result.token, user: result.data });
		onSuccess(result.data);
	};

	return (
		<form onSubmit={handleSubmit(onSubmit)} noValidate>
			{demoAccounts.length > 0 && (
				<div className="demoAccounts">
					<p>
						<strong>Comptes de démonstration</strong> (données remises à zéro chaque jour) :
					</p>
					<ul>
						{demoAccounts.map((account) => (
							<li key={account.email}>
								<button
									type="button"
									onClick={() => {
										setValue("email", account.email);
										setValue("password", account.password);
									}}
								>
									{account.label}
								</button>{" "}
								{account.email} / {account.password}
							</li>
						))}
					</ul>
				</div>
			)}
			{error && (
				<p className="form-message error" role="alert">
					{error}
				</p>
			)}
			<div className="field">
				<label htmlFor="login-email">Email</label>
				<input
					id="login-email"
					type="email"
					autoComplete="email"
					aria-invalid={!!errors.email}
					{...register("email", { required: "Email obligatoire" })}
				/>
				{errors.email && <span className="field-error">{errors.email.message}</span>}
			</div>
			<div className="field">
				<label htmlFor="login-password">Mot de passe</label>
				<PasswordInput
					id="login-password"
					autoComplete="current-password"
					aria-invalid={!!errors.password}
					{...register("password", { required: "Mot de passe obligatoire" })}
				/>
				{errors.password && <span className="field-error">{errors.password.message}</span>}
			</div>
			<button type="submit" className="btn" disabled={isSubmitting} style={{ width: "100%" }}>
				{isSubmitting ? "Connexion…" : "Se connecter"}
			</button>
		</form>
	);
}
