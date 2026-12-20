"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { DownloadIcon, PlusIcon } from "lucide-react";

import { useNavigation } from "./navigation";

const download = (text: string, name: string) => {
	const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
};

/** Exports the whole library; who may edit it also gets a button for a new template. */
export const TemplateLibraryActions = ({
	canEdit,
	count,
	exportText,
}: {
	canEdit: boolean;
	count: number;
	exportText: string;
}) => {
	const { Link } = useNavigation();
	return (
		<>
			<Button
				disabled={count === 0}
				onClick={() => download(exportText, "mdscribe-vorlagen.md")}
				size="sm"
				variant="outline"
			>
				<DownloadIcon /> Alle exportieren
			</Button>
			{canEdit ? (
				<Button render={<Link href="/templates/new" />} size="sm">
					<PlusIcon /> Neue Vorlage
				</Button>
			) : null}
		</>
	);
};
