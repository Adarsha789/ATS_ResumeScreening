import { pageMeta } from "@/components/site";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `Terms of Service | ${config.brandName}`,
  description: `Terms of Service for ${config.brandName}, operated by ${config.companyName}.`,
});

const today = () => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: config.timeZone }).format(new Date());

// DRAFT: have this reviewed by a lawyer before relying on it.
export default function Page() {
  return (
    <div className="narrow prose section">
      <h1>Terms of Service</h1>
      <p className="muted">Last updated: {today()}</p>
      <p>These terms govern your use of {config.brandName}, operated by {config.companyName}. By creating an account or using the service you agree to them.</p>
      <h2>Accounts</h2>
      <p>You must give accurate information and keep your password secure. You are responsible for activity under your account.</p>
      <h2>Employers</h2>
      <ul>
        <li>Job posts must be genuine vacancies and must not discriminate unlawfully or ask candidates for payment.</li>
        <li>You may only upload resumes you are entitled to process, and must handle candidate data lawfully.</li>
        <li>Match scores are decision support. Hiring decisions remain your responsibility and must be made by people.</li>
      </ul>
      <h2>Job seekers</h2>
      <p>Submit only truthful information. Applications are shared with the employer who posted the job.</p>
      <h2>Acceptable use</h2>
      <p>Do not misuse the service, attempt unauthorised access, scrape it, or upload malicious files.</p>
      <h2>Availability and liability</h2>
      <p>The service is provided &quot;as is&quot;. To the extent permitted by law, {config.companyName} is not liable for indirect losses or for hiring outcomes.</p>
      <h2>Contact</h2>
      <p><a href={`mailto:${config.supportEmail}`}>{config.supportEmail}</a></p>
    </div>
  );
}
