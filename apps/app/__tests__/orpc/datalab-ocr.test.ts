import { expect, test } from "bun:test";

import { call } from "@orpc/server";
import { aiModel, eq } from "@repo/database";
import sharp from "sharp";

import { ADMIN_EMAIL, createTestContext, createTestUser, startTestServer } from "@/__tests__/setup";
import { collectPassages } from "@/features/citation-engine/passages";
import { matchOcrQuote } from "@/lib/citations/ocr-quote-matcher";
import { providersHandler } from "@/orpc/admin/providers";
import { extractOcrDocument } from "@/orpc/scribe/ocr";
import { resolveOcrSelection } from "@/orpc/scribe/providers";

const pageInfo = { bbox: [0, 0, 612, 792] };
const block = (page: number, block_type: string, markdown: string, bbox: number[]) => ({
	bbox,
	block_type,
	html: "<p>ignored</p>",
	markdown,
	page,
});
const completed = {
	chunks: {
		blocks: [
			block(0, "Text", "RR 120/80 <NWG", [10, 20, 110, 40]),
			block(
				0,
				"Table",
				"| Wert | Ergebnis |\n|------|----------|\n| Hb | <b>12,1</b> H |",
				[10, 50, 300, 90],
			),
			// Lists arrive as one group block with its own Markdown.
			block(0, "ListGroup", "- Metformin prüfen\n- NSAR *meiden*", [10, 100, 300, 140]),
			// Outside the page: dropped without losing text.
			block(0, "Text", "Rand", [10, 700, 700, 720]),
			block(1, "Text", "Seite 2", [10, 20, 110, 40]),
		],
		page_info: { "0": pageInfo, "1": pageInfo },
	},
	page_count: 2,
	status: "complete",
	success: true,
};

test("Datalab provider checks the key, polls convert, keeps page text and maps block boxes", async () => {
	const dbServer = await startTestServer("datalab-ocr");
	const requests: {
		form?: Record<string, string>;
		key: string | null;
		method: string;
		path: string;
	}[] = [];
	let result: Record<string, unknown> = completed;
	let polls = 0;
	const server = Bun.serve({
		async fetch(request) {
			const { pathname } = new URL(request.url);
			const entry: (typeof requests)[number] = {
				key: request.headers.get("x-api-key"),
				method: request.method,
				path: pathname,
			};
			requests.push(entry);
			if (pathname === "/api/v1/user_health") {
				return Response.json(
					{ status: "ok" },
					{ status: entry.key === "synthetic-key" ? 200 : 401 },
				);
			}
			if (pathname === "/api/v1/convert") {
				const form = await request.formData();
				entry.form = Object.fromEntries(
					[...form].map(([name, value]) => [name, typeof value === "string" ? value : value.type]),
				);
				return Response.json({
					request_check_url: "https://evil.example/x",
					request_id: "req-1",
					success: true,
				});
			}
			if (pathname === "/api/v1/convert/req-1") {
				polls += 1;
				return Response.json(polls === 1 ? { status: "processing" } : result);
			}
			if (pathname === "/signed/result") {
				return Response.json(completed);
			}
			return Response.json({}, { status: 200 });
		},
		hostname: "127.0.0.1",
		port: 0,
	});
	const base = `${server.url.origin}/api/v1`;
	try {
		const { session, user } = await createTestUser(dbServer.db, { email: ADMIN_EMAIL });
		const context = createTestContext({ db: dbServer.db, session });
		await expect(
			call(
				providersHandler.connections.create,
				{ apiKey: "wrong", baseUrl: base, name: "Datalab", protocol: "datalab-ocr" },
				{ context },
			),
		).rejects.toThrow("HTTP 401");
		const created = await call(
			providersHandler.connections.create,
			{ apiKey: "synthetic-key", baseUrl: `${base}/`, name: "Datalab", protocol: "datalab-ocr" },
			{ context },
		);
		expect(requests.filter(({ path }) => path === "/api/v1/convert")).toHaveLength(0);
		const [model] = await dbServer.db
			.select()
			.from(aiModel)
			.where(eq(aiModel.providerId, created.id));
		expect(model).toMatchObject({ kind: "ocr", modelId: "datalab-balanced" });
		await call(
			providersHandler.defaults.set,
			{ defaultType: "file-image", modelId: model.id },
			{ context },
		);
		const selection = await resolveOcrSelection(dbServer.db, user.id);
		const input = {
			data: Buffer.from("%PDF-synthetic"),
			mimeType: "application/pdf",
			modelSelection: selection,
			userId: user.id,
		};

		const ocr = await extractOcrDocument(input);
		expect(requests.find(({ path }) => path === "/api/v1/convert")).toMatchObject({
			form: {
				exact_transcription: "true",
				file: "application/pdf",
				include_markdown_in_chunks: "true",
				output_format: "chunks",
			},
			key: "synthetic-key",
		});
		expect(ocr.text).toBe(
			[
				"RR 120/80 <NWG",
				"| Wert | Ergebnis |\n|------|----------|\n| Hb | <b>12,1</b> H |",
				"- Metformin prüfen\n- NSAR *meiden*",
				"Rand\n\f\nSeite 2",
			].join("\n\n"),
		);
		expect(ocr.usage).toEqual({ pages: 2 });
		expect(ocr.pages).toEqual([
			{
				blocks: [
					{ bbox: { height: 20, width: 100, x: 10, y: 20 }, text: "RR 120/80 <NWG", type: "Text" },
					{
						bbox: { height: 40, width: 290, x: 10, y: 50 },
						text: "Wert Ergebnis Hb <b>12,1</b> H",
						type: "Table",
					},
					{
						bbox: { height: 40, width: 290, x: 10, y: 100 },
						text: "Metformin prüfen NSAR meiden",
						type: "ListGroup",
					},
				],
				height: 792,
				pageNumber: 1,
				width: 612,
			},
			{
				blocks: [{ bbox: { height: 20, width: 100, x: 10, y: 20 }, text: "Seite 2", type: "Text" }],
				height: 792,
				pageNumber: 2,
				width: 612,
			},
		]);
		// Every passage citations quote from the page text finds its box.
		const quotes = collectPassages([{ source: "file:x", text: ocr.text }]).map(
			({ quote }) => quote,
		);
		expect(quotes.filter((quote) => !matchOcrQuote(ocr, quote))).toEqual(["Rand"]);
		// The provider-supplied check URL is ignored, and the result is deleted afterwards.
		await Bun.sleep(50);
		expect(
			requests.some(({ method, path }) => method === "DELETE" && path === "/api/v1/results/req-1"),
		).toBe(true);

		// Images are sent upright as JPEG; boxes come back in the EXIF-corrected pixel frame.
		const photo = await sharp({
			create: { background: "white", channels: 3, height: 100, width: 200 },
		})
			.jpeg()
			.withMetadata({ orientation: 6 })
			.toBuffer();
		polls = 0;
		const image = await extractOcrDocument({ ...input, data: photo, mimeType: "image/jpeg" });
		expect(requests.findLast(({ path }) => path === "/api/v1/convert")?.form?.file).toBe(
			"image/jpeg",
		);
		expect(image.pages?.[0]).toMatchObject({ height: 200, width: 100 });
		const scaled = image.pages?.[0].blocks[0].bbox;
		expect(scaled?.x).toBeCloseTo((10 * 100) / 612);
		expect(scaled?.y).toBeCloseTo((20 * 200) / 792);
		expect(scaled?.width).toBeCloseTo((100 * 100) / 612);
		expect(scaled?.height).toBeCloseTo((20 * 200) / 792);

		// EU results arrive behind a signed URL; it is plain HTTP here, so it is refused.
		polls = 0;
		result = {
			result_url: `${server.url.origin}/signed/result`,
			status: "complete",
			success: true,
		};
		await expect(extractOcrDocument(input)).rejects.toThrow(/^Invalid Datalab OCR response$/);

		polls = 0;
		result = { error: "PRIVATE DOCUMENT CONTENT", status: "complete", success: false };
		await expect(extractOcrDocument(input)).rejects.toThrow(/^Datalab OCR failed$/);

		polls = 0;
		result = { ...completed, page_count: 3 };
		await expect(extractOcrDocument(input)).rejects.toThrow(/^Incomplete Datalab OCR response$/);

		polls = 0;
		result = { ...completed, metadata: { failed_pages: [1] } };
		await expect(extractOcrDocument(input)).rejects.toThrow(/^Incomplete Datalab OCR response$/);
	} finally {
		server.stop(true);
		await dbServer.close();
	}
}, 30_000);
