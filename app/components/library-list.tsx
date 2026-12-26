import Link from "next/link";

import { NodeTypeIcon } from "@/components/node-type-icon";
import { buttonVariants } from "@/components/ui/button";
import { hasYear, NODE_TYPE_LABELS } from "@/lib/graph/node-types";
import type { NodeSummary } from "@/lib/nodes/nodes";
import { formatYear } from "@/lib/year";

/**
 * The Library's two lists, in the order given: the titles, then the people, groups, studios,
 * labels, and universes added by hand, so those can be found again before search (1.15) and
 * Atlas (1.11) land. 1.14 (#17) turns the titles into the full table, and drops the second
 * section once one of those has landed.
 */
export function LibraryList({ nodes }: { nodes: NodeSummary[] }) {
  const titles = nodes.filter((node) => hasYear(node.type));
  const others = nodes.filter((node) => !hasYear(node.type));

  return (
    <>
      <section aria-labelledby="library-titles" className="mt-6">
        <h2 id="library-titles" className="text-lg font-semibold">
          Titles
        </h2>
        {titles.length > 0 ? (
          <NodeRows nodes={titles} />
        ) : (
          // Phase 1 §7.2, First run: say what it will show, with one button.
          <div className="mt-2">
            <p className="text-muted-foreground">
              Your library is empty. Titles you add are listed here.
            </p>
            <Link href="/add" className={buttonVariants({ className: "mt-4" })}>
              Add your first title
            </Link>
          </div>
        )}
      </section>
      {others.length > 0 && (
        <section aria-labelledby="library-others" className="mt-8">
          <h2 id="library-others" className="text-lg font-semibold">
            People, groups, studios, labels, and universes
          </h2>
          <NodeRows nodes={others} />
        </section>
      )}
    </>
  );
}

/** Each node's type, its title as the link to its page, and a title's year. */
function NodeRows({ nodes }: { nodes: NodeSummary[] }) {
  return (
    <ul className="mt-2 max-w-3xl divide-y">
      {nodes.map((node) => (
        <li key={node.id} className="flex items-baseline gap-4 py-2">
          <span className="flex w-28 shrink-0 items-center gap-2 text-sm text-muted-foreground">
            <NodeTypeIcon type={node.type} className="size-4 self-center" />
            {NODE_TYPE_LABELS[node.type]}
          </span>
          {/* wrap-anywhere: a 500-character title with no spaces wraps rather than widening the
              page. */}
          <Link
            href={`/nodes/${node.id}`}
            className="min-w-0 flex-1 font-medium wrap-anywhere underline-offset-4 hover:underline"
          >
            {node.title}
          </Link>
          {hasYear(node.type) && node.year !== null && (
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
              {formatYear(node.year)}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
