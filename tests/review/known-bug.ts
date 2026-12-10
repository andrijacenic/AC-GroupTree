import { it } from "vitest";

/**
 * Issue #6 regression tests assert the corrected behavior. They fail on main
 * until the corresponding finding is fixed. Change this helper to `it.fails`
 * if the reproduction suite needs to stay green while the bugs are open.
 */
export function knownBug(name: string, fn: () => void | Promise<void>): void {
	it(name, fn);
}
