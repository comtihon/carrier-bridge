import type { ReactNode } from "react";
import { useChat } from "./host";

interface LinkProps {
  href?: string | undefined;
  label?: string;
  children?: ReactNode;
}

/** Opens where the host wants it, otherwise in a new tab. */
export function Link({ href, label, children }: LinkProps) {
  const { openLink } = useChat();
  if (!href) return <span>{children}</span>;
  return (
    <a
      href={href}
      aria-label={label}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        const isPlain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
        if (isPlain && openLink(href)) event.preventDefault();
      }}
    >
      {children}
    </a>
  );
}
