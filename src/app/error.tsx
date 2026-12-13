"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="narrow center section">
      <h1>Something went wrong</h1>
      <p className="muted">We&apos;ve been notified. Please try again in a moment.</p>
      <button className="btn btn-primary" type="button" onClick={() => reset()}>Try again</button>
    </div>
  );
}
