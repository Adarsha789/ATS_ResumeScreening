import Link from "next/link";

export default function Forbidden() {
  return <div className="narrow center section"><h1>You don&apos;t have access to this page</h1><p className="muted">Log in with the right account type to continue.</p><Link className="btn btn-primary" href="/">Go home</Link></div>;
}
