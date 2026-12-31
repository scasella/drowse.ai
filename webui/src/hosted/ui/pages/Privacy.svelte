<script lang="ts">
  import { withBase } from "../../basePath";
  import SitePage from "./SitePage.svelte";
  import GuideContent from "./GuideContent.svelte";
  import { htmlGuides } from "../../../../scripts/site-content.mjs";

  const page = htmlGuides.find(guide => guide.path === "/privacy")!;
</script>

<SitePage current="privacy" title="Privacy · Drowse" heading={page.heading} lede={page.intro} markdown={withBase("/privacy.md")}>
  <GuideContent {page} />
</SitePage>
