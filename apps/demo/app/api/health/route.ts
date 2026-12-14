import { sql } from "kysely";

import { getServer } from "@/lib/server";

export const dynamic = "force-dynamic";

export const GET = async (): Promise<Response> => {
	try {
		const { db } = await getServer();
		await sql`select 1`.execute(db);
		return Response.json({ status: "ok" });
	} catch (error) {
		console.error("Healthcheck failed", error);
		return Response.json({ status: "error" }, { status: 503 });
	}
};
