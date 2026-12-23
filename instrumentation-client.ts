import { headedTo } from "@/lib/left-page";

// Next calls this as a link is clicked, before it draws.
export function onRouterTransitionStart(href: string) {
  headedTo(href);
}
