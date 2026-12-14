import Link from "next/link";

// Until the Library lands (#6, part 5), this links home; then it links to /library.
export default function NotFound() {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Not found</h1>
      <p className="mt-2 text-muted-foreground">There&apos;s nothing at this address.</p>
      <Link href="/" className="mt-4 inline-block underline underline-offset-4">
        Go to Synapse&apos;s home page
      </Link>
    </main>
  );
}
