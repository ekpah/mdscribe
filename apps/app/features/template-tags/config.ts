import { ai } from "@mdscribe/core/tags";
import { isAsideSection, markdocMd } from "markdoc-md/config";

/**
 * What the app's templates may contain: markdoc-md's tags and `ai` instructions. Use it
 * wherever templates are checked, parsed, rendered or edited. An aside section is the
 * container for `asideOnly` tags.
 */
export const templateLanguage = markdocMd({ aside: isAsideSection, tags: [ai] });
