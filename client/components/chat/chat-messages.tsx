"use client";

import { BotIcon, LoaderCircleIcon, UserRoundIcon } from "lucide-react";
import type { ChatMessage, Repository } from "@/lib/api";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent, MessageHeader } from "@/components/ui/message";
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller";
import { ChatMarkdown } from "@/components/chat/chat-markdown";
import { CitationChips } from "@/components/chat/citation-chips";

interface ChatMessagesProps {
  messages: ChatMessage[];
  streamingText: string;
  isSending: boolean;
  repository: Repository;
}

export function ChatMessages({ messages, streamingText, isSending, repository }: ChatMessagesProps) {
  return <MessageScrollerProvider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={48}>
    <MessageScroller className="min-w-0 flex-1">
      <MessageScrollerViewport aria-label="Chat transcript" className="scroll-smooth motion-reduce:scroll-auto px-4 py-6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-8">
        <MessageScrollerContent aria-label="Conversation messages" aria-live="polite" className="mx-auto w-full max-w-3xl gap-6">
          {messages.map(message => {
            const user = message.role === "USER";
            return <MessageScrollerItem key={message.id} messageId={message.id}>
              <article aria-label={user ? "Your message" : "AI response"} className="chat-message-enter min-w-0">
                <Message align={user ? "end" : "start"}>
                  <MessageContent>
                    <MessageHeader className="mb-1 gap-2 px-0 text-xs">
                      {user ? <UserRoundIcon aria-hidden="true" className="size-3.5" /> : <BotIcon aria-hidden="true" className="size-3.5" />}
                      <span>{user ? "You" : "Repository assistant"}</span>
                      <time dateTime={message.createdAt} className="ml-1 font-normal">{new Date(message.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
                    </MessageHeader>
                    <Bubble align={user ? "end" : "start"} variant={user ? "tinted" : "outline"} className={user ? "max-w-[92%] sm:max-w-[85%]" : "w-full max-w-full"}>
                      <BubbleContent className="w-full rounded-xl px-4 py-3 text-base/7">
                        <ChatMarkdown content={message.content} />
                        {!user ? <CitationChips citations={message.citations ?? []} repository={repository} /> : null}
                      </BubbleContent>
                    </Bubble>
                  </MessageContent>
                </Message>
              </article>
            </MessageScrollerItem>;
          })}
          {isSending ? <MessageScrollerItem messageId="streaming-reply" aria-busy="true">
            <Message>
              <MessageContent>
                <MessageHeader className="gap-2 px-0 text-xs"><BotIcon aria-hidden="true" className="size-3.5" />Repository assistant</MessageHeader>
                <Bubble variant="outline" className="w-full max-w-full"><BubbleContent className="w-full rounded-xl px-4 py-3 text-base/7">
                  <p role="status" className="mb-2 flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />AI is responding…</p>
                  {streamingText ? <ChatMarkdown content={streamingText} streaming /> : null}
                </BubbleContent></Bubble>
              </MessageContent>
            </Message>
          </MessageScrollerItem> : null}
        </MessageScrollerContent>
      </MessageScrollerViewport>
      <MessageScrollerButton behavior="auto" aria-label="Jump to latest message" className="size-11 rounded-full shadow-md motion-reduce:transition-none" />
    </MessageScroller>
  </MessageScrollerProvider>;
}
