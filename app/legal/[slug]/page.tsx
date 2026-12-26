import { notFound } from "next/navigation";
import author from "@/lib/legal/author.json";
import tailoring from "@/lib/legal/tailoring.json";
import data from "@/lib/legal/personal-data.json";
import cookies from "@/lib/legal/cookies.json";

const texts = new Map([
  ["author", author], ["tailoring", tailoring], ["personal-data", data], ["cookies", cookies],
]);

export function generateStaticParams() {
  return Array.from(texts.keys(), slug => ({ slug }));
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const paragraphs = texts.get((await params).slug);
  if (!paragraphs) notFound();
  const [title, ...notes] = paragraphs[0].split("\n");
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-5 py-8 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">
      <h1 className="text-xl font-bold">{title}</h1>
      {[...notes, ...paragraphs.slice(1)].map((text, i) => /^\d+\.\s/.test(text)
        ? <h2 className="pt-3 font-bold" key={i}>{text}</h2>
        : <p key={i}>{text}</p>)}
    </main>
  );
}
