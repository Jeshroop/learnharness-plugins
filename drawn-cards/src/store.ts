// Where schedules and the review log live: `schedules.json` (rewritten whole,
// atomically) and `reviews.jsonl` (append-only, one line per review, kept in
// full so FSRS can later be tuned to this learner).
import fs from "node:fs";
import path from "node:path";
import type { PointResult } from "./matcher.ts";
import { checkRetention, nextSchedule, type Rating, type SavedCard } from "./schedule.ts";

export interface ReviewExtra { answer: string; results: PointResult[] }

export interface Store {
	schedules(): Record<string, SavedCard>;
	review(cardId: string, rating: Rating, now: Date, extra: ReviewExtra): SavedCard;
	/** Due reviews (earliest first), then never-reviewed ids in the order given. */
	due(cardIds: string[], now: Date): string[];
	setRetention(value: number): void;
}

export function openStore(dir: string): Store {
	fs.mkdirSync(dir, { recursive: true });
	const schedulesFile = path.join(dir, "schedules.json");
	const reviewsFile = path.join(dir, "reviews.jsonl");
	let retention = 0.9;
	let saved: Record<string, SavedCard> = {};
	try { saved = JSON.parse(fs.readFileSync(schedulesFile, "utf8")) as Record<string, SavedCard>; }
	catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }

	const write = () => {
		const temp = `${schedulesFile}.${process.pid}.tmp`;
		fs.writeFileSync(temp, JSON.stringify(saved, null, "\t"));
		fs.renameSync(temp, schedulesFile);
	};

	return {
		schedules: () => structuredClone(saved),
		review(cardId, rating, now, extra) {
			const before = saved[cardId] ?? null;
			const after = nextSchedule(before ?? undefined, rating, now, retention);
			saved[cardId] = after;
			write();
			fs.appendFileSync(reviewsFile, JSON.stringify({ cardId, rating, at: now.toISOString(), answer: extra.answer, results: extra.results, before, after }) + "\n");
			return structuredClone(after);
		},
		due(cardIds, now) {
			const reviews = cardIds.filter(id => saved[id] && new Date(saved[id]!.due) <= now)
				.sort((a, b) => new Date(saved[a]!.due).getTime() - new Date(saved[b]!.due).getTime());
			return [...reviews, ...cardIds.filter(id => !saved[id])];
		},
		setRetention(value) { retention = checkRetention(value); },
	};
}
