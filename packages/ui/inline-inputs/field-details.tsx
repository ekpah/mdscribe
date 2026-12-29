"use client";

/* oxlint-disable eslint/no-nested-ternary */

import { cn } from "@repo/design-system/lib/utils";
import { Bot, Database, FileSearch, Pencil } from "lucide-react";
import { useMarkdocInteraction, useVariableState } from "markdoc-md/react";
import type { VariableState, VariableValue } from "markdoc-md/react";

import { formatValue } from "./shared";

const ORIGIN_LABELS: Record<
	NonNullable<VariableState["origin"]>,
	{ className: string; icon: typeof Bot; label: string }
> = {
	ai: { className: "text-solarized-orange", icon: Bot, label: "KI-Erkennung" },
	manual: { className: "text-solarized-green", icon: Pencil, label: "Manuell bearbeitet" },
	source: { className: "text-solarized-blue", icon: Database, label: "Aus Datenquelle" },
};
export const detailButtonClassName =
	"inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** Whether the details offer anything to act on, which makes an info tooltip interactive. */
export const hasFieldActions = (
	state: VariableState | undefined,
	value: VariableValue,
	isCalc = false,
) =>
	Boolean(
		state?.citations?.length ||
		(!isCalc && state?.suggestion && String(value ?? "") !== String(state.suggestion.value)),
	);
/** Origin, citations and differing suggestion of one field; null without any of them. */
const useProvenance = (name: string | undefined, value: VariableValue) => {
	const { onCitationSelect, onVariableChange } = useMarkdocInteraction();
	const state = useVariableState(name);
	if (!onVariableChange || !state || !name) {
		return null;
	}
	const { suggestion } = state;
	return {
		// Drops the value typed by hand, so the suggested one shows.
		accept: () => onVariableChange(name, undefined),
		// Without a host that opens them, citations offer nothing to click.
		citations: (onCitationSelect && state.citations) ?? [],
		onCitationSelect,
		origin: state.origin && ORIGIN_LABELS[state.origin],
		suggestion:
			suggestion && String(value ?? "") !== String(suggestion.value) ? suggestion : undefined,
	};
};
/**
 * Provenance, AI suggestion and sources of one field, as the form inputs show
 * them. Calculations show their AI value and reset in the result section instead.
 */
export const FieldDetails = ({
	isCalc = false,
	name,
	unit,
	value,
}: {
	isCalc?: boolean;
	name?: string;
	unit?: string;
	value: VariableValue;
}) => {
	const provenance = useProvenance(name, value);
	if (!provenance) {
		return null;
	}
	const { accept, citations, onCitationSelect, origin } = provenance;
	const suggestion = isCalc ? undefined : provenance.suggestion;
	if (!origin && !suggestion && citations.length === 0) {
		return null;
	}
	const hasValue = value !== undefined && value !== null && value !== "";
	return (
		<div className="mt-2 space-y-1.5 border-t pt-2 text-xs">
			{origin ? (
				<p className={cn("flex items-center gap-1.5", origin.className)}>
					<origin.icon aria-hidden className="h-3.5 w-3.5" />
					{origin.label}
				</p>
			) : null}
			{suggestion ? (
				<div className="flex items-center gap-1.5 rounded border border-solarized-orange/20 bg-solarized-orange/10 px-1.5 py-1 text-solarized-orange">
					<Bot aria-hidden className="h-3.5 w-3.5 shrink-0" />
					<span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
						Neuer KI-Wert: {formatValue(suggestion.value)}
						{unit ? ` ${unit}` : ""}
					</span>
					{onCitationSelect && suggestion.citations?.length ? (
						<button
							aria-label="Quellen des Vorschlags anzeigen"
							className={detailButtonClassName}
							onClick={() => onCitationSelect(suggestion.citations ?? [])}
							type="button"
						>
							<FileSearch aria-hidden className="h-3.5 w-3.5" />
						</button>
					) : null}
					<button className={detailButtonClassName} onClick={accept} type="button">
						{hasValue ? "Ersetzen" : "Übernehmen"}
					</button>
				</div>
			) : null}
			{citations.length ? (
				<button
					className={cn(detailButtonClassName, "-mx-1.5 w-full items-start text-left")}
					onClick={() => onCitationSelect?.(citations)}
					type="button"
				>
					<FileSearch aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
					<span className="min-w-0">
						{citations.length === 1 ? "Quelle anzeigen" : `${citations.length} Quellen anzeigen`}
						{citations
							.filter((citation) => citation.quote)
							.slice(0, 2)
							.map((citation) => (
								<q
									className="mt-0.5 block text-muted-foreground [overflow-wrap:anywhere]"
									key={`${citation.source}:${citation.quote}`}
								>
									{citation.quote}
								</q>
							))}
					</span>
				</button>
			) : null}
		</div>
	);
};
/**
 * The compact provenance of a field listed inside another tag's details: its
 * source icon, opening its sources, and its AI suggestion when it differs.
 */
export const FieldSourceBadge = ({ name, value }: { name: string; value: VariableValue }) => {
	const provenance = useProvenance(name, value);
	if (!provenance) {
		return null;
	}
	const { accept, citations, onCitationSelect, origin, suggestion } = provenance;
	return (
		<>
			{origin ? (
				citations.length ? (
					<button
						aria-label={`${origin.label} – Quellen anzeigen`}
						className={cn(detailButtonClassName, "px-1", origin.className)}
						onClick={() => onCitationSelect?.(citations)}
						title={`${origin.label} – Quellen anzeigen`}
						type="button"
					>
						<origin.icon aria-hidden className="h-3.5 w-3.5" />
						<FileSearch aria-hidden className="h-3.5 w-3.5" />
					</button>
				) : (
					<span className={cn("inline-flex", origin.className)} title={origin.label}>
						<origin.icon aria-hidden className="h-3.5 w-3.5" />
						<span className="sr-only">{origin.label}</span>
					</span>
				)
			) : null}
			{suggestion ? (
				<button
					className={cn(detailButtonClassName, "px-1 text-solarized-orange")}
					onClick={accept}
					title="Neuen KI-Wert übernehmen"
					type="button"
				>
					<Bot aria-hidden className="h-3.5 w-3.5" />
					{formatValue(suggestion.value)}
				</button>
			) : null}
		</>
	);
};
