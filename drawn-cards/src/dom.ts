export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function button(label: string, onClick: () => void | Promise<void>, className = "dc-button"): HTMLButtonElement {
	const node = el("button", className, label);
	node.type = "button";
	node.addEventListener("click", () => { void onClick(); });
	return node;
}

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
