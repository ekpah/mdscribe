import "server-only";
import { RouterHTTPClient } from "tinfoil";

/** Tinfoil's public endpoint; router discovery reaches it without a proxy. */
const TINFOIL_INFERENCE_HOST = "inference.tinfoil.sh";

interface TinfoilRoute {
	/** The attested client; it verifies the router again when needed. */
	client: RouterHTTPClient;
	/** The OpenAI-compatible API base URL on that client. */
	apiBaseUrl: string;
	/** The API path under the client's base URL, for `OpenAIClient`. */
	apiPath: string;
}

const routeCache = new Map<string, Promise<TinfoilRoute>>();

const createTinfoilRoute = async (baseUrl: string | null): Promise<TinfoilRoute> => {
	// Tinfoil's own endpoint, or none, is the verified router. Any other base URL
	// is an EHBP proxy that already includes the API path, as in tinfoil 1.
	const isProxy = baseUrl !== null && new URL(baseUrl).hostname !== TINFOIL_INFERENCE_HOST;
	const client = await RouterHTTPClient.create(
		isProxy ? { transport: { kind: "ehbp", proxyURL: baseUrl } } : {},
	);
	const apiPath = isProxy ? "/" : "/v1/";
	return { apiBaseUrl: new URL(apiPath.slice(1), client.baseURL).href, apiPath, client };
};

/**
 * The attested Tinfoil route for a connection's base URL. It does not depend on
 * the API key, so operator and user keys share one verified client per base URL.
 * The router is verified (hardware signature checks plus code provenance) before
 * this resolves; a rejected verification is evicted so the next request retries
 * instead of caching the failure.
 */
export const getTinfoilRoute = (baseUrl: string | null): Promise<TinfoilRoute> => {
	const cacheKey = baseUrl ?? "";
	const cached = routeCache.get(cacheKey);
	if (cached) {
		return cached;
	}

	const created = (async () => {
		try {
			return await createTinfoilRoute(baseUrl);
		} catch (error) {
			routeCache.delete(cacheKey);
			throw error;
		}
	})();
	routeCache.set(cacheKey, created);
	return created;
};
