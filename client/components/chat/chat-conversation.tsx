"use client";

import { useState } from "react";
import { MessageSquareIcon } from "lucide-react";
import type { Repository } from "@/lib/api";
import { getChatError, useChatMessages, useChatSessions, useSendMessage } from "@/hooks/use-chat";
import { Button } from "@/components/ui/button";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { ChatMessages } from "@/components/chat/chat-messages";
import { ChatComposer } from "@/components/chat/chat-composer";
import { ChatChips } from "@/components/chat/chat-chips";

export function ChatConversation({ repository }: { repository: Repository }) {
  const sessions = useChatSessions(repository.id);
  // Undefined restores the newest saved conversation; null starts a new one.
  const [selection, setSelection] = useState<string | null | undefined>(undefined);
  const [composerVersion, setComposerVersion] = useState(0);
  const selectedId = selection === undefined ? sessions.data?.[0]?.id ?? null : selection;
  const reply = useSendMessage(repository.id);
  const messages = useChatMessages(selectedId, !reply.isSending);
  const historyError = sessions.isError ? getChatError(sessions.error) : null;
  const transcriptError = selectedId && messages.isError ? getChatError(messages.error) : null;
  const loading = sessions.isPending || Boolean(selectedId && messages.isPending);
  const blocked = loading || Boolean(historyError || transcriptError);
  const send = (content: string) => reply.send(content, selectedId, setSelection);

  function selectConversation(id: string | null) {
    if (reply.isSending) return;
    setSelection(id);
    setComposerVersion(version => version + 1);
    reply.clearError();
  }

  return <div className="flex min-h-0 flex-1 flex-col md:pl-72">
    <ChatSidebar sessions={sessions.data ?? []} selectedId={selectedId} disabled={reply.isSending || sessions.isPending}
      loading={sessions.isPending} error={historyError} onRetry={() => void sessions.refetch()}
      onSelect={selectConversation} onNew={() => selectConversation(null)} />
    <section aria-label="Repository conversation" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {historyError || transcriptError ? <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-3 px-4 py-4 sm:px-8">
        <p role="alert" className="text-sm text-destructive">{historyError ?? transcriptError}</p>
        <Button variant="outline" className="min-h-11" disabled={sessions.isFetching || messages.isFetching}
          onClick={() => void (sessions.isError ? sessions.refetch() : messages.refetch())}>Retry conversation</Button>
      </div> : null}
      {loading ? <p role="status" className="m-auto p-8 text-sm text-muted-foreground">Loading conversation…</p>
        : !messages.data?.length && !reply.isSending ? <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center">
            <div className="w-full max-w-2xl px-4 py-8 text-center sm:px-8">
              <MessageSquareIcon aria-hidden="true" className="mx-auto mb-5 size-8 text-muted-foreground" />
              <h2 className="text-2xl font-semibold tracking-tight">Ask about your repository</h2>
              <p className="mt-3 text-sm/6 text-muted-foreground">Explore how the code works, trace a feature, or find a place to start.</p>
              {!blocked ? <ChatChips onSelect={question => { void send(question); }} /> : null}
            </div>
          </div>
        </div> : <ChatMessages key={selectedId ?? "new"} repository={repository} messages={messages.data ?? []}
          streamingText={reply.streamingText} isSending={reply.isSending} />}
      {reply.error ? <p role="alert" className="mx-auto w-full max-w-3xl break-words px-4 py-3 text-sm text-destructive">{reply.error}</p> : null}
      <ChatComposer key={composerVersion} disabled={blocked} isSending={reply.isSending} onSend={send} />
    </section>
  </div>;
}
