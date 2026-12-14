import { getServer } from "@/lib/server";

export const dynamic = "force-dynamic";

const handle = async (request: Request) => {
	const { auth } = await getServer();
	return auth.handler(request);
};

export { handle as GET, handle as POST };
