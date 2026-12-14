// Set up the database, migrations and the first admin before the server takes
// requests. A missing secret or a broken mdscribe.json ends the process, because
// Next.js would only log the error and keep serving failing pages.
export const register = async () => {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		const { getServer } = await import("./lib/server");
		try {
			await getServer();
		} catch (error) {
			console.error(`MDScribe cannot start.\n${(error as Error).message}`);
			process.exit(1);
		}
	}
};
