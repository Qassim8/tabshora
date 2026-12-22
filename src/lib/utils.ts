import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * The font sizes of index.css (`--text-*`). Unnamed here, tailwind-merge
 * reads `text-lead` as a colour and drops the real one, so a large primary
 * button lost its white text.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["caption", "small", "body", "lead", "title", "h2", "h1"],
    },
  },
});

/** Merge class names; later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
