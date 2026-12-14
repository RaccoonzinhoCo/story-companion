import { requestUrl } from "obsidian";
import { arr, obj, parseJsonLoose, str } from "./text";

export interface AiSettings {
	apiKey: string;
	baseUrl: string;
	model: string;
}

class BadReply extends Error {}
/** A hiccup that is worth trying again: no connection, a timeout, too many requests, a server error. */
class Transient extends Error {}

export interface Usage { requests: number; promptTokens: number; completionTokens: number; cacheHitTokens?: number; }

/** A small OpenAI-compatible chat client (DeepSeek by default). Uses Obsidian's requestUrl so it works on mobile too. */
export class AiClient {
	/** The last raw reply, for troubleshooting (not saved anywhere). */
	lastReply = "";
	constructor(private settings: () => AiSettings, private onUsage: (u: Usage) => void) {}

	get ready(): boolean { return !!this.settings().apiKey.trim(); }

	/** Ask for a JSON reply. A reply that can't be read (it happens now and then) is retried up to twice. */
	async json<T = unknown>(system: string, user: string, opts: { maxTokens?: number; temperature?: number; patient?: boolean } = {}): Promise<T> {
		// patient = a long job (a chapter): wait out a bad connection or a busy server instead of giving up
		for (let attempt = 1; ; attempt++) {
			try {
				return await this.once<T>(system, user, opts);
			} catch (e) {
				const retry = e instanceof BadReply ? attempt < 3 : e instanceof Transient && !!opts.patient && attempt < 6;
				if (!retry) throw e;
				console.warn(`Story Companion: ${(e as Error).message} (attempt ${attempt}), retrying`);
				if (e instanceof Transient) await new Promise((r) => window.setTimeout(r, 5000 * attempt * attempt));
			}
		}
	}

	private async once<T>(system: string, user: string, opts: { maxTokens?: number; temperature?: number; patient?: boolean }): Promise<T> {
		const s = this.settings();
		if (!s.apiKey.trim()) throw new Error("Add your DeepSeek API key in Settings → Story Companion first.");
		const url = s.baseUrl.replace(/\/+$/, "") + "/chat/completions";
		const body: Record<string, unknown> = {
			model: s.model,
			messages: [{ role: "system", content: system }, { role: "user", content: user }],
			max_tokens: opts.maxTokens ?? 4000,
			temperature: opts.temperature ?? 0.3,
			response_format: { type: "json_object" },
		};
		if (/deepseek-v4/i.test(s.model)) body.thinking = { type: "disabled" };

		let res;
		try {
			res = await Promise.race([
				requestUrl({
					url, method: "POST", throw: false,
					contentType: "application/json",
					headers: { Authorization: `Bearer ${s.apiKey.trim()}` },
					body: JSON.stringify(body),
				}),
				new Promise<never>((_, rej) => window.setTimeout(() => rej(new Error("timeout")), opts.patient ? 360000 : 120000)),
			]);
		} catch (e) {
			throw new Transient((e as Error).message === "timeout" ? "DeepSeek took too long to answer. Please try again." : "Couldn't reach DeepSeek. Check your internet connection.");
		}
		if (res.status === 429 || res.status >= 500) throw new Transient(res.status === 429 ? "Too many requests right now. Wait a moment and try again." : `DeepSeek is busy (error ${res.status}). Please try again.`);
		if (res.status !== 200) {
			const msg: Record<number, string> = {
				401: "DeepSeek rejected the API key. Check it in Settings → Story Companion.",
				402: "Your DeepSeek account is out of balance. Top it up at platform.deepseek.com.",
				429: "Too many requests right now. Wait a moment and try again.",
			};
			let detail = "";
			try { detail = str(obj(obj(res.json as unknown).error).message); } catch { /* not JSON */ }
			throw new Error(msg[res.status] ?? `DeepSeek returned an error (${res.status}). ${detail}`.trim());
		}
		const data = obj(res.json as unknown);
		const u = obj(data.usage);
		if (data.usage) this.onUsage({ requests: 1, promptTokens: Number(u.prompt_tokens) || 0, completionTokens: Number(u.completion_tokens) || 0, cacheHitTokens: Number(u.prompt_cache_hit_tokens) || 0 });
		const choice = obj(arr(data.choices)[0]);
		const content = str(obj(choice.message).content);
		this.lastReply = content;
		if (choice.finish_reason === "length")
			throw new Error("The reply was too long and got cut off. Try a shorter passage or chapter.");
		try {
			return parseJsonLoose(content) as T;
		} catch {
			throw new BadReply("The AI's reply wasn't in the expected format. Please try again.");
		}
	}
}
