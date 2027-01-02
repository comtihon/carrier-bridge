import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link } from "./Link";
import { safeLink } from "./links";

const COMPONENTS: Components = {
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  // Loading an image would tell its server that, and what, somebody reads here.
  img: ({ src, alt }) => <Link href={typeof src === "string" ? src : undefined}>{alt === "" ? "image" : (alt ?? "image")}</Link>,
  table: ({ children }) => (
    <div className="cc-scroll-x">
      <table>{children}</table>
    </div>
  ),
};
const PLUGINS = [remarkGfm];

/** Text of an agent, which is not trusted: HTML in it is shown as text. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="cc-markdown">
      <ReactMarkdown remarkPlugins={PLUGINS} components={COMPONENTS} urlTransform={safeLink}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
