// Tick or cross each mark point against what the learner said. A point is
// mark-scheme wording with "/" between accepted alternatives and optional words
// in brackets; an alternative hits when its required words occur in order in
// the answer with at most two other words between neighbours. Meaning in other
// words deliberately does not hit: the swap to the mark-scheme term is the lesson.

export interface PointResult { point: string; hit: string | null }

const MAX_GAP = 2;

function stem(token: string): string {
	if (token.length > 4 && token.endsWith("ies")) return token.slice(0, -3) + "y";
	if (/(sses|xes|ches|shes|uses)$/.test(token)) return token.slice(0, -2);
	if (token.length > 3 && token.endsWith("s") && !/(ss|us|is)$/.test(token)) return token.slice(0, -1);
	return token;
}

/** Lower-cased word tokens; runs of two or more single letters ("M A R") join. */
export function tokens(text: string): string[] {
	const raw = text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
	const out: string[] = [];
	for (let i = 0; i < raw.length;) {
		let j = i;
		while (j < raw.length && /^[a-z]$/.test(raw[j]!)) j++;
		if (j - i >= 2) { out.push(raw.slice(i, j).join("")); i = j; continue; }
		out.push(raw[i]!);
		i++;
	}
	return out.map(stem);
}

function hits(required: string[], answer: string[]): boolean {
	if (!required.length) return false;
	for (let start = 0; start < answer.length; start++) {
		if (answer[start] !== required[0]) continue;
		let at = start;
		let ok = true;
		for (const word of required.slice(1)) {
			let next = -1;
			for (let k = at + 1; k <= Math.min(answer.length - 1, at + 1 + MAX_GAP); k++) {
				if (answer[k] === word) { next = k; break; }
			}
			if (next < 0) { ok = false; break; }
			at = next;
		}
		if (ok) return true;
	}
	return false;
}

export function matchPoints(points: string[], answer: string): PointResult[] {
	const said = tokens(answer);
	return points.map(point => {
		for (const alternative of point.split("/").map(a => a.trim()).filter(Boolean)) {
			if (hits(tokens(alternative.replace(/\([^)]*\)/g, " ")), said)) return { point, hit: alternative };
		}
		return { point, hit: null };
	});
}

/** 3 = Good when every point hit, 2 = Hard when at least half did, else 1 = Again. */
export function suggestRating(results: PointResult[]): 1 | 2 | 3 {
	if (!results.length) return 1;
	const got = results.filter(r => r.hit !== null).length;
	if (got === results.length) return 3;
	return got * 2 >= results.length ? 2 : 1;
}
