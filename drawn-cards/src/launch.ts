// Start a program detached without ever crashing the host: a missing program
// arrives as an asynchronous "error" event, which would be an uncaught
// exception in the LearnHarness server if nothing listened for it.
import { spawn } from "node:child_process";

export interface ChildLike { unref(): void; on?(event: "error", listener: (error: Error) => void): unknown }
export type SpawnLike = (command: string, args: string[], options: { detached: boolean; stdio: "ignore" }) => ChildLike;

export function launchDetached(command: string, args: string[], spawnFn: SpawnLike = spawn as unknown as SpawnLike, onError: (error: Error) => void = () => {}): void {
	try {
		const child = spawnFn(command, args, { detached: true, stdio: "ignore" });
		child.on?.("error", onError);
		child.unref();
	} catch (error) {
		onError(error as Error);
	}
}
