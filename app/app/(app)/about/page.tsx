import type { Metadata } from "next";
import Image from "next/image";

export const metadata: Metadata = { title: "About · Synapse" };

// The credits the metadata providers' terms require. TMDB's API terms (§3) ask for its approved
// logo, less prominent than Synapse's own name, the notice word for word, and a link to TMDB
// (https://www.themoviedb.org/api-terms-of-use). The logo is served from Synapse, so the page
// loads nothing from TMDB. #86 adds Open Library's line.
export default function AboutPage() {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">About</h1>
      <p className="mt-4 max-w-prose text-muted-foreground">
        Synapse keeps the films, series, games, books, and albums you&apos;ve lived with, connected
        as a graph.
      </p>

      <section aria-labelledby="metadata-heading" className="mt-8 max-w-prose">
        <h2 id="metadata-heading" className="text-lg font-semibold">
          Metadata
        </h2>
        <div className="mt-4 flex flex-col gap-3">
          <Image src="/attribution/tmdb.svg" alt="TMDB" width={123} height={16} />
          <p>
            This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise
            approved by TMDB.
          </p>
          <p>
            Film and TV details come from{" "}
            <a
              href="https://www.themoviedb.org"
              className="font-medium underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              themoviedb.org
            </a>
            .
          </p>
        </div>
      </section>
    </main>
  );
}
