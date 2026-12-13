/** Structured data (schema.org JSON-LD) builders. */
import type { Job, Organization } from "@/db/schema";
import { COUNTRIES, label } from "@/lib/choices";
import { config } from "@/lib/config";

import { jobUrl } from "./jobs";

/** Serialise for a <script type="application/ld+json"> block, safe against </script> injection. */
export const toJsonLd = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

/** Django's linebreaks: paragraphs on blank lines, <br> on single newlines, HTML-escaped. */
export function linebreaksHtml(text: string): string {
  return text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n\n");
}

export const organizationLd = () => ({
  "@context": "https://schema.org", "@type": "Organization", name: config.companyName, url: config.siteUrl,
  logo: `${config.siteUrl}/img/logo.png`, brand: { "@type": "Brand", name: config.brandName },
});

export const websiteLd = () => ({
  "@context": "https://schema.org", "@type": "WebSite", name: config.brandName, url: config.siteUrl,
  potentialAction: { "@type": "SearchAction", target: `${config.siteUrl}/jobs/?q={search_term_string}`,
    "query-input": "required name=search_term_string" },
});

export const softwareLd = () => ({
  "@context": "https://schema.org", "@type": "SoftwareApplication", name: config.brandName,
  applicationCategory: "BusinessApplication", operatingSystem: "Web",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  creator: { "@type": "Organization", name: config.companyName },
  description: "Applicant tracking system with explainable AI resume screening and ranking.",
});

export const faqLd = (items: [string, string][]) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});

export const breadcrumbsLd = (items: [string, string][]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: config.siteUrl + url })),
});

/** Google for Jobs structured data. https://developers.google.com/search/docs/appearance/structured-data/job-posting */
export function jobPostingLd(job: Job, org: Organization) {
  const posted = job.publishedAt ?? job.createdAt;
  const valid = job.validThrough ?? new Date(posted.getTime() + 60 * 86400_000).toISOString().slice(0, 10);
  const data: Record<string, unknown> = {
    "@context": "https://schema.org/", "@type": "JobPosting", title: job.title,
    description: linebreaksHtml(job.description),
    identifier: { "@type": "PropertyValue", name: org.name, value: String(job.id) },
    datePosted: posted.toISOString().slice(0, 10), validThrough: `${valid}T23:59`,
    employmentType: job.employmentType,
    hiringOrganization: { "@type": "Organization", name: org.name, ...(org.website ? { sameAs: org.website } : {}) },
    directApply: true, url: config.siteUrl + jobUrl(job),
  };
  const address: Record<string, string> = { "@type": "PostalAddress", addressCountry: job.country };
  if (job.city) address.addressLocality = job.city;
  if (job.workplace === "remote") {
    data.jobLocationType = "TELECOMMUTE";
    data.applicantLocationRequirements = { "@type": "Country", name: label(COUNTRIES, job.country) };
  } else {
    data.jobLocation = { "@type": "Place", address };
  }
  if (job.showSalary && (job.salaryMin || job.salaryMax)) {
    const value: Record<string, unknown> = { "@type": "QuantitativeValue", unitText: job.salaryPeriod };
    if (job.salaryMin && job.salaryMax) Object.assign(value, { minValue: job.salaryMin, maxValue: job.salaryMax });
    else value.value = job.salaryMin || job.salaryMax;
    data.baseSalary = { "@type": "MonetaryAmount", currency: job.salaryCurrency, value };
  }
  return data;
}
