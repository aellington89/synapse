import { SiteNav } from "@/components/site-nav";
import { ThemeToggle } from "@/components/theme-toggle";

export function SiteHeader() {
  return (
    <header className="flex h-14 items-center gap-6 border-b px-6">
      <span className="text-lg font-semibold">Synapse</span>
      <SiteNav />
      <div className="ml-auto">
        <ThemeToggle />
      </div>
    </header>
  );
}
