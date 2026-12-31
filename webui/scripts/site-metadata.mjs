import { basePrefix, sourceRepositoryUrl, withBase } from "./base-path.mjs";

export const siteName = "Drowse";
export const siteTitle = "Drowse | Local LLM interpretability and activation steering";
export const sourceRepository = sourceRepositoryUrl();
export const siteDescription = "Open-source, fully local LLM interpretability workbench in your browser. Inspect token predictions and steer a model's internal activity.";
// The brand colour is Logprob's depth accent where the mark's ramp starts (--deep, light theme).
export const siteAccent = "#6a4fe0";
// Browser chrome follows the page surface, not the accent: Logprob's paper in each theme, as
// theme-init.js and @stdlogits/logprob/tokens.css write it.
export const themeColors = { dark: "#0b0d12", light: "#ffffff" };
// What a link to the site shows: the card (scripts/art.mjs), its name and one line. A new card gets a new query, so that
// whatever has kept the last one asks again.
export const socialTitle = siteName;
export const socialDescription = "Run a language model in your browser and look inside it while it writes.";
export const socialImagePath = withBase("/social/drowse.jpg?v=blue-sea");
export const socialImageType = "image/jpeg";
export const socialImageAlt = "The name drowse over a sea of light at night, mirrored in its waves.";
export const projectOwner = { "@type": "Person", name: "a9lim", url: "https://github.com/a9lim" };

export function publicOrigin(value = "") {
  if (!value) return "";
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("DROWSE_PUBLIC_ORIGIN must be an HTTPS origin, such as https://drowse.example, without a path or credentials.");
  }
  return url.origin;
}

const jsonLd = schema => `<script type="application/ld+json">${JSON.stringify(schema).replaceAll("<", "\\u003c")}</script>`;

export function discoveryMetadata(origin, { version } = {}) {
  if (!origin) return "";
  const site = origin + basePrefix();
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${site}/#website`, url: `${site}/`, name: siteName, description: siteDescription, inLanguage: "en", publisher: projectOwner },
      { "@type": "WebApplication", "@id": `${site}/#app`, name: siteName, url: `${site}/`, description: siteDescription,
        applicationCategory: "DeveloperApplication", operatingSystem: "Web browser", browserRequirements: "WebGPU and a compatible device are required for local model inference.",
        ...(version ? { softwareVersion: version } : {}),
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        author: projectOwner, publisher: projectOwner,
        image: `${origin}${socialImagePath}`, isAccessibleForFree: true,
        license: `${site}/LICENSE`, sameAs: [sourceRepository],
        featureList: ["Local language model inference", "Activation steering", "Token prediction inspection", "Trait monitoring", "Branching experiments", "R and S lens readouts", "Neuron and head reads and steering", "Compatible SAE packs"] },
    ],
  };
  return `<link rel="canonical" href="${site}/" />\n<meta property="og:url" content="${site}/" />\n${jsonLd(schema)}`;
}

/** Canonical, og:url and WebPage JSON-LD for a prerendered page other than the homepage. */
export function pageDiscoveryMetadata(origin, { path, title, description }) {
  if (!origin) return "";
  const site = origin + basePrefix();
  const url = `${site}${path}`;
  const schema = {
    "@context": "https://schema.org",
    "@type": "WebPage", "@id": `${url}#page`, url, name: title, description, inLanguage: "en",
    isPartOf: { "@id": `${site}/#website` }, about: { "@id": `${site}/#app` },
  };
  return `<link rel="canonical" href="${url}" />\n<meta property="og:url" content="${url}" />\n${jsonLd(schema)}`;
}
