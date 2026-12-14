"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { DownloadIcon, PlusIcon } from "lucide-react";
import Link from "next/link";

const download = (text: string, name: string) => {
	const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = name;
	link.click();
	URL.revokeObjectURL(url);
};

export const TemplateLibraryActions = ({
	admin,
	count,
	exportText,
}: {
	admin: boolean;
	count: number;
	exportText: string;
}) => (
	<>
		<Button
			disabled={count === 0}
			onClick={() => download(exportText, "mdscribe-vorlagen.md")}
			size="sm"
			variant="outline"
		>
			<DownloadIcon /> Alle exportieren
		</Button>
		{admin ? (
			<Button render={<Link href="/templates/new" />} size="sm">
				<PlusIcon /> Neue Vorlage
			</Button>
		) : null}
	</>
);
