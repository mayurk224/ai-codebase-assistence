import { ApiError, csrfHeaders, type ChatMessage } from "@/lib/api";

export type StreamChatHandlers = {
  onUserMessage?: (message: ChatMessage) => void;
  onToken?: (token: string) => void;
  onAssistantMessage?: (message: ChatMessage) => void;
  onDone?: () => void;
  signal?: AbortSignal;
};

// Bound inactivity rather than total duration so long replies keep streaming.
const STREAM_IDLE_TIMEOUT_MS = 60_000;

export async function streamChatMessage(sessionId: string, content: string, handlers: StreamChatHandlers = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort(handlers.signal?.reason);
  handlers.signal?.addEventListener("abort", abort, { once: true });
  if (handlers.signal?.aborted) abort();
  let timeout = setTimeout(() => controller.abort(), STREAM_IDLE_TIMEOUT_MS);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const headers = await csrfHeaders(controller.signal);
    const res = await fetch(`/api/chat/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: "POST", credentials: "include", signal: controller.signal,
      headers: { ...headers, "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) throw new ApiError(res.status, "Unable to send your message. Please try again.");
    if (!res.body) throw new Error("No reply stream was received. Please try again.");
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let completed = false;
    let savedAssistant = false;
    const dispatch = (block: string) => {
      let event = "message";
      const dataLines: string[] = [];
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
      }
      if (!dataLines.length) return;
      const data = dataLines.join("\n");
      if (event === "error") throw new Error("The AI could not complete this reply. Please try again.");
      if (event === "done") {
        if (!savedAssistant) throw new Error("The reply was interrupted before it was saved. Please try again.");
        completed = true;
        handlers.onDone?.();
      } else if (event === "token") {
        let token: unknown;
        try { token = JSON.parse(data); } catch { throw new Error("The AI sent an invalid reply. Please try again."); }
        if (typeof token !== "string") throw new Error("The AI sent an invalid reply. Please try again.");
        handlers.onToken?.(token);
      }
      else if (event === "user_message") handlers.onUserMessage?.(JSON.parse(data) as ChatMessage);
      else if (event === "assistant_message") {
        handlers.onAssistantMessage?.(JSON.parse(data) as ChatMessage);
        savedAssistant = true;
      }
    };
    while (!completed) {
      const { done, value } = await reader.read();
      clearTimeout(timeout);
      timeout = setTimeout(() => controller.abort(), STREAM_IDLE_TIMEOUT_MS);
      // Normalize after joining chunks: CRLF itself can cross chunk boundaries.
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) !== -1 && !completed) {
        dispatch(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
      }
      if (done) {
        if (!completed && buffer.trim()) dispatch(buffer);
        break;
      }
    }
    if (!completed) throw new Error("The reply was interrupted. Please try again.");
  } catch (error) {
    if (controller.signal.aborted && !handlers.signal?.aborted) throw new Error("The AI response timed out. Please try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
    handlers.signal?.removeEventListener("abort", abort);
    await reader?.cancel().catch(() => { });
    reader?.releaseLock();
  }
}
