import { afterEach, describe, expect, test } from "bun:test";

import { openLiveStream } from "@/plugins/audio/live";

const originalWebSocket = globalThis.WebSocket;

/** A socket the test drives: it records what the client sends and emits server events. */
class ScriptedSocket {
	static last: ScriptedSocket | null = null;
	readonly protocols?: string[];
	readonly sent: unknown[] = [];
	private readonly listeners = new Map<string, ((event: unknown) => void)[]>();
	constructor(_url: string, protocols?: string[]) {
		this.protocols = protocols;
		ScriptedSocket.last = this;
		queueMicrotask(() => this.emit("open", {}));
	}
	addEventListener(type: string, listener: (event: unknown) => void) {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
	}
	close() {
		this.listeners.clear();
	}
	send(data: unknown) {
		this.sent.push(typeof data === "string" ? JSON.parse(data) : data);
	}
	emit(type: string, event: unknown) {
		for (const listener of this.listeners.get(type) ?? []) {
			listener(event);
		}
	}
	reply(message: Record<string, unknown>) {
		this.emit("message", { data: JSON.stringify(message) });
	}
}

afterEach(() => {
	globalThis.WebSocket = originalWebSocket;
});

describe("live transcription streams", () => {
	test("Mistral gets PCM only after its session is configured and returns the final text", async () => {
		globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket;
		const texts: string[] = [];
		const stream = openLiveStream(
			{ protocol: "mistral", token: "rt_token", websocketUrl: "wss://api.mistral.ai/v1/x" },
			{ onText: (text) => texts.push(text) },
		);
		// Audio captured while the connection is still being set up.
		stream.send(new Uint8Array([1, 2, 3, 4]));
		await Promise.resolve();
		const socket = ScriptedSocket.last;
		expect(socket?.protocols).toEqual(["realtime", "rt_token"]);
		expect(socket?.sent).toEqual([]);

		socket?.reply({ type: "session.created" });
		stream.send(new Uint8Array([5, 6]));
		expect(socket?.sent).toEqual([
			{
				session: { audio_format: { encoding: "pcm_s16le", sample_rate: 16_000 } },
				type: "session.update",
			},
			{ audio: btoa(String.fromCodePoint(1, 2, 3, 4)), type: "input_audio.append" },
			{ audio: btoa(String.fromCodePoint(5, 6)), type: "input_audio.append" },
		]);

		socket?.reply({ text: "Ich rauche", type: "transcription.text.delta" });
		socket?.reply({ text: " seit 20 Jahren.", type: "transcription.text.delta" });
		expect(texts).toEqual(["Ich rauche", "Ich rauche seit 20 Jahren."]);

		const result = stream.finish(5000);
		expect(socket?.sent.slice(-2)).toEqual([
			{ type: "input_audio.flush" },
			{ type: "input_audio.end" },
		]);
		// Audio after the end is dropped.
		stream.send(new Uint8Array([7]));
		socket?.reply({
			segments: [{ end: 2.4, start: 0.2, text: "Ich rauche seit 20 Jahren." }],
			text: "Ich rauche seit 20 Jahren.",
			type: "transcription.done",
		});
		expect(await result).toEqual({
			transcription: {
				language: "de",
				segments: [{ end: 2.4, start: 0.2, text: "Ich rauche seit 20 Jahren." }],
				text: "Ich rauche seit 20 Jahren.",
			},
		});
		expect(socket?.sent).toHaveLength(5);
	});

	test("a provider error fails the stream without passing its details on", async () => {
		globalThis.WebSocket = ScriptedSocket as unknown as typeof WebSocket;
		const stream = openLiveStream({
			protocol: "mistral",
			token: "rt_token",
			websocketUrl: "wss://api.mistral.ai/v1/x",
		});
		await Promise.resolve();
		ScriptedSocket.last?.reply({ type: "session.created" });
		ScriptedSocket.last?.reply({ error: { message: "Patient Müller" }, type: "error" });
		const failure = await stream.finish(5000).catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(Error);
		expect((failure as Error).message).toBe("Mistral-Transkription fehlgeschlagen (error).");
	});
});
