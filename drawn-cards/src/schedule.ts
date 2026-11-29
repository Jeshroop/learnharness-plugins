// FSRS (ts-fsrs, default parameters) for the days between sessions, and a
// successive-relearning queue inside one session: a missed card goes back two
// places and stays until it is recalled once.
import { createEmptyCard, fsrs, generatorParameters, type Card, type Grade } from "ts-fsrs";

export type Rating = 1 | 2 | 3 | 4;
/** A card's FSRS state as stored on disk (dates as ISO strings). */
export type SavedCard = Omit<Card, "due" | "last_review"> & { due: string; last_review?: string };

export const RETENTION_MIN = 0.7;
export const RETENTION_MAX = 0.97;

export function checkRetention(value: number): number {
	if (!Number.isFinite(value) || value < RETENTION_MIN || value > RETENTION_MAX) {
		throw new Error(`Desired retention must be between ${RETENTION_MIN} and ${RETENTION_MAX}.`);
	}
	return value;
}

const toCard = (saved: SavedCard): Card => ({ ...saved, due: new Date(saved.due), ...(saved.last_review ? { last_review: new Date(saved.last_review) } : {}) }) as Card;
const toSaved = (card: Card): SavedCard => ({ ...card, due: card.due.toISOString(), ...(card.last_review ? { last_review: card.last_review.toISOString() } : {}) }) as SavedCard;

export function nextSchedule(saved: SavedCard | undefined, rating: Rating, now: Date, retention: number): SavedCard {
	const scheduler = fsrs(generatorParameters({ request_retention: checkRetention(retention), enable_fuzz: false }));
	const card = saved ? toCard(saved) : createEmptyCard(now);
	return toSaved(scheduler.next(card, now, rating as Grade).card);
}

export class Session {
	private queue: string[];
	constructor(ids: string[]) { this.queue = [...ids]; }
	next(): string | null { return this.queue[0] ?? null; }
	answer(id: string, rating: number): void {
		const at = this.queue.indexOf(id);
		if (at < 0) return;
		this.queue.splice(at, 1);
		if (rating === 1) this.queue.splice(Math.min(at + 2, this.queue.length), 0, id);
	}
}
