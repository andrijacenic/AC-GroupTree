export class TreeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = new.target.name;
	}
}

export class NodeNotFoundError extends TreeError {
	constructor(nodeId: string) {
		super(`Node not found: ${nodeId}`);
	}
}

export class CycleError extends TreeError {
	constructor() {
		super("A group cannot be moved into itself or one of its descendants");
	}
}

export class PinnedTabGroupedError extends TreeError {
	constructor() {
		super("Pinned tabs must stay at the root level");
	}
}

export class MaxGroupDepthError extends TreeError {
	constructor(limit: number) {
		super(`Groups cannot be nested deeper than ${limit} levels`);
	}
}

export class InvalidTargetError extends TreeError {
	constructor(message: string) {
		super(message);
	}
}

export class TreeInvariantError extends TreeError {
	constructor(public readonly violations: string[]) {
		super(`Tree invariant violations: ${violations.join("; ")}`);
	}
}

export class PersistenceError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "PersistenceError";
	}
}

export class CommandError extends Error {
	constructor(
		message: string,
		public readonly code = "command_error",
	) {
		super(message);
		this.name = "CommandError";
	}
}
