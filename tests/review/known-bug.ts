import { it } from "vitest";

/**
 * Issue #6 regression tests assert the corrected behavior. They fail on main
 * until the corresponding finding is fixed. Change this helper to `it.fails`
 * if the reproduction suite needs to stay green while the bugs are open.
 */
export const knownBug = Object.assign(
	(name: string, fn: () => void | Promise<void>): void => {
		it(name, fn);
	},
	{
		skipIf(
			condition: boolean,
			name: string,
			fn: () => void | Promise<void>,
		): void {
			(condition ? it.skip : it)(name, fn);
		},
	},
);
