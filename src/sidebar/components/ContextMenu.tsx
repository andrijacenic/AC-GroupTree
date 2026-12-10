import {
	For,
	Show,
	createSignal,
	onCleanup,
	onMount,
	type JSX,
} from "solid-js";
import { Portal } from "solid-js/web";

export interface ContextMenuItem {
	id: string;
	label: string;
	icon: (props: { size?: number }) => JSX.Element;
	run: () => void;
	danger?: boolean;
	separatorBefore?: boolean;
}

interface ContextMenuProps {
	label: string;
	x: number;
	y: number;
	items: ContextMenuItem[];
	onClose: () => void;
}

export default function ContextMenu(props: ContextMenuProps) {
	let menu: HTMLDivElement | undefined;
	const [position, setPosition] = createSignal({
		left: props.x,
		top: props.y,
	});

	function close(): void {
		props.onClose();
	}

	function run(item: ContextMenuItem): void {
		close();
		item.run();
	}

	function focusItem(index: number): void {
		const buttons = [
			...(menu?.querySelectorAll<HTMLButtonElement>(
				".tn-context-menu-item",
			) ?? []),
		];
		if (buttons.length === 0) return;
		const next = (index + buttons.length) % buttons.length;
		buttons[next]?.focus();
	}

	function handleKeyDown(event: KeyboardEvent): void {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			const buttons = [
				...(menu?.querySelectorAll<HTMLButtonElement>(
					".tn-context-menu-item",
				) ?? []),
			];
			focusItem(
				buttons.indexOf(document.activeElement as HTMLButtonElement) +
					1,
			);
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			const buttons = [
				...(menu?.querySelectorAll<HTMLButtonElement>(
					".tn-context-menu-item",
				) ?? []),
			];
			focusItem(
				buttons.indexOf(document.activeElement as HTMLButtonElement) -
					1,
			);
			return;
		}
		if (event.key === "Home") {
			event.preventDefault();
			focusItem(0);
			return;
		}
		if (event.key === "End") {
			event.preventDefault();
			const buttons = menu?.querySelectorAll<HTMLButtonElement>(
				".tn-context-menu-item",
			);
			focusItem((buttons?.length ?? 1) - 1);
			return;
		}
		if (event.key === "Tab") {
			event.preventDefault();
			const buttons = [
				...(menu?.querySelectorAll<HTMLButtonElement>(
					".tn-context-menu-item",
				) ?? []),
			];
			if (buttons.length === 0) return;
			const current = buttons.indexOf(
				document.activeElement as HTMLButtonElement,
			);
			const index =
				current === -1
					? event.shiftKey
						? buttons.length - 1
						: 0
					: (current + (event.shiftKey ? -1 : 1) + buttons.length) %
						buttons.length;
			buttons[index]?.focus();
		}
	}

	onMount(() => {
		const rect = menu?.getBoundingClientRect();
		if (rect) {
			setPosition({
				left: Math.max(
					8,
					Math.min(props.x, window.innerWidth - rect.width - 8),
				),
				top: Math.max(
					8,
					Math.min(props.y, window.innerHeight - rect.height - 8),
				),
			});
		}
		focusItem(0);
		const handlePointerDown = (event: PointerEvent): void => {
			if (!menu?.contains(event.target as Node)) close();
		};
		const handleEscape = (event: KeyboardEvent): void => {
			if (event.key !== "Escape") return;
			event.preventDefault();
			event.stopPropagation();
			close();
		};
		document.addEventListener("pointerdown", handlePointerDown, true);
		document.addEventListener("keydown", handleEscape, true);
		onCleanup(() => {
			document.removeEventListener(
				"pointerdown",
				handlePointerDown,
				true,
			);
			document.removeEventListener("keydown", handleEscape, true);
		});
	});

	return (
		<Portal>
			<div
				ref={(element) => {
					menu = element;
				}}
				class="tn-context-menu"
				role="menu"
				aria-label={props.label}
				style={`left:${position().left}px;top:${position().top}px`}
				onKeyDown={handleKeyDown}
				onContextMenu={(event) => event.preventDefault()}
			>
				<For each={props.items}>
					{(item) => (
						<>
							<Show when={item.separatorBefore}>
								<div
									class="tn-menu-separator"
									role="separator"
								/>
							</Show>
							<button
								type="button"
								class="tn-context-menu-item"
								classList={{ "tn-danger": item.danger }}
								role="menuitem"
								onClick={() => run(item)}
							>
								<span class="tn-menu-icon" aria-hidden="true">
									{item.icon({ size: 14 })}
								</span>
								<span>{item.label}</span>
							</button>
						</>
					)}
				</For>
			</div>
		</Portal>
	);
}
