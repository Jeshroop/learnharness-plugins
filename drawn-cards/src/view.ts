// The Cards view: what's due, cards still being drawn, and the review loop —
// say it aloud, then see your drawing and the mark points, then rate.
import type { PluginFrontendContext } from "learnharness-plugin-api";
import { pcmToBase64, startRecording, type Recording } from "./audio.ts";
import { button, el, message } from "./dom.ts";

interface ListItem { id: string; prompt: string; file: string; status: "drawing" | "ready"; due: string | null }
interface NextCard { card?: { id: string; prompt: string; points: string[] }; done?: true }
interface Answer { answer: string; results: { point: string; hit: string | null }[]; suggestion: number; png: string | null; pngMissing: boolean; error?: string }

const RATINGS = ["Again", "Hard", "Good", "Easy"] as const;

function when(due: string | null): string {
	if (!due) return "new";
	const ms = new Date(due).getTime() - Date.now();
	if (ms <= 0) return "due now";
	const hours = ms / 3_600_000;
	return hours < 24 ? `in ${Math.max(1, Math.round(hours))} h` : `in ${Math.round(hours / 24)} d`;
}

export function mountCardsView(ctx: PluginFrontendContext, container: HTMLElement, signal: AbortSignal): () => void {
	const root = el("div", "dc-view");
	container.append(root);
	let recording: Recording | null = null;
	let keyHandler: ((event: KeyboardEvent) => void) | null = null;
	const setKeys = (handler: ((event: KeyboardEvent) => void) | null) => {
		if (keyHandler) window.removeEventListener("keydown", keyHandler);
		keyHandler = handler;
		if (handler) window.addEventListener("keydown", handler);
	};
	const fail = (error: unknown) => { root.replaceChildren(el("p", "dc-error", message(error)), button("Back", home)); };

	async function home(): Promise<void> {
		setKeys(null);
		let data: { cards: ListItem[]; dueCount: number };
		try { data = await ctx.call("cards.list"); } catch (error) { root.replaceChildren(el("h2", "dc-title", "Cards"), el("p", "dc-error", message(error)), button("Settings", () => ctx.app.openSettings())); return; }
		if (signal.aborted) return;
		const review = button(data.dueCount ? `Review ${data.dueCount} due` : "Nothing due", review_, "dc-button dc-primary dc-big");
		review.disabled = !data.dueCount;
		const drawing = data.cards.filter(c => c.status === "drawing");
		const ready = data.cards.filter(c => c.status === "ready");
		root.replaceChildren(
			el("h2", "dc-title", "Cards"),
			review,
			...(drawing.length ? [el("h3", "dc-heading", "Still to draw"), ...drawing.map(card => {
				const row = el("div", "dc-row");
				row.append(el("span", "dc-row-text", card.prompt),
					button("Open", async () => { try { await ctx.call("cards.open", { id: card.id }); } catch (error) { fail(error); } }),
					button("Done", async () => { try { await ctx.call("cards.done", { id: card.id }); await home(); } catch (error) { fail(error); } }));
				return row;
			})] : []),
			el("h3", "dc-heading", `Your cards (${ready.length})`),
			...(ready.length ? ready.map(card => {
				const row = el("div", "dc-row");
				row.append(el("span", "dc-row-text", card.prompt), el("span", "dc-muted", when(card.due)));
				return row;
			}) : [el("p", "dc-muted", "None yet. When the tutor proposes a card, draw it in Obsidian and press Done.")]),
		);
	}

	async function review_(): Promise<void> {
		let next: NextCard;
		try { next = await ctx.call("cards.next"); } catch (error) { fail(error); return; }
		if (signal.aborted) return;
		if (!next.card) { root.replaceChildren(el("h2", "dc-title", "Session done"), el("p", "dc-muted", "Every due card has been recalled once. They'll come back when you're about to forget them."), button("Back", home)); return; }
		const card = next.card;
		const status = el("div", "dc-status");
		const typedBox = el("div", "dc-typed");
		const speak = button("● Speak", async () => {
			if (!recording) {
				try { recording = await startRecording(); speak.textContent = "■ Stop"; speak.classList.add("dc-recording"); status.textContent = "Listening…"; }
				catch (error) { status.textContent = `Microphone unavailable: ${message(error)}`; showTyped(); }
				return;
			}
			const take = recording;
			recording = null;
			speak.textContent = "● Speak";
			speak.classList.remove("dc-recording");
			status.textContent = "Transcribing…";
			try { await reveal(card, await ctx.call<Answer>("cards.answer", { id: card.id, pcmBase64: pcmToBase64(await take.stop()) }), status, showTyped); }
			catch (error) { status.textContent = message(error); showTyped(); }
		}, "dc-button dc-primary dc-big");
		const showTyped = () => {
			if (typedBox.childElementCount) return;
			const input = el("textarea", "dc-input");
			input.placeholder = "Type your answer (Ctrl+Enter)";
			const submit = async () => {
				try { await reveal(card, await ctx.call<Answer>("cards.answer", { id: card.id, typed: input.value }), status, showTyped); }
				catch (error) { status.textContent = message(error); }
			};
			input.addEventListener("keydown", event => { if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void submit(); } });
			typedBox.append(input, button("Check", submit));
			input.focus();
		};
		setKeys(null);
		root.replaceChildren(el("div", "dc-kicker", "Say it aloud"), el("div", "dc-prompt dc-prompt-big", card.prompt), el("div", "dc-actions"), typedBox, status);
		root.querySelector(".dc-actions")!.append(speak, button("Type instead", showTyped));
	}

	async function reveal(card: { id: string; prompt: string }, answer: Answer, status: HTMLElement, showTyped: () => void): Promise<void> {
		if (signal.aborted) return;
		if (answer.error) { status.textContent = `${answer.error} You can type your answer instead.`; showTyped(); return; }
		const drawing = answer.png ? Object.assign(el("img", "dc-drawing"), { src: answer.png, alt: "Your drawing" }) : el("p", "dc-muted", "Your drawing hasn't been exported yet — open the card in Obsidian and save it once.");
		const points = el("div", "dc-points");
		for (const r of answer.results) {
			const line = el("div", r.hit ? "dc-hit" : "dc-miss", `${r.hit ? "✓" : "✗"} ${r.point}`);
			points.append(line);
		}
		const rate = async (rating: number) => {
			try { await ctx.call("cards.rate", { id: card.id, rating }); await review_(); } catch (error) { fail(error); }
		};
		const ratings = el("div", "dc-ratings");
		RATINGS.forEach((label, index) => ratings.append(button(`${index + 1} ${label}`, () => rate(index + 1), index + 1 === answer.suggestion ? "dc-button dc-primary" : "dc-button")));
		root.replaceChildren(
			el("div", "dc-prompt", card.prompt),
			el("div", "dc-kicker", "You said"),
			el("p", "dc-said", answer.answer || "(nothing heard)"),
			drawing,
			el("div", "dc-kicker", "Mark points"),
			points,
			el("div", "dc-muted", "The highlighted rating is a suggestion; you decide."),
			ratings,
		);
		setKeys(event => {
			const n = Number(event.key);
			if (n >= 1 && n <= 4 && !(event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); void rate(n); }
		});
	}

	void home();
	return () => { setKeys(null); recording?.cancel(); recording = null; };
}
