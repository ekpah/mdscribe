import type { ReactNode } from "react";

/**
 * One titled part of a letter, shown as a card with a header strip. The card is
 * drawn with classes, which copied rich text drops, so a copied letter keeps only
 * the title as a bold line above its text.
 *
 * An aside (`type="aside"`) is a working view beside the letter: a dashed, muted
 * card marked "Arbeitsansicht". Copying drops every `data-markdoc-aside` element.
 * Its content renders like any letter part, inline inputs included.
 */
export const Section = ({
	children,
	id,
	title,
	type,
}: {
	children?: ReactNode;
	id: string;
	title?: string;
	type?: string;
}) => {
	const aside = type === "aside";
	return (
		<section
			className={
				aside
					? "overflow-hidden rounded-md border border-dashed bg-muted/30 text-muted-foreground"
					: "overflow-hidden rounded-md border"
			}
			data-markdoc-aside={aside ? "" : undefined}
			data-markdoc-section=""
			data-section-id={id}
			style={{ margin: "0 0 1.45em" }}
		>
			<div
				className={
					aside
						? "flex items-center gap-2 border-b border-dashed px-3 py-1.5"
						: "border-b bg-muted/40 px-3 py-1.5"
				}
				data-template-line=""
				style={{ fontWeight: 600 }}
			>
				{title?.trim() || id}
				{aside ? (
					<span className="ml-auto rounded-sm border border-dashed px-1.5 font-normal text-xs">
						Arbeitsansicht
					</span>
				) : null}
			</div>
			<div className="px-3 py-2">{children}</div>
		</section>
	);
};

/** Components by render name. */
export default { Section };
