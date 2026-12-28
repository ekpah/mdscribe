import type { Config } from "@markdoc/markdoc";

import { builtinTags } from "../tags/catalog";
import { createTagCatalog } from "./define-tag";
import nodes from "./nodes";

/** The built-in tags, one per folder in `tags/`, with their schemas, guidance and messages. */
export const builtinTagCatalog = createTagCatalog(builtinTags);

export const markdocConfig: Config = { nodes, tags: builtinTagCatalog.tags };
