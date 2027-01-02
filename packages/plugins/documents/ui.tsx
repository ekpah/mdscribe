"use client";

import { Button } from "@repo/design-system/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@repo/design-system/components/ui/dialog";
import { FileDropzone } from "@repo/design-system/components/ui/file-dropzone";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@repo/design-system/components/ui/tabs";
import { cn } from "@repo/design-system/lib/utils";
import {
	Check,
	Eye,
	LoaderCircle,
	Paperclip,
	Redo2,
	RotateCcw,
	ScanText,
	Trash2,
	Undo2,
	X,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import type { ReadDocument } from "./index";

/**
 * The UI part, laid out like the file list of MDScribe's AI Scribe: drop PDFs and
 * photos, `send` each to the plugin on the server, and check the result against the
 * original. Photos wait until the user has turned them upright and started the
 * text recognition, because nothing detects their orientation. The host keeps the
 * entries in the case and sends the read documents along when it fills a letter.
 */

type QuarterTurn = 0 | 90 | 180 | 270;

export interface DocumentEntry {
	error?: string;
	file: File;
	id: string;
	/** The read document, set once the file was read. */
	result?: ReadDocument;
	/** `waiting`: a photo waits to be turned upright and its OCR started. */
	status: "complete" | "error" | "pending" | "waiting";
	/** How far the user turned a photo in the preview, clockwise. */
	viewRotation?: QuarterTurn;
}

interface DocumentsPanelProps {
	disabled?: boolean;
	entries: DocumentEntry[];
	maxFileMegabytes?: number;
	onChange: (update: (entries: DocumentEntry[]) => DocumentEntry[]) => void;
	/** Reads one file with the plugin on the server. */
	send: (file: File) => Promise<ReadDocument>;
}

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/tiff";

/** Turns a photo clockwise, applying its EXIF orientation first, as MDScribe does before OCR. */
const rotateImageFile = async (file: File, turn: QuarterTurn): Promise<File> => {
	const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
	const sideways = turn === 90 || turn === 270;
	const canvas = new OffscreenCanvas(
		sideways ? bitmap.height : bitmap.width,
		sideways ? bitmap.width : bitmap.height,
	);
	const context = canvas.getContext("2d");
	if (!context) {
		bitmap.close();
		throw new Error("Das Bild konnte nicht gedreht werden.");
	}
	context.translate(
		turn === 90 || turn === 180 ? canvas.width : 0,
		turn === 180 || turn === 270 ? canvas.height : 0,
	);
	context.rotate((turn * Math.PI) / 180);
	context.drawImage(bitmap, 0, 0);
	bitmap.close();
	const blob = await canvas.convertToBlob({ quality: 0.92, type: "image/jpeg" });
	return new File([blob], `${file.name.replace(/\.[^.]+$/u, "")}.jpg`, { type: "image/jpeg" });
};

const useObjectUrl = (file: File) => {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		const next = URL.createObjectURL(file);
		setUrl(next);
		return () => URL.revokeObjectURL(next);
	}, [file]);
	return url;
};

/** Natural (EXIF-oriented) size of an image URL. */
const useImageSize = (url: string | null) => {
	const [size, setSize] = useState<{ height: number; url: string; width: number } | null>(null);
	useEffect(() => {
		if (!url) {
			return;
		}
		const image = new window.Image();
		image.addEventListener("load", () => {
			setSize({ height: image.naturalHeight, url, width: image.naturalWidth });
		});
		image.src = url;
	}, [url]);
	return size?.url === url ? size : null;
};

/** SVG transform that turns a w×h box clockwise and moves it back into view. */
const turnTransform = (width: number, height: number, turn: QuarterTurn) =>
	({
		0: undefined,
		180: `translate(${width} ${height}) rotate(180)`,
		270: `translate(0 ${width}) rotate(270)`,
		90: `translate(${height} 0) rotate(90)`,
	})[turn];

const ImagePreview = ({
	entry,
	onRotationChange,
	onStartOcr,
}: {
	entry: DocumentEntry;
	onRotationChange: (turn: QuarterTurn) => void;
	onStartOcr: () => void;
}) => {
	const url = useObjectUrl(entry.file);
	const size = useImageSize(url);
	const turn = entry.viewRotation ?? 0;
	const busy = entry.status === "pending";
	const sideways = turn === 90 || turn === 270;
	const rotate = (delta: 90 | 270) => onRotationChange(((turn + delta) % 360) as QuarterTurn);
	return (
		<div className="flex h-full min-h-96 flex-col">
			<div className="flex flex-wrap items-center gap-2 border-b p-2">
				<Button
					disabled={busy}
					onClick={() => rotate(270)}
					size="sm"
					type="button"
					variant="outline"
				>
					<Undo2 className="h-4 w-4" />
					Links drehen
				</Button>
				<Button
					disabled={busy}
					onClick={() => rotate(90)}
					size="sm"
					type="button"
					variant="outline"
				>
					<Redo2 className="h-4 w-4" />
					Rechts drehen
				</Button>
				{busy ? (
					<span className="flex items-center gap-1 text-muted-foreground text-sm">
						<LoaderCircle className="h-3.5 w-3.5 animate-spin" />
						Texterkennung läuft …
					</span>
				) : null}
				<div className="ml-auto flex min-w-0 max-w-full flex-wrap justify-end gap-2">
					{turn === 0 ? null : (
						<Button
							disabled={busy}
							onClick={() => onRotationChange(0)}
							size="sm"
							type="button"
							variant="ghost"
						>
							Zurücksetzen
						</Button>
					)}
					<Button
						className="h-auto min-h-8 max-w-full whitespace-normal"
						disabled={busy}
						onClick={onStartOcr}
						size="sm"
						type="button"
					>
						{entry.status === "waiting"
							? "Ausrichtung bestätigen und OCR starten"
							: "OCR erneut starten"}
					</Button>
				</div>
			</div>
			{entry.status === "waiting" ? (
				<p className="px-3 py-2 text-muted-foreground text-sm">
					Bitte das Bild vor der OCR manuell korrekt ausrichten. Es gibt keine automatische
					Dreherkennung.
				</p>
			) : null}
			<div className="min-h-0 flex-1 p-2">
				{url && size ? (
					<svg
						className="h-full w-full"
						viewBox={`0 0 ${sideways ? size.height : size.width} ${sideways ? size.width : size.height}`}
					>
						<title>{`Vorschau von ${entry.file.name}`}</title>
						<g transform={turnTransform(size.width, size.height, turn)}>
							<image height={size.height} href={url} width={size.width} />
						</g>
					</svg>
				) : null}
			</div>
		</div>
	);
};

const PdfPreview = ({ file }: { file: File }) => {
	const url = useObjectUrl(file);
	return url ? (
		<object
			aria-label={`Vorschau von ${file.name}`}
			className="h-full min-h-96 w-full"
			data={url}
			type="application/pdf"
		/>
	) : null;
};

/** A table the OCR wrote as HTML, or as Markdown rows between pipes. */
const TABLE = /<table[\s\S]*?<\/table>|(?:^[ \t]*\|.*\|[ \t]*(?:\n|$)){2,}/gmu;
const SEPARATOR_ROW = /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-*:?\s*$/u;

interface TableCell {
	colSpan?: number;
	header: boolean;
	rowSpan?: number;
	text: string;
}

/** Only the cells' text is used, so nothing of the OCR's HTML runs. */
const htmlRows = (html: string): TableCell[][] =>
	[...new DOMParser().parseFromString(html, "text/html").querySelectorAll("tr")].map((row) =>
		[...row.querySelectorAll("th, td")].map((cell) => ({
			colSpan: Number(cell.getAttribute("colspan")) || undefined,
			header: cell.tagName === "TH",
			rowSpan: Number(cell.getAttribute("rowspan")) || undefined,
			text: cell.textContent?.trim() ?? "",
		})),
	);

/** Markdown rows; the row above the `---` separator is the header. */
const markdownRows = (markdown: string): TableCell[][] => {
	const lines = markdown.trim().split("\n");
	const headed = SEPARATOR_ROW.test(lines[1]?.trim() ?? "");
	return lines
		.filter((line) => !SEPARATOR_ROW.test(line.trim()))
		.map((line, index) =>
			line
				.trim()
				.replaceAll(/^\||\|$/gu, "")
				.split("|")
				.map((text) => ({ header: headed && index === 0, text: text.trim() })),
		);
};

const Table = ({ rows }: { rows: TableCell[][] }) => (
	<div className="overflow-x-auto">
		<table className="border-collapse text-xs">
			<tbody>
				{rows.map((row, rowIndex) => (
					<tr key={rowIndex}>
						{row.map(({ colSpan, header, rowSpan, text }, cellIndex) => {
							const Cell = header ? "th" : "td";
							return (
								<Cell
									className={cn(
										"border px-2 py-1 text-left align-top",
										header && "bg-muted font-medium",
									)}
									colSpan={colSpan}
									key={cellIndex}
									rowSpan={rowSpan}
								>
									{text}
								</Cell>
							);
						})}
					</tr>
				))}
			</tbody>
		</table>
	</div>
);

/** A page's text, with the tables the OCR wrote as HTML or Markdown shown as tables. */
const PageText = ({ text }: { text: string }) => {
	if (!text.trim()) {
		return <p className="text-muted-foreground">(leer)</p>;
	}
	const parts: ReactNode[] = [];
	let start = 0;
	for (const match of text.matchAll(TABLE)) {
		const before = text.slice(start, match.index);
		if (before.trim()) {
			parts.push(
				<p className="whitespace-pre-wrap" key={start}>
					{before.trim()}
				</p>,
			);
		}
		const [table] = match;
		parts.push(
			<Table
				key={match.index}
				rows={table.trimStart().startsWith("<") ? htmlRows(table) : markdownRows(table)}
			/>,
		);
		start = match.index + table.length;
	}
	const rest = text.slice(start);
	if (rest.trim()) {
		parts.push(
			<p className="whitespace-pre-wrap" key={start}>
				{rest.trim()}
			</p>,
		);
	}
	return <div className="flex flex-col gap-2">{parts}</div>;
};

const OcrText = ({ entry }: { entry: DocumentEntry }) => {
	if (!entry.result) {
		return (
			<div className="flex h-full min-h-64 items-center justify-center p-6 text-center text-muted-foreground text-sm">
				{entry.status === "pending"
					? "OCR wird ausgeführt …"
					: (entry.error ?? "Kein OCR-Text verfügbar.")}
			</div>
		);
	}
	return (
		<div className="flex flex-col gap-4 text-sm">
			{entry.result.pages.map((page) => (
				<section key={page.pageNumber}>
					<p className="mb-1 font-medium text-muted-foreground text-xs">
						Seite {page.pageNumber}
						{page.source === "ocr" ? " · Texterkennung" : " · Textebene des PDFs"}
					</p>
					<PageText text={page.text} />
				</section>
			))}
		</div>
	);
};

const PreviewDialog = ({
	entry,
	onClose,
	onRotationChange,
	onStartOcr,
}: {
	entry: DocumentEntry;
	onClose: () => void;
	onRotationChange: (turn: QuarterTurn) => void;
	onStartOcr: () => void;
}) => (
	<Dialog
		onOpenChange={(open) => {
			if (!open) {
				onClose();
			}
		}}
		open
	>
		<DialogContent className="flex h-[min(52rem,calc(100dvh-2rem))] max-w-5xl flex-col overflow-hidden p-4 sm:max-w-5xl">
			<DialogHeader className="pr-8">
				<DialogTitle className="truncate">{entry.file.name}</DialogTitle>
				<DialogDescription>
					Automatische Texterkennung. Zahlen, Dosierungen und Zuordnungen am Original prüfen.
				</DialogDescription>
			</DialogHeader>
			<Tabs className="min-h-0 flex-1" defaultValue="original">
				<TabsList>
					<TabsTrigger value="original">Original</TabsTrigger>
					<TabsTrigger value="ocr">OCR-Text</TabsTrigger>
				</TabsList>
				<TabsContent className="h-full min-h-0 overflow-hidden rounded-md border" value="original">
					{entry.file.type.startsWith("image/") ? (
						<ImagePreview
							entry={entry}
							onRotationChange={onRotationChange}
							onStartOcr={onStartOcr}
						/>
					) : (
						<PdfPreview file={entry.file} />
					)}
				</TabsContent>
				<TabsContent
					className="min-h-0 overflow-auto rounded-md border bg-muted/20 p-4"
					value="ocr"
				>
					<OcrText entry={entry} />
				</TabsContent>
			</Tabs>
		</DialogContent>
	</Dialog>
);

export const DocumentsPanel = ({
	disabled = false,
	entries,
	maxFileMegabytes = 20,
	onChange,
	send,
}: DocumentsPanelProps) => {
	const [previewId, setPreviewId] = useState<string | null>(null);
	const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

	const update = (id: string, change: Partial<DocumentEntry>) =>
		onChange((current) =>
			current.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
		);

	const readFile = async (id: string, file: File) => {
		update(id, { error: undefined, result: undefined, file, status: "pending", viewRotation: 0 });
		try {
			update(id, { result: await send(file), status: "complete" });
		} catch (error) {
			update(id, {
				error: error instanceof Error ? error.message : "Die Datei konnte nicht gelesen werden.",
				status: "error",
			});
		}
	};

	/** Starts recognition, first baking a photo's turn from the preview into the file. */
	const startOcr = async (entry: DocumentEntry) => {
		const turn = entry.viewRotation ?? 0;
		let { file } = entry;
		if (turn !== 0) {
			try {
				file = await rotateImageFile(file, turn);
			} catch (error) {
				update(entry.id, { error: (error as Error).message, status: "error" });
				return;
			}
		}
		await readFile(entry.id, file);
	};

	const addFiles = (files: File[]) => {
		for (const file of files) {
			const id = crypto.randomUUID();
			if (file.size > maxFileMegabytes * 1024 * 1024) {
				onChange((current) => [
					...current,
					{
						error: `Die Datei ist größer als ${maxFileMegabytes} MB.`,
						file,
						id,
						status: "error",
					},
				]);
				continue;
			}
			const image = file.type.startsWith("image/");
			onChange((current) => [...current, { file, id, status: image ? "waiting" : "pending" }]);
			if (!image) {
				void readFile(id, file);
			}
		}
	};

	useEffect(() => {
		if (!confirmingDeleteId) {
			return;
		}
		const timeout = window.setTimeout(() => setConfirmingDeleteId(null), 3000);
		return () => window.clearTimeout(timeout);
	}, [confirmingDeleteId]);

	const preview = entries.find((entry) => entry.id === previewId);

	return (
		<div className={cn("flex min-h-0 flex-col gap-4", disabled && "opacity-70")}>
			{preview ? (
				<PreviewDialog
					entry={preview}
					onClose={() => setPreviewId(null)}
					onRotationChange={(viewRotation) => update(preview.id, { viewRotation })}
					onStartOcr={() => startOcr(preview)}
				/>
			) : null}
			<FileDropzone
				accept={ACCEPT}
				className={cn(
					"hover:border-solarized-blue data-[dragging=true]:border-solarized-blue data-[dragging=true]:bg-solarized-blue/10",
					disabled && "pointer-events-none",
				)}
				description={`PDF oder Foto, max. ${maxFileMegabytes} MB je Datei`}
				disabled={disabled}
				multiple
				onFilesAdded={(files) =>
					addFiles(files.map(({ file }) => file).filter((file) => file instanceof File))
				}
				title="Dateien hier ablegen oder auswählen"
				variant="compact"
			/>
			<div className="grid gap-2 overflow-y-auto">
				{entries.length > 0 ? (
					entries.map((entry) => {
						const { error, file, id, status } = entry;
						const confirming = confirmingDeleteId === id;
						return (
							<div
								className="flex min-w-0 items-center justify-between gap-2 rounded-md border bg-background px-2 py-1.5"
								key={id}
							>
								<button
									className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
									onClick={() => setPreviewId(id)}
									title={status === "waiting" ? "Datei anzeigen und ausrichten" : "Datei anzeigen"}
									type="button"
								>
									<Paperclip className="h-3.5 w-3.5 shrink-0 text-solarized-blue" />
									<span className="truncate">{file.name}</span>
									<span className="shrink-0 text-muted-foreground">
										{Math.ceil(file.size / 1024)} KB
									</span>
									<Eye className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
								</button>
								{status === "waiting" ? (
									<Button
										aria-label={`OCR für ${file.name} starten`}
										className="h-7 shrink-0 gap-1 px-2 text-xs"
										disabled={disabled}
										onClick={() => startOcr(entry)}
										size="sm"
										title="OCR starten – zum Drehen vorher die Datei öffnen"
										type="button"
										variant="outline"
									>
										<ScanText className="h-3.5 w-3.5" />
										OCR starten
									</Button>
								) : null}
								{status === "pending" ? (
									<LoaderCircle
										aria-label="OCR läuft"
										className="h-4 w-4 shrink-0 animate-spin text-muted-foreground"
									/>
								) : null}
								{status === "complete" ? (
									<Check
										aria-label="OCR abgeschlossen"
										className="h-4 w-4 shrink-0 text-solarized-green"
									/>
								) : null}
								{status === "error" ? (
									<Button
										aria-label={`OCR für ${file.name} erneut versuchen`}
										disabled={disabled}
										onClick={() => readFile(id, file)}
										size="icon"
										title={error ?? "OCR erneut versuchen"}
										type="button"
										variant="ghost"
									>
										<RotateCcw className="h-4 w-4 text-destructive" />
									</Button>
								) : null}
								<div className="flex w-16 shrink-0 items-center justify-end gap-1">
									{confirming ? (
										<Button
											aria-label="Löschen abbrechen"
											className="h-7 w-7"
											onClick={() => setConfirmingDeleteId(null)}
											size="icon"
											title="Löschen abbrechen"
											type="button"
											variant="ghost"
										>
											<X className="h-4 w-4" />
										</Button>
									) : null}
									<Button
										aria-label={confirming ? "Löschen bestätigen" : "Datei entfernen"}
										className={cn("h-7 w-7", confirming && "text-solarized-red")}
										disabled={disabled}
										onClick={() => {
											if (!confirming) {
												setConfirmingDeleteId(id);
												return;
											}
											onChange((current) => current.filter((item) => item.id !== id));
											setConfirmingDeleteId(null);
										}}
										size="icon"
										title={confirming ? "Löschen bestätigen" : "Datei entfernen"}
										type="button"
										variant="ghost"
									>
										{confirming ? <Check className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
									</Button>
								</div>
							</div>
						);
					})
				) : (
					<div className="rounded-md border border-dashed bg-background p-4 text-muted-foreground text-xs">
						Noch keine Datei hinzugefügt.
					</div>
				)}
			</div>
		</div>
	);
};

/** What the host needs to show this plugin's panel in the case's sources. */
export const documentsPanel = {
	description: "Vorbefunde, Briefe oder Fotos von Befunden zum aktuellen Fall.",
	icon: <Paperclip aria-hidden className="size-3.5" />,
	/** The plugin's id in `mdscribe.json`. */
	id: "documents",
	Panel: DocumentsPanel,
	title: "Dateien",
	/** What entries in `waiting` need first. */
	waiting: "Fotos ausrichten und OCR starten",
};
