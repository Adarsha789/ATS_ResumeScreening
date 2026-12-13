import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `Privacy Policy | ${config.brandName}`,
  description: `How ${config.companyName} collects, uses and protects personal data on ${config.brandName}.`,
});

const today = () => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: config.timeZone }).format(new Date());

// DRAFT: have this reviewed by a lawyer for each country you operate in before relying on it.
export default function Page() {
  const mail = <a href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a>;
  return (
    <div className="narrow prose section">
      <h1>Privacy Policy</h1>
      <p className="muted">Last updated: {today()}</p>
      <p>{config.brandName} is operated by {config.companyName} (&quot;we&quot;, &quot;us&quot;). This policy explains what personal data we process, why, and your rights. We aim to comply with the Individual Privacy Act, 2075 (2018) of Nepal, India&apos;s Digital Personal Data Protection Act, 2023, and other applicable laws.</p>
      <h2>Data we collect</h2>
      <ul>
        <li><strong>Account data:</strong> name, email, phone, password (stored as a one-way hash), company details for employers.</li>
        <li><strong>Application data:</strong> resumes, cover letters and contact details you submit, and the match results we compute.</li>
        <li><strong>Technical data:</strong> IP address and basic logs, used for security and abuse prevention.</li>
      </ul>
      <h2>Free resume checker</h2>
      <p>Files checked with the free resume checker without an account are analysed in memory and are not stored.</p>
      <h2>How we use data</h2>
      <ul>
        <li>To let employers receive, review and manage applications for jobs you apply to.</li>
        <li>To compute match scores. Scoring runs on our own servers; resumes are not sent to third-party AI services.</li>
        <li>To operate, secure and improve the service. We do not sell personal data.</li>
      </ul>
      <h2>Who can see your application</h2>
      <p>When you apply to a job, the employer that posted it can see your application and resume. Employers are responsible for their own use of candidate data.</p>
      <h2>Retention</h2>
      <p>We keep account data while your account is active. You can delete saved resumes at any time. To delete your account and data, email {mail}.</p>
      <h2>Your rights</h2>
      <p>You may request access to, correction of, or deletion of your personal data, and withdraw consent, by emailing {mail}.</p>
      <h2>Security</h2>
      <p>Data is encrypted in transit (HTTPS). Resume files are never publicly accessible and are only served to authorised users.</p>
    </div>
  );
}
