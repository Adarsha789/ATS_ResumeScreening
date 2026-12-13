import { JobList, jobListMeta } from "./JobList";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const generateMetadata = async ({ searchParams }: Props) => jobListMeta(await searchParams);

export default async function Page({ searchParams }: Props) {
  return <JobList params={await searchParams} />;
}
