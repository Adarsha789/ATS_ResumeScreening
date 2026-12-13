import { JsonLd, pageMeta } from "@/components/site";
import { config } from "@/lib/config";
import { faqLd, softwareLd } from "@/server/seo";
import { CHECKER_FAQ } from "@/server/web";

import { Checker } from "./Checker";

export const generateMetadata = () => pageMeta({
  title: `Free ATS resume checker: score your resume against any job | ${config.brandName}`,
  description: "Check your resume the way an applicant tracking system reads it. Free ATS score, job match score, " +
    "missing skills and specific fixes. No sign-up, nothing stored.",
  ogTitle: "Free ATS resume checker",
});

export default function Page() {
  return (
    <>
      <JsonLd items={[faqLd(CHECKER_FAQ), softwareLd()]} />
      <Checker />
      <section className="section section-alt">
        <div className="narrow prose">
          <h2>How applicant tracking systems read your resume</h2>
          <p>Most employers use an applicant tracking system (ATS) to collect and rank applications. The software pulls the text out of your file, splits it into sections such as experience, education and skills, and compares it with the job description. A resume that looks good to a person can still score badly if the software cannot read it.</p>
          <h3>Tips that work</h3>
          <ul>
            <li>Use a text-based PDF or DOCX. Scanned images and photos of documents cannot be read.</li>
            <li>Use standard headings: <em>Experience</em>, <em>Education</em>, <em>Skills</em>, <em>Projects</em>.</li>
            <li>Give every role dates, for example <em>Jan 2022 - Present</em>.</li>
            <li>Show skills inside your experience bullets, not just in a list.</li>
            <li>Use numbers: team size, percentage improvements, revenue, number of users.</li>
            <li>Leave out religion, caste, marital status and parents&apos; names. Employers don&apos;t need them.</li>
          </ul>
          <h2 className="mt-3">Frequently asked questions</h2>
          {CHECKER_FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </>
  );
}
