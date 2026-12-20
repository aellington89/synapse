import { redirect } from "next/navigation";

// `/` opens the Library until Atlas takes its place in 1.11 (#14). `redirect` here answers 307, a
// temporary redirect, so no browser holds on to it when that lands.
export default function Home() {
  redirect("/library");
}
