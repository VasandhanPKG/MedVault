import { Fragment, type ReactNode } from "react";

/**
 * Minimal, safe Markdown renderer for assistant replies.
 * Supports **bold**, _italic_ / *italic*, "• / - / * " bullets, "1. " numbered
 * items, and "## " headings. Builds React elements only (no HTML injection).
 */

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|(?<![\w*])\*[^*\s][^*]*\*(?![\w*])|(?<![\w_])_[^_\s][^_]*_(?![\w_]))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

export function SimpleMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let listItems: ReactNode[] = [];
  let listOrdered = false;

  const flushList = () => {
    if (!listItems.length) return;
    const ListTag = listOrdered ? "ol" : "ul";
    blocks.push(
      <ListTag key={`list-${blocks.length}`} className={listOrdered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
        {listItems}
      </ListTag>
    );
    listItems = [];
  };

  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trimEnd();
    const bullet = line.match(/^\s*(?:[•\-*])\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);

    if (bullet || numbered) {
      const ordered = Boolean(numbered && !bullet);
      if (listItems.length && ordered !== listOrdered) flushList();
      listOrdered = ordered;
      const content = (bullet ? bullet[1] : numbered![1]) || "";
      listItems.push(<li key={`li-${lineIndex}`}>{renderInline(content, `li-${lineIndex}`)}</li>);
      return;
    }

    flushList();
    if (!line.trim()) {
      blocks.push(<div key={`sp-${lineIndex}`} className="h-2" />);
    } else if (heading) {
      blocks.push(
        <p key={`h-${lineIndex}`} className="font-semibold">
          {renderInline(heading[1], `h-${lineIndex}`)}
        </p>
      );
    } else {
      blocks.push(<p key={`p-${lineIndex}`}>{renderInline(line, `p-${lineIndex}`)}</p>);
    }
  });
  flushList();

  return <Fragment>{blocks}</Fragment>;
}
