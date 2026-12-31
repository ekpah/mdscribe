import { AiText } from "@mdscribe/ui";
import { useState } from "react";

export default function AiTextExample() {
  const [text, setText] = useState("Rasche Besserung unter Prednisolon 40 mg über fünf Tage.");
  // The text was changed by hand, so the next fill brings a suggestion instead of replacing it.
  const [suggestion, setSuggestion] = useState<string | undefined>(
    "Unter Prednisolon 40 mg und Amoxicillin/Clavulansäure rasche Besserung, CRP rückläufig von 48 auf 9 mg/l.",
  );
  return (
    <div className="p-6">
      <AiText
        instruction="Therapie und Ansprechen"
        onAccept={() => {
          setText(suggestion ?? text);
          setSuggestion(undefined);
        }}
        onChange={setText}
        onReject={() => setSuggestion(undefined)}
        suggestion={suggestion}
        text={text}
      />
    </div>
  );
}
