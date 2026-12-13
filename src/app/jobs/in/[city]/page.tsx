import { JobList, jobListMeta } from "../../JobList";

type Props = { params: Promise<{ city: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const generateMetadata = async ({ params, searchParams }: Props) =>
  jobListMeta(await searchParams, (await params).city);

export default async function Page({ params, searchParams }: Props) {
  return <JobList params={await searchParams} citySlug={(await params).city} />;
}
