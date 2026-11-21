import fs from "node:fs/promises";
import path from "node:path";
import mysql, { type Connection, type RowDataPacket } from "mysql2/promise";
import { initDatabase } from "./db_init_service";
import { hashPassword } from "./password_service";

// Mode démonstration (DEMO_MODE=true) : deux comptes publics, affichés sur la page de connexion,
// et une remise à zéro automatique des données toutes les 24 h (catalogue, commandes, comptes).
// Ce que les visiteurs modifient ne reste donc jamais plus d'une journée.
export const DEMO_ACCOUNTS = [
	{ email: "demo-admin@emateriel-demo.fr", password: "DemoAdmin2026", firstname: "Démo", role_id: 1 },
	{ email: "demo-client@emateriel-demo.fr", password: "DemoClient2026", firstname: "Démo", role_id: 2 },
] as const;

const RESET_EVERY_MS = 24 * 60 * 60 * 1000;

// Actif par défaut en production (le site en ligne EST la démo) ; DEMO_MODE=false pour le couper.
export const isDemo = (env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env) =>
	env.DEMO_MODE ? env.DEMO_MODE === "true" : env.NODE_ENV === "production";

// Comptes que personne ne peut rétrograder depuis l'admin de démo (sinon le suivant serait bloqué)
export const isProtectedEmail = (email: string, env = process.env) =>
	isDemo(env) &&
	[...DEMO_ACCOUNTS.map((a) => a.email), env.ADMIN_EMAIL?.trim().toLowerCase()].includes(email.toLowerCase());

const connect = (env = process.env) =>
	mysql.createConnection({
		host: env.MYSQL_HOST,
		port: Number(env.MYSQL_PORT ?? 3306),
		user: env.MYSQL_USER,
		password: env.MYSQL_PASSWORD,
		database: env.MYSQL_DATABASE,
		multipleStatements: true,
	});

const ensureDemoAccounts = async (db: Connection) => {
	for (const account of DEMO_ACCOUNTS) {
		const [rows] = await db.query<RowDataPacket[]>("SELECT id FROM user WHERE email = ?", [account.email]);
		if (rows.length > 0) continue;
		await db.execute("INSERT INTO user (email, password, firstname, role_id) VALUES (?, ?, ?, ?)", [
			account.email,
			await hashPassword(account.password),
			account.firstname,
			account.role_id,
		]);
	}
};

// Images envoyées par les visiteurs : on ne garde que celles du catalogue d'origine (citées dans seed.sql)
const cleanUploads = async (env = process.env) => {
	const dir = path.resolve(env.UPLOAD_DIR ?? "storage", "images");
	const seed = await fs.readFile(path.resolve("mysql", "seed.sql"), "utf8");
	const files = await fs.readdir(dir).catch(() => [] as string[]);
	await Promise.all(files.filter((f) => !seed.includes(f)).map((f) => fs.unlink(path.join(dir, f)).catch(() => undefined)));
};

// Remet la base dans son état d'origine : tables recréées, catalogue, admin réel et comptes de démo
export const resetDemo = async (env = process.env) => {
	const db = await connect(env);
	try {
		const [tables] = await db.query<RowDataPacket[]>("SHOW TABLES");
		await db.query("SET FOREIGN_KEY_CHECKS = 0");
		for (const row of tables) await db.query(`DROP TABLE \`${Object.values(row)[0]}\``);
		await db.query("SET FOREIGN_KEY_CHECKS = 1");
	} finally {
		await db.end();
	}
	await initDatabase(env);
	const after = await connect(env);
	try {
		await ensureDemoAccounts(after);
		await after.query("CREATE TABLE demo_meta (reset_at DATETIME NOT NULL)");
		await after.query("INSERT INTO demo_meta VALUES (NOW())");
	} finally {
		await after.end();
	}
	await cleanUploads(env);
	console.log("Démo remise à zéro");
};

// Au démarrage puis toutes les heures : remise à zéro si la dernière date de plus de 24 h.
// (Le serveur peut être mis en veille par l'hébergeur : le contrôle au démarrage rattrape l'oubli.)
export const scheduleDemoReset = (env = process.env) => {
	const check = async () => {
		const db = await connect(env);
		let last: Date | null = null;
		try {
			const [rows] = await db.query<RowDataPacket[]>("SELECT reset_at FROM demo_meta LIMIT 1").catch(() => [[]] as never);
			last = rows[0]?.reset_at ?? null;
		} finally {
			await db.end();
		}
		if (!last || Date.now() - new Date(last).getTime() > RESET_EVERY_MS) await resetDemo(env);
	};
	const run = () => check().catch((error) => console.error("Remise à zéro de la démo", error));
	setInterval(run, 60 * 60 * 1000).unref();
	return check();
};
