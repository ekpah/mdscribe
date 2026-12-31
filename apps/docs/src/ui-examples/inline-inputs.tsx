import { shownValues } from "@mdscribe/core/case";
import type { TagValues } from "@mdscribe/core/case";
import { copyInlineSelection, inlineInputs } from "@mdscribe/ui";
import { DynamicMarkdocRenderer } from "markdoc-md/react";
import { useState } from "react";

const content = `FEV1 {% info "fev1" type="number" unit="l" renderUnit=true /%} bei einem Soll von {% info "fev1_pred" type="number" unit="l" renderUnit=true /%}, also {% calc "fev1_pct" formula="[fev1] / [fev1_pred] * 100" unit="%" round=0 renderUnit=true /%} vom Soll. {% switch "smoking" label="Raucherstatus" %}{% case "former" %}Ex-Raucher{% /case %}{% case "never" %}Nie geraucht{% /case %}{% /switch %}.`;

export default function InlineInputsExample() {
  // The AI filled the first field, the clinician typed the second.
  const [values, setValues] = useState<TagValues>({
    fev1: { ai: 1.25 },
    fev1_pred: { ai: 2.7, manual: 2.8 },
  });
  return (
    <div className="p-6" onCopy={copyInlineSelection}>
      <DynamicMarkdocRenderer
        className="prose prose-slate max-w-none"
        components={inlineInputs}
        layout="template"
        markdocContent={content}
        // `undefined` drops what was typed, so the AI's value shows again.
        onVariableChange={(name, value) => {
          if (Array.isArray(value)) return;
          setValues((current) => ({
            ...current,
            [name]: { ...current[name], manual: value ?? undefined },
          }));
        }}
        variables={shownValues(values)}
      />
    </div>
  );
}
