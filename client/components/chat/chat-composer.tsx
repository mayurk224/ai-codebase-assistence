"use client";

import { useRef, useState } from "react";
import { ArrowUpIcon, FileTextIcon, LoaderCircleIcon, PaperclipIcon, XIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentGroup, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { ATTACHMENT_ACCEPT, composeChatContent, MAX_ATTACHMENTS, readTextAttachments, type TextAttachment } from "@/lib/chat-attachments";

interface ChatComposerProps {
  disabled: boolean;
  isSending: boolean;
  onSend: (content: string) => Promise<boolean>;
}

export function ChatComposer({ disabled, isSending, onSend }: ChatComposerProps) {
  const [content, setContent] = useState("");
  const [attachments, setAttachments] = useState<TextAttachment[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [readingFiles, setReadingFiles] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const locked = disabled || isSending || readingFiles;

  async function submit() {
    if (locked || submitting.current || (!content.trim() && !attachments.length)) return;
    submitting.current = true;
    try {
      if (await onSend(composeChatContent(content, attachments))) {
        setContent("");
        setAttachments([]);
        setAttachmentError(null);
        requestAnimationFrame(() => input.current?.focus());
      }
    } finally { submitting.current = false; }
  }

  async function selectFiles(files: File[]) {
    if (!files.length || locked) return;
    setReadingFiles(true);
    setAttachmentError(null);
    try { setAttachments(await readTextAttachments(files, attachments)); }
    catch (error) { setAttachmentError(error instanceof Error ? error.message : "Could not read these files. Try again."); }
    finally { setReadingFiles(false); }
  }

  return <form aria-label="Chat composer" className="shrink-0 border-t bg-background px-4 py-4 sm:px-8" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div className="mx-auto w-full max-w-3xl">
      <label htmlFor="chat-message" className="mb-2 block text-sm font-medium">Message repository</label>
      <InputGroup aria-label="Message and attachments" data-disabled={locked} className="rounded-xl bg-background shadow-xs">
        <InputGroupTextarea ref={input} id="chat-message" value={content} maxLength={10000} rows={2}
          disabled={locked} aria-describedby={`composer-help${attachmentError ? " attachment-error" : ""}`}
          placeholder="Ask a question about this repository…"
          className="max-h-40 min-h-20 px-4 py-3 text-base md:text-base"
          onChange={event => setContent(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); void submit();
            }
          }} />
        {attachments.length ? <InputGroupAddon align="block-start" className="px-3 pt-3">
          <AttachmentGroup aria-label="Attached files" className="max-h-36 w-full flex-wrap overflow-y-auto">
            {attachments.map(file => <Attachment key={file.id} size="sm" className="max-w-full flex-1">
              <AttachmentMedia><FileTextIcon aria-hidden="true" /></AttachmentMedia>
              <AttachmentContent><AttachmentTitle title={file.name}>{file.name}</AttachmentTitle>
                <AttachmentDescription>{Math.max(1, Math.ceil(file.size / 1024))} KB · Included as text</AttachmentDescription>
              </AttachmentContent>
              <AttachmentActions><AttachmentAction type="button" className="size-11" aria-label={`Remove attachment ${file.name}`} disabled={locked}
                onClick={() => { setAttachments(previous => previous.filter(item => item.id !== file.id)); setAttachmentError(null); }}><XIcon aria-hidden="true" /></AttachmentAction></AttachmentActions>
            </Attachment>)}
          </AttachmentGroup>
        </InputGroupAddon> : null}
        <InputGroupAddon align="block-end" className="justify-between px-3 pb-3">
          <input ref={fileInput} type="file" multiple accept={ATTACHMENT_ACCEPT} tabIndex={-1} className="hidden" aria-label="Choose text or code files" disabled={locked}
            onChange={event => { const files = Array.from(event.target.files ?? []); event.currentTarget.value = ""; void selectFiles(files); }} />
          <InputGroupButton type="button" size="icon-sm" className="size-11 shrink-0" disabled={locked || attachments.length >= MAX_ATTACHMENTS}
            title="Attach text or code files (up to 3, 64 KB each)" aria-label="Attach text or code files" aria-describedby="attachment-help" onClick={() => fileInput.current?.click()}>
            {readingFiles ? <LoaderCircleIcon aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <PaperclipIcon aria-hidden="true" />}
          </InputGroupButton>
          <p id="composer-help" className="min-w-0 flex-1 text-xs/5 font-normal text-muted-foreground">
            {readingFiles ? "Reading files…" : isSending ? "AI is responding…" : "Enter to send · Shift+Enter for a new line"}
          </p>
          <InputGroupButton type="submit" size="icon-sm" variant="default" className="size-11 shrink-0" disabled={locked || (!content.trim() && !attachments.length)} aria-label="Send message">
            {isSending ? <LoaderCircleIcon aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <ArrowUpIcon aria-hidden="true" />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
      <span id="attachment-help" className="sr-only">Attach up to 3 UTF-8 text or code files, 64 KB each, 20,000 characters total. File contents are included in your message.</span>
      {attachmentError ? <p id="attachment-error" role="alert" className="mt-2 break-words text-sm text-destructive">{attachmentError}</p> : null}
      <p className="mt-2 text-center text-xs/5 text-muted-foreground">AI can make mistakes. Check the referenced code.</p>
    </div>
  </form>;
}
