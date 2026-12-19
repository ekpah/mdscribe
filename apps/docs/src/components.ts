/**
 * MDX globals registry — components available inside MDX without `import`.
 * Wired via `<Content components={components} />` in `[...slug].astro`.
 * Add new components here as you build (or install) them.
 */

import AiText from "./components/markdoc-md/AiText.astro";
import Bands from "./components/markdoc-md/Bands.astro";
import Chart from "./components/markdoc-md/Chart.astro";
import Doc from "./components/markdoc-md/Doc.astro";
import Example from "./components/markdoc-md/Example.astro";
import Fields from "./components/markdoc-md/Fields.astro";
import NormBar from "./components/markdoc-md/NormBar.astro";
import NormTable from "./components/markdoc-md/NormTable.astro";
import Plane from "./components/markdoc-md/Plane.astro";
import Rows from "./components/markdoc-md/Rows.astro";
import Source from "./components/markdoc-md/Source.astro";
import Timeline from "./components/markdoc-md/Timeline.astro";
import V from "./components/markdoc-md/V.astro";
import Render from "./components/Render.astro";
import { Aside } from "./components/ui/aside";
import { Card } from "./components/ui/card";
import { CardGrid } from "./components/ui/card-grid";
import { PackageManagers } from "./components/ui/package-managers";
import { Step, Steps } from "./components/ui/steps";
import { Tabs, TabItem } from "./components/ui/tabs";

export const components = {
  AiText,
  Aside,
  Bands,
  Card,
  CardGrid,
  Chart,
  Doc,
  Example,
  Fields,
  NormBar,
  NormTable,
  PackageManagers,
  Plane,
  Render,
  Rows,
  Source,
  Step,
  Steps,
  TabItem,
  Tabs,
  Timeline,
  V,
};
