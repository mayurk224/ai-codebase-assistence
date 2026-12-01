"use client";

import { Streamdown, defaultComponents, type Components } from "streamdown";

const components: Components = {
  code: (props) => <defaultComponents.code {...props}
    tabIndex={"data-block" in props ? 0 : undefined}
    role={"data-block" in props ? "region" : undefined}
    aria-label={"data-block" in props ? "Code block" : undefined} />,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
};

export function ChatMarkdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return <div className="chat-markdown min-w-0 break-words text-base/7 [overflow-wrap:anywhere]">
    <Streamdown mode={streaming ? "streaming" : "static"} isAnimating={streaming} components={components} skipHtml>{content}</Streamdown>
  </div>;
}
