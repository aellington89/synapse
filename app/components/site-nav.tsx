"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Each issue adds its own entry when its page lands, so nothing links to a page that doesn't
// exist yet (Phase 1 §4, Navigation while Phase 1 lands).
const LINKS = [
  { href: "/library", label: "Library" },
  { href: "/add", label: "Add" },
  { href: "/about", label: "About" },
] as const;

/** The header's links. The current page's has `aria-current="page"`. */
export function SiteNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Main">
      <ul className="flex items-center gap-1">
        {LINKS.map(({ href, label }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={pathname === href ? "page" : undefined}
              className="rounded-md px-2.5 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:text-foreground"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
