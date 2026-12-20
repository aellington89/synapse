import { Skeleton } from "@/components/ui/skeleton";

// Skeleton rows while the Library reads (Phase 1 §7.3, Loading), shaped like LibraryList's.
export default function LibraryLoading() {
  return (
    <main className="flex-1 px-6 py-8">
      <h1 className="text-2xl font-semibold">Library</h1>
      <p role="status" className="sr-only">
        Loading the Library…
      </p>
      <Skeleton className="mt-6 h-7 w-20" />
      <div className="mt-2 max-w-3xl space-y-4 py-2" aria-hidden="true">
        {[60, 45, 70, 50, 65, 40].map((width) => (
          <div key={width} className="flex items-center gap-4">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-5" style={{ width: `${width}%` }} />
            <Skeleton className="ml-auto h-5 w-12" />
          </div>
        ))}
      </div>
    </main>
  );
}
