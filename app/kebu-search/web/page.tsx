import Link from "next/link";
import { WebResults } from "./results";

export default async function WebSearch({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim() : "";
  return <main className="mx-auto max-w-3xl px-5 py-10">
    <Link href="/kebu-search">← Kebu Discovery</Link>
    <h1 className="my-6 text-3xl font-bold">Search the web</h1>
    <form action="/kebu-search/web" className="flex gap-2">
      <input aria-label="Web search query" name="q" defaultValue={query} required maxLength={200} className="min-w-0 flex-1 rounded-lg border px-3 py-2" />
      <button className="rounded-lg bg-black px-4 py-2 text-white">Search</button>
    </form>
    {query && <WebResults key={query} query={query} />}
  </main>;
}
