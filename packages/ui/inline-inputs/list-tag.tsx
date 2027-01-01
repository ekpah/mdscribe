"use client";

import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@repo/design-system/components/ui/dropdown-menu";
import { cn } from "@repo/design-system/lib/utils";
import { Bot, Plus, X } from "lucide-react";
import {
	components,
	MarkdocInteractionProvider,
	useListTag,
	useMarkdocInteraction,
	useVariableState,
} from "markdoc-md/react";
import type { ListProps, ListValue } from "markdoc-md/react";
import { Fragment, useRef, useState } from "react";
import type { MouseEvent } from "react";

import { detailButtonClassName } from "./field-details";
import { formatValue } from "./shared";

/** The entry tab takes its entry's provenance color; an untouched entry stays yellow. */
const NUMBER_COLORS = {
	ai: "bg-solarized-orange",
	source: "bg-solarized-green",
	manual: "bg-solarized-green",
} as const;

/**
 * A tab over the start of its entry: a lip in the entry's provenance color that
 * grows into a numbered tab on hover, while one of its fields is focused, or with
 * its menu open. It floats
 * over the text, so nothing moves.
 */
const tabClassName = cn(
	"absolute z-10 inline-flex h-[3px] w-3.5 select-none items-center overflow-hidden whitespace-nowrap px-0 font-medium text-[10px] text-transparent tabular-nums leading-3.5",
	"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
	"group-hover/entry:h-3.5 group-hover/entry:w-auto group-hover/entry:px-1 group-hover/entry:text-white",
	// Only a field of the entry, not the tab itself: its menu hands focus back to it on close.
	"group-has-[[data-tag-focus]:focus]/entry:h-3.5 group-has-[[data-tag-focus]:focus]/entry:w-auto group-has-[[data-tag-focus]:focus]/entry:px-1 group-has-[[data-tag-focus]:focus]/entry:text-white",
	"focus-visible:h-3.5 focus-visible:w-auto focus-visible:px-1 focus-visible:text-white",
	"data-popup-open:h-3.5 data-popup-open:w-auto data-popup-open:px-1 data-popup-open:text-white",
);

const addButtonClassName =
	"inline-flex items-center gap-0.5 rounded px-1 align-middle text-muted-foreground text-xs leading-5 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * A list's entries on a tinted band, inside a sentence or around blocks. Each
 * entry starts with a tab, colored by provenance, that shows its number on hover;
 * the tab or a click on the entry's own text opens a menu with delete; the band ends with a button that adds an entry,
 * and with a newer list the AI found, to accept in place of the entries typed by hand.
 */
export const InlineList = (props: ListProps) => {
	const { entries, name, renderEntry, setEntries } = useListTag(props);
	const state = useVariableState(name);
	const origin = state?.origin;
	// A list the AI found after the clinician changed the entries; it counts once accepted.
	const suggested: unknown = state?.suggestion?.value;
	const proposal = Array.isArray(suggested) ? (suggested as ListValue) : undefined;
	const interaction = useMarkdocInteraction();
	// The same field name in two entries is two fields: only the entry touched
	// last highlights the field edited last.
	const [activeEntry, setActiveEntry] = useState<number | null>(null);
	// The entry whose menu is open; its tab or any free spot of the entry opens it.
	const [menuEntry, setMenuEntry] = useState<number | null>(null);
	const tabs = useRef<(HTMLButtonElement | null)[]>([]);
	if (!name || !setEntries) {
		return <components.List {...props} />;
	}
	const label = props.label || "Eintrag";
	const inline = Boolean(props.inline);
	const Wrapper = inline ? "span" : "div";

	const renderNumber = (index: number) => (
		// Not modal: locking the page scroll moves the view on iOS.
		<DropdownMenu
			modal={false}
			onOpenChange={(open) => setMenuEntry(open ? index : null)}
			open={menuEntry === index}
		>
			<DropdownMenuTrigger
				render={
					<button
						aria-label={`${label} ${index + 1}`}
						className={cn(
							tabClassName,
							origin ? NUMBER_COLORS[origin] : "bg-solarized-yellow",
							inline ? "bottom-[calc(100%+3px)] left-0 rounded-t" : "top-2 -left-5 rounded-sm",
						)}
						ref={(tab) => {
							tabs.current[index] = tab;
						}}
						type="button"
					/>
				}
			>
				{index + 1} ⋯
			</DropdownMenuTrigger>
			<DropdownMenuContent
				className="min-w-48"
				// Back to this entry's own tab without scrolling. Safari does not focus a
				// tapped button, so the menu would otherwise return to an earlier field.
				finalFocus={() => {
					tabs.current[index]?.focus({ preventScroll: true });
					return false;
				}}
			>
				<DropdownMenuLabel>
					{label} {index + 1}
				</DropdownMenuLabel>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					onClick={() => setEntries(entries.filter((_item, position) => position !== index))}
				>
					<X aria-hidden className="h-4 w-4" />
					Eintrag löschen
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);

	// A click on the entry's own text, not on one of its tags, opens the entry's menu.
	const openFromEntry = (event: MouseEvent<HTMLElement>, index: number) => {
		const target = event.target as Element;
		if (
			event.currentTarget.contains(target) &&
			!target.closest("[data-markdoc-input], button, input, a, [role=menu]")
		) {
			setMenuEntry(index);
		}
	};

	return (
		<Wrapper
			className={cn(
				"bg-solarized-yellow/10",
				inline
					? "rounded px-0.5 py-0.5 [box-decoration-break:clone] [-webkit-box-decoration-break:clone]"
					: "my-1 block rounded-md py-1 pr-2 pl-7",
			)}
			data-markdoc-list={name}
		>
			{entries.map((_entry, index) => (
				// oxlint-disable-next-line react/no-array-index-key -- Entries have no identity beyond their position.
				<Fragment key={index}>
					{index > 0 ? props.join : null}
					<Wrapper
						className={cn(
							"group/entry relative cursor-pointer",
							!inline && "block [&_p]:my-0 [&_ul]:my-0",
						)}
						// The tab is the keyboard's way to the same menu.
						// oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
						onClick={(event) => openFromEntry(event, index)}
						onFocusCapture={() => setActiveEntry(index)}
						onPointerDownCapture={() => setActiveEntry(index)}
					>
						{renderNumber(index)}
						<MarkdocInteractionProvider
							value={index === activeEntry ? interaction : { ...interaction, activeTagName: null }}
						>
							{renderEntry(index)}
						</MarkdocInteractionProvider>
					</Wrapper>
				</Fragment>
			))}
			<button
				className={cn(addButtonClassName, !inline && "-ml-1")}
				onClick={() => setEntries([...entries, {}])}
				type="button"
			>
				<Plus aria-hidden className="h-3 w-3" />
				{label}
			</button>
			{proposal && interaction.onVariableChange ? (
				<Wrapper
					className={cn(
						"rounded border border-solarized-orange/20 bg-solarized-orange/10 px-1.5 py-1 text-solarized-orange text-xs",
						inline ? "ml-1" : "mt-1 flex items-center gap-1.5",
					)}
				>
					<Bot
						aria-hidden
						className={cn("h-3.5 w-3.5 shrink-0", inline && "mr-1 inline align-text-bottom")}
					/>
					<span className={cn(!inline && "min-w-0 flex-1 [overflow-wrap:anywhere]")}>
						Neue KI-Liste:{" "}
						{proposal.length === 0
							? "keine Einträge"
							: proposal
									.map((entry) =>
										Object.values(entry)
											.filter((value) => value !== undefined && value !== null && value !== "")
											.map((value) => formatValue(value))
											.join(", "),
									)
									.join(" · ")}
					</span>
					<button
						className={cn(detailButtonClassName, inline && "ml-1")}
						// Drops the entries typed by hand, so the AI's list shows.
						onClick={() => interaction.onVariableChange?.(name, undefined)}
						type="button"
					>
						Übernehmen
					</button>
				</Wrapper>
			) : null}
		</Wrapper>
	);
};
