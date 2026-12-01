"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type ChatMessage, type ChatSession } from "@/lib/api";
import { queryKeys } from "@/hooks/query-keys";
import { streamChatMessage } from "@/lib/stream-chat";

export function useChatSessions(repositoryId: string) {
  return useQuery({ queryKey: queryKeys.chat.sessions(repositoryId), queryFn: ({ signal }) => api.listSessions(repositoryId, signal), retry: false, networkMode: "always" });
}

export function useChatMessages(sessionId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.chat.messages(sessionId ?? ""),
    queryFn: ({ signal }) => api.getMessages(sessionId!, signal),
    enabled: Boolean(sessionId) && enabled, retry: false, networkMode: "always",
    refetchOnWindowFocus: false,
  });
}

export function getChatError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session expired. Sign in again to continue chatting.";
    if (error.status === 403) return "Chat was not authorized. Refresh the page and try again.";
    if (error.status === 404) return "This conversation is unavailable. Start a new conversation.";
    if (error.status === 400 || error.status === 409) return "The repository is not ready for chat. Refresh to check indexing.";
    if (error.status === 429) return "The AI is busy. Wait a moment and try again.";
    return "Could not complete the chat request. Please try again.";
  }
  if (error instanceof SyntaxError) return "The AI sent an invalid reply. Please try again.";
  if (error instanceof TypeError) return "Connection interrupted. Please try again.";
  return error instanceof Error ? error.message : "Could not complete the reply. Please try again.";
}

export function useSendMessage(repositoryId: string) {
  const queryClient = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  const [isSending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function send(content: string, sessionId: string | null, onSession: (id: string) => void) {
    if (controller.current || !content.trim()) return false;
    const request = new AbortController();
    controller.current = request;
    setSending(true);
    setStreamingText("");
    setError(null);
    let activeSession = sessionId;
    let optimisticId: string | null = null;
    try {
      if (!activeSession) {
        const session = await api.createSession(repositoryId, content.slice(0, 100), request.signal);
        if (session.repositoryId !== repositoryId) throw new Error("Unexpected conversation. Refresh and try again.");
        activeSession = session.id;
        queryClient.setQueryData<ChatSession[]>(queryKeys.chat.sessions(repositoryId), (old = []) => [session, ...old]);
        queryClient.setQueryData(queryKeys.chat.messages(activeSession), []);
        onSession(activeSession);
      }
      const key = queryKeys.chat.messages(activeSession);
      await queryClient.cancelQueries({ queryKey: key });
      optimisticId = `pending-${crypto.randomUUID()}`;
      const optimistic: ChatMessage = { id: optimisticId, role: "USER", content, citations: [], createdAt: new Date().toISOString() };
      queryClient.setQueryData<ChatMessage[]>(key, (old = []) => [...old, optimistic]);
      const updatePreview = (message: ChatMessage) => {
        queryClient.setQueryData<ChatSession[]>(queryKeys.chat.sessions(repositoryId), (old = []) => old.map(session =>
          session.id === activeSession ? { ...session, lastMessagePreview: message.content.replace(/\s+/g, " ").slice(0, 160), lastMessageAt: message.createdAt } : session
        ).sort((a, b) => Date.parse(b.lastMessageAt ?? b.createdAt) - Date.parse(a.lastMessageAt ?? a.createdAt)));
      };
      await streamChatMessage(activeSession, content, {
        signal: request.signal,
        onUserMessage: message => {
          queryClient.setQueryData<ChatMessage[]>(key, (old = []) => [
            ...old.filter(item => item.id !== optimisticId && item.id !== message.id), message,
          ]);
          updatePreview(message);
        },
        onToken: token => setStreamingText(previous => previous + token),
        onAssistantMessage: message => {
          updatePreview(message);
          queryClient.setQueryData<ChatMessage[]>(key, (old = []) => [...old.filter(item => item.id !== message.id), message]);
          setStreamingText("");
        },
      });
      return true;
    } catch (error) {
      if (!request.signal.aborted) setError(getChatError(error));
      if (activeSession) {
        const key = queryKeys.chat.messages(activeSession);
        queryClient.setQueryData<ChatMessage[]>(key, (old = []) => old.filter(item => item.id !== optimisticId));
        void queryClient.invalidateQueries({ queryKey: key });
      }
      return false;
    } finally {
      controller.current = null;
      setSending(false);
      setStreamingText("");
    }
  }
  return { send, isSending, streamingText, error, clearError: () => setError(null) };
}
