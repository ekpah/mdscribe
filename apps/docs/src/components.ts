/**
 * MDX globals registry — components available inside MDX without `import`.
 * Wired via `<Content components={components} />` in `[...slug].astro`.
 * Add new components here as you build (or install) them.
 */

import Doc from "./components/markdoc-md/Doc.astro";
import Example from "./components/markdoc-md/Example.astro";
import List from "./components/markdoc-md/List.astro";
import ListEntry from "./components/markdoc-md/ListEntry.astro";
import Source from "./components/markdoc-md/Source.astro";
import V from "./components/markdoc-md/V.astro";
import UiExample from "./components/mdscribe-ui/UiExample.astro";
import Render from "./components/Render.astro";
import { Aside } from "./components/ui/aside";
import { Badge } from "./components/ui/badge";
import { Card } from "./components/ui/card";
import { CardGrid } from "./components/ui/card-grid";
import { PackageManagers } from "./components/ui/package-managers";
import { Step, Steps } from "./components/ui/steps";
import { Tabs, TabItem } from "./components/ui/tabs";

export const components = {
  Aside,
  Badge,
  Card,
  CardGrid,
  Doc,
  Example,
  List,
  ListEntry,
  PackageManagers,
  Render,
  Source,
  Step,
  Steps,
  TabItem,
  Tabs,
  UiExample,
  V,
};
