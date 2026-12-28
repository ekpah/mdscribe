import type { ComponentProps, ComponentType } from "react";

import { builtinComponents } from "../../tags/catalog-react";

type BuiltinComponents = typeof builtinComponents;

/**
 * React components keyed by Markdoc render name. Built-in tags must accept
 * their documented props; custom render names accept any component.
 */
export type MarkdocComponentMap = {
	[Name in keyof BuiltinComponents]?: ComponentType<ComponentProps<BuiltinComponents[Name]>>;
} & {
	// oxlint-disable-next-line typescript/no-explicit-any -- Custom render names accept any component, as Markdoc's renderer does.
	[renderName: string]: ComponentType<any> | undefined;
};

export const components = builtinComponents satisfies MarkdocComponentMap;
