import { pageMeta } from "@/components/site";
import { DEFAULT_WEIGHTS, LABELS } from "@/engine";
import { config } from "@/lib/config";

export const generateMetadata = () => pageMeta({
  title: `How our AI resume scoring works: transparent and explainable | ${config.brandName}`,
  description: `A plain-language explanation of how ${config.brandName} scores resumes: skills ontology, semantic ` +
    "requirement matching, relevant experience, education and BM25 keyword relevance, and what we never use.",
});

export default function Page() {
  return (
    <div className="narrow prose section">
      <span className="eyebrow">Transparency</span>
      <h1>How resume scoring works</h1>
      <p className="lead">We believe candidates and employers should both be able to see why a resume scored the way it did. Here is the full method.</p>
      <h2>1. Reading the resume</h2>
      <p>Text is extracted from PDF, DOCX or TXT files and split into sections such as experience, education, skills and projects. Work history dates are read into a timeline, and overlapping roles are merged so experience isn&apos;t counted twice. Nepali (Bikram Sambat) years are converted automatically.</p>
      <h2>2. Reading the job</h2>
      <p>The job description is split into requirements, nice-to-haves and responsibilities. Skills, minimum years of experience and education level are detected, and the employer can review and edit them.</p>
      <h2>3. The score</h2>
      <p>The final score (0-100) is a weighted average of these parts. If a job doesn&apos;t use a part (for example, no minimum experience), that part is left out and the others are rebalanced. Employers can adjust the weights per job.</p>
      <div className="table-wrap"><table>
        <thead><tr><th>Part</th><th>Default weight</th></tr></thead>
        <tbody>{Object.entries(DEFAULT_WEIGHTS).map(([k, w]) => <tr key={k}><td>{LABELS[k]}</td><td className="num">{w}</td></tr>)}</tbody>
      </table></div>
      <ul className="mt-2">
        <li><strong>Must-have skills.</strong> Matched against a map of hundreds of skills and their aliases (k8s = Kubernetes). A skill used in work experience earns full credit; a skill that only appears in a skills list earns slightly less; a related skill (PostgreSQL for SQL) earns partial credit, and the report says so.</li>
        <li><strong>Job requirements.</strong> Each requirement line is compared with every part of the resume by a language model that runs on our own servers (no resume is sent to a third party). The closest matching line is shown as evidence.</li>
        <li><strong>Experience.</strong> Years in roles that use the job&apos;s skills count fully; other experience counts for a quarter.</li>
        <li><strong>Nice-to-have skills</strong> and <strong>education</strong> work like must-haves, with less weight.</li>
        <li><strong>Keyword relevance.</strong> The BM25 ranking formula, with term weights from all documents on the platform so a resume&apos;s score doesn&apos;t depend on who else applied.</li>
      </ul>
      <h2>4. What is never used</h2>
      <p>Name, gender, age or date of birth, photo, religion, caste, ethnicity, marital status, family details, address and the name of the college or university are <strong>never</strong> used in scoring. With blind screening on, they are also hidden from reviewers.</p>
      <h2>5. Humans decide</h2>
      <p>The score helps people prioritise. It never rejects anyone automatically. Every stage change is made by a person and recorded in an audit log.</p>
      <h2>6. Limits</h2>
      <p>Scanned images can&apos;t be read; the report shows low confidence when little text was found. Unusual layouts can hide sections. A score is a starting point for human review, not a verdict.</p>
    </div>
  );
}
