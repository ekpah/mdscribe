import { SourcesPanel } from "@mdscribe/ui";
import { Paperclip } from "lucide-react";
import { useState } from "react";

export default function SourcesPanelExample() {
  const [background, setBackground] = useState(
    "Bekannte COPD seit 2019, Nikotinkarenz seit 2022. CRP bei Aufnahme 48 mg/l.",
  );
  const [open, setOpen] = useState(true);
  return (
    <div className="flex h-dvh flex-col p-4">
      <SourcesPanel
        background={background}
        notice="Der Fall wird nicht gespeichert."
        onBackgroundChange={setBackground}
        onOpenChange={setOpen}
        open={open}
        panels={[
          {
            description: "Vorbefunde oder Briefe zum aktuellen Fall.",
            filled: true,
            icon: <Paperclip aria-hidden className="size-3.5" />,
            id: "files",
            panel: <p className="text-sm">spirometrie-2026-09.pdf</p>,
            title: "Dateien",
          },
        ]}
      />
    </div>
  );
}
