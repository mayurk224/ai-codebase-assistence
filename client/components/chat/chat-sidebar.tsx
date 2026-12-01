"use client";

import { useEffect, useState } from "react";
import { HistoryIcon, MessageSquareIcon, PlusIcon, XIcon } from "lucide-react";
import type { ChatSession } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";

interface ChatSidebarProps {
  sessions: ChatSession[];
  selectedId: string | null;
  disabled: boolean;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
}

function ConversationList({ sessions, selectedId, disabled, loading, error, onRetry, onSelect, onNew }: ChatSidebarProps) {
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="px-4 pb-4">
      <Button variant="outline" className="h-11 w-full justify-start gap-2 text-sm" disabled={disabled} onClick={onNew}>
        <PlusIcon aria-hidden="true" />New conversation
      </Button>
    </div>
    <nav aria-label="Conversation history" onKeyDown={event => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
      {loading ? <div role="status" aria-label="Loading chat history" className="space-y-3 px-1">
        <span className="sr-only">Loading chat history…</span>
        {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-24 w-full rounded-lg" />)}
      </div> : error ? <div className="space-y-3 p-2">
        <p className="text-sm/6 text-destructive">{error}</p>
        <Button variant="outline" className="min-h-11" onClick={onRetry}>Retry history</Button>
      </div> : sessions.length ? <ul className="space-y-1">
        {sessions.map(session => {
          const active = session.id === selectedId;
          const timestamp = session.lastMessageAt ?? session.createdAt;
          const date = new Date(timestamp);
          const validDate = !Number.isNaN(date.getTime());
          return <li key={session.id}>
            <button type="button" disabled={disabled} onClick={() => onSelect(session.id)}
              aria-current={active ? "page" : undefined} aria-label={`Open conversation: ${session.title}`}
              className="group w-full min-w-0 rounded-lg border border-transparent px-3 py-3 text-left outline-none transition-[background-color,border-color,transform] duration-150 hover:bg-muted active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-[current=page]:border-border aria-[current=page]:bg-background aria-[current=page]:shadow-xs motion-reduce:transform-none motion-reduce:transition-none">
              <span className="flex min-w-0 items-center gap-2">
                <MessageSquareIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate text-sm font-medium" title={session.title}>{session.title}</span>
                {active ? <span className="ml-auto size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" /> : null}
              </span>
              <span className="mt-1.5 block line-clamp-2 break-words text-xs/5 text-muted-foreground [overflow-wrap:anywhere]">
                {session.lastMessagePreview || (session.lastMessagePreview === null ? "No messages yet" : "Open to view messages")}
              </span>
              {validDate ? <time dateTime={timestamp} title={date.toLocaleString()} className="mt-2 block text-xs text-muted-foreground">
                {date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}{" · "}{date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              </time> : null}
              {active ? <span className="sr-only">Current conversation</span> : null}
            </button>
          </li>;
        })}
      </ul> : <p className="px-3 py-6 text-sm/6 text-muted-foreground">Your conversations will appear here after you send a message.</p>}
    </nav>
  </div>;
}

export function ChatSidebar(props: ChatSidebarProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  const mobileProps = {
    ...props,
    onSelect: (id: string) => { props.onSelect(id); setOpen(false); },
    onNew: () => { props.onNew(); setOpen(false); },
  };
  return <>
    <aside aria-labelledby="desktop-history-title" className="fixed inset-y-0 left-0 top-18 z-20 hidden w-72 flex-col border-r bg-sidebar md:flex">
      <div className="flex h-18 shrink-0 items-center gap-2 px-5">
        <HistoryIcon aria-hidden="true" className="size-4 text-muted-foreground" />
        <h2 id="desktop-history-title" className="text-sm font-semibold">Chat history</h2>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{props.sessions.length}</span>
      </div>
      <ConversationList {...props} />
    </aside>
    <div className="flex h-14 shrink-0 items-center justify-between border-b px-4 md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger render={<Button variant="ghost" className="h-11 gap-2 px-2 text-sm" />}>
          <HistoryIcon aria-hidden="true" />Chat history
        </SheetTrigger>
        <SheetContent side="left" showCloseButton={false} className="w-[min(88vw,20rem)]! p-0 motion-reduce:transition-none">
          <SheetHeader className="flex h-20 shrink-0 flex-row items-start justify-between px-5 py-4">
            <div><SheetTitle>Chat history</SheetTitle><SheetDescription>Conversations about this repository.</SheetDescription></div>
            <SheetClose render={<Button variant="ghost" className="size-11 shrink-0" aria-label="Close chat history" />}><XIcon aria-hidden="true" /></SheetClose>
          </SheetHeader>
          <ConversationList {...mobileProps} />
        </SheetContent>
      </Sheet>
      <p className="truncate pl-3 text-xs text-muted-foreground">{props.sessions.find(session => session.id === props.selectedId)?.title ?? "New conversation"}</p>
    </div>
  </>;
}
