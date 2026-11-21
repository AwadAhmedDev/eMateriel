import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { loadEnv } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, isProtectedEmail, resetDemo } from "../server/service/demo_service";
import { verifyPassword } from "../server/service/password_service";

// Mode démonstration, testé sur une base dédiée (la remise à zéro supprime toutes les tables :
// elle ne doit jamais toucher la base des autres tests, qui tournent en parallèle).
const base = loadEnv("test", process.cwd(), "");
// dossier d'images à part : la remise à zéro y supprime les fichiers qui ne viennent pas du catalogue
const uploads = path.join(os.tmpdir(), `emateriel-demo-${process.pid}`);
const env: Record<string, string> = { ...base, UPLOAD_DIR: uploads, MYSQL_DATABASE: `${base.MYSQL_DATABASE}_demo`, DEMO_MODE: "true", ADMIN_EMAIL: "vrai-admin@emateriel.test", ADMIN_PASSWORD: "Vrai-Admin-2026" };

const server = () =>
	mysql.createConnection({ host: env.MYSQL_HOST, port: Number(env.MYSQL_PORT ?? 3306), user: env.MYSQL_USER, password: env.MYSQL_PASSWORD });

beforeAll(async () => {
	const db = await server();
	await db.query(`DROP DATABASE IF EXISTS \`${env.MYSQL_DATABASE}\``);
	await db.query(`CREATE DATABASE \`${env.MYSQL_DATABASE}\` CHARACTER SET utf8mb4`);
	await db.end();
});

afterAll(async () => {
	await fs.rm(uploads, { recursive: true, force: true });
	const db = await server();
	await db.query(`DROP DATABASE IF EXISTS \`${env.MYSQL_DATABASE}\``);
	await db.end();
});

const query = async (sql: string) => {
	const db = await mysql.createConnection({ host: env.MYSQL_HOST, port: Number(env.MYSQL_PORT ?? 3306), user: env.MYSQL_USER, password: env.MYSQL_PASSWORD, database: env.MYSQL_DATABASE });
	try {
		const [rows] = await db.query<RowDataPacket[]>(sql);
		return rows;
	} finally {
		await db.end();
	}
};

describe("mode démonstration", () => {
	it("la remise à zéro recrée le catalogue, l'admin réel et les comptes de démo", async () => {
		await resetDemo(env);
		const users = await query("SELECT email, password, role_id FROM user");
		for (const account of DEMO_ACCOUNTS) {
			const user = users.find((u) => u.email === account.email);
			expect(user?.role_id).toBe(account.role_id);
			expect(await verifyPassword(String(user?.password), account.password)).toBe(true);
		}
		expect(users.some((u) => u.email === env.ADMIN_EMAIL)).toBe(true);
		expect((await query("SELECT COUNT(*) AS n FROM product"))[0].n).toBeGreaterThan(0);
		expect((await query("SELECT COUNT(*) AS n FROM demo_meta"))[0].n).toBe(1);
	});

	it("efface ce que les visiteurs ont modifié, y compris leurs images", async () => {
		await query("DELETE FROM product");
		await fs.mkdir(path.join(uploads, "images"), { recursive: true });
		await fs.writeFile(path.join(uploads, "images", "envoi-visiteur.webp"), "x");
		await resetDemo(env);
		expect((await query("SELECT COUNT(*) AS n FROM product"))[0].n).toBeGreaterThan(0);
		expect((await query("SELECT COUNT(*) AS n FROM demo_meta"))[0].n).toBe(1);
		expect(await fs.readdir(path.join(uploads, "images"))).toEqual([]);
	});

	it("protège les comptes de démo et l'admin réel, seulement en mode démo", () => {
		expect(isProtectedEmail("demo-admin@emateriel-demo.fr", env)).toBe(true);
		expect(isProtectedEmail("Vrai-Admin@emateriel.test", env)).toBe(true);
		expect(isProtectedEmail("visiteur@exemple.fr", env)).toBe(false);
		expect(isProtectedEmail("demo-admin@emateriel-demo.fr", { ...env, DEMO_MODE: "false" })).toBe(false);
	});
});
