import Link from "next/link";

import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `About ${config.brandName}${config.showCompany ? ` by ${config.companyName}` : ""}`,
  description: `${config.brandName}${config.showCompany ? ` is developed by ${config.companyName}:` : " is"} explainable, fair hiring software built for South Asia.`,
});

export default function Page() {
  return (
    <div className="narrow prose section">
      <span className="eyebrow">About us</span>
      <h1>Hiring software that explains itself</h1>
      {config.showCompany ? <p className="lead">{config.brandName} is developed by <strong>{config.companyName}</strong>.</p> : null}
      <p>Hiring teams in Nepal, India and across South Asia often receive hundreds of CVs for a single opening and screen them by hand or with tools built for other markets. Job seekers send applications into silence, never knowing why.</p>
      <p>We built {config.brandName} to fix both sides: a fast applicant tracking system that ranks candidates with <Link href="/how-scoring-works/">transparent, explainable scoring</Link>, and free tools that show job seekers exactly how they match.</p>
      <h2>What we believe</h2>
      <ul>
        <li><strong>Explain every score.</strong> If software ranks a person, it should say why.</li>
        <li><strong>Fair by default.</strong> Personal attributes common on South Asian CVs (religion, caste, age, marital status) are never scored.</li>
        <li><strong>Private by default.</strong> Resumes are analysed on our own infrastructure, not sent to third-party AI services.</li>
        <li><strong>Humans decide.</strong> Our scores help people prioritise; they never reject anyone automatically.</li>
      </ul>
      <p>Questions or partnership ideas? Write to <a href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a>.</p>
    </div>
  );
}
