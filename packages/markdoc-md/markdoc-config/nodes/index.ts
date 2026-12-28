import type { Config, Node, Schema } from "@markdoc/markdoc";
import Markdoc from "@markdoc/markdoc";

import { markLineFlow } from "../../render/utils/line-flow";

const document: Schema = {
	...Markdoc.nodes.document,
	transform(node: Node, config: Config) {
		// Line-flow tags such as `details` need their sibling layout, which only the whole tree has.
		markLineFlow(node, config);
		return new Markdoc.Tag(
			"article",
			node.transformAttributes(config),
			node.transformChildren(config),
		);
	},
};

export default { document };
