import Link from "next/link";

export default function NotFound() {
  return <div className="narrow center section"><h1>Page not found</h1><p className="muted">The page you&apos;re looking for doesn&apos;t exist or the job has been removed.</p><Link className="btn btn-primary" href="/jobs/">Browse jobs</Link></div>;
}
