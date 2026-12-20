import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-muted-foreground">There&apos;s nothing at this address.</p>
      <Link href="/library" className="mt-4 inline-block underline underline-offset-4">
        Go to the Library
      </Link>
    </main>
  );
}
