<script lang="ts">
  import { withBase } from "../../basePath";
  import SitePage from "./SitePage.svelte";
  import GuideContent from "./GuideContent.svelte";
  import { htmlGuides } from "../../../../scripts/site-content.mjs";

  const page = htmlGuides.find(guide => guide.path === "/about")!;
</script>

<SitePage current="about" title="About · Drowse" heading={page.heading} lede={page.intro} markdown={withBase("/about.md")}>
  <GuideContent {page} />
</SitePage>
