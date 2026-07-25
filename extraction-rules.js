export const SITE_EXTRACTION_RULES = [
  {
    id: "wikipedia",
    name: "Wikipedia",
    hosts: ["wikipedia.org"],
    contentSelectors: ["#mw-content-text .mw-parser-output", "main"],
    excludeSelectors: [
      ".infobox", ".navbox", ".vertical-navbox", ".metadata", ".reflist",
      ".mw-editsection", ".thumb", "figure", "table", ".shortdescription",
      ".hatnote", ".sistersitebox", ".portal", ".authority-control"
    ]
  },
  {
    id: "medium",
    name: "Medium",
    hosts: ["medium.com"],
    contentSelectors: ["article", "main article"],
    excludeSelectors: ["button", "nav", "aside", "footer", "[data-testid='responsesStream']"]
  },
  {
    id: "substack",
    name: "Substack",
    hosts: ["substack.com"],
    contentSelectors: [".post-content", "article", "main"],
    excludeSelectors: [".subscription-widget-wrap", ".post-footer", ".comments-section", "button"]
  },
  {
    id: "bbc",
    name: "BBC",
    hosts: ["bbc.com", "bbc.co.uk"],
    contentSelectors: ["article", "main"],
    excludeSelectors: [
      "[data-component='social-block']", "[data-component='links-block']",
      "[data-component='related-content-block']", "aside", "footer"
    ]
  },
  {
    id: "guardian",
    name: "The Guardian",
    hosts: ["theguardian.com"],
    contentSelectors: ["article", "main"],
    excludeSelectors: ["aside", "footer", "[data-component='discussion']", "[data-print-layout='hide']"]
  },
  {
    id: "nytimes",
    name: "The New York Times",
    hosts: ["nytimes.com"],
    contentSelectors: ["article", "main"],
    excludeSelectors: ["aside", "footer", "nav", "[data-testid='inline-message']"]
  },
  {
    id: "github",
    name: "GitHub",
    hosts: ["github.com"],
    contentSelectors: ["article.markdown-body", ".markdown-body", "main"],
    excludeSelectors: ["nav", "aside", "footer", ".js-issues-toolbar"]
  },
  {
    id: "mdn",
    name: "MDN Web Docs",
    hosts: ["developer.mozilla.org"],
    contentSelectors: ["main#content", "main", "article"],
    excludeSelectors: ["aside", "nav", ".sidebar", ".reference-layout__toc", "footer"]
  },
  {
    id: "arxiv",
    name: "arXiv",
    hosts: ["arxiv.org"],
    contentSelectors: ["#abs", "main", "article"],
    excludeSelectors: [".extra-services", ".submission-history", "footer", "nav"]
  }
];

export function getExtractionRule(hostname) {
  const normalised = String(hostname || "").toLowerCase().replace(/^www\./u, "");
  if (!normalised) return null;

  return SITE_EXTRACTION_RULES.find((rule) =>
    rule.hosts.some((host) => normalised === host || normalised.endsWith(`.${host}`))
  ) || null;
}
