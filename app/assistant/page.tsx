"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { Nav } from "@/app/components/nav";
import { PantherEyes } from "@/app/components/panther-motif";
import { AiEngineDisclaimer } from "@/app/components/ai-engine-disclaimer";

import { recentYandeHistory, YANDE_CHAT_MAX_MESSAGE, type YandeMessage } from "@/lib/yande/conversation";

type ChatMessage = YandeMessage & { sources?: { url: string; title: string }[]; webStatus?: string };

const QUICK_PROMPTS = [
  "Help me plan my first week of social posts for a new business.",
  "Turn my idea into a simple project plan.",
  "Explain how an online store takes and tracks an order.",
  "Help me outline a grant application.",
];

export default function AssistantPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signInRequired, setSignInRequired] = useState(false);
  const inFlight = useRef(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  async function sendMessage(text: string) {
    const content = text.trim();
    if (!content || content.length > YANDE_CHAT_MAX_MESSAGE || inFlight.current) return;
    inFlight.current = true;
    setPending(content);
    setError(null);
    setSignInRequired(false);
    setInput("");
    try {
      const res = await fetch("/api/yande/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, history: recentYandeHistory(messages, content.length) }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) setSignInRequired(true);
      if (!res.ok || typeof data?.reply !== "string" || !data.reply.trim()) {
        throw new Error(typeof data?.error === "string" ? data.error : "Yande could not finish that reply.");
      }
      setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: data.reply, sources: data.sources, webStatus: data.webStatus }]);
    } catch (cause) {
      setInput(content);
      setError(cause instanceof Error ? cause.message : "Yande couldn't connect. Try again.");
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <div className="min-h-screen bg-warm-ivory flex flex-col">
      <Nav />

      <div className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 flex flex-col py-8">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center mb-4">
            <PantherEyes size={64} />
          </div>
          <h1 className="font-display text-3xl font-bold text-ink mb-2">
            Chat with Yande
          </h1>
          <p className="text-muted text-sm max-w-md mx-auto">
            Ask questions, develop ideas, draft content, and follow up in the same conversation.
          </p>
        </div>

        <div className="mb-6">
          <AiEngineDisclaimer compact />
        </div>

        {/* Quick prompts — shown when no messages */}
        {messages.length === 0 && !pending && !error && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                onClick={() => sendMessage(prompt)}
                className="text-left text-sm text-ink bg-white border border-border rounded-xl px-4 py-3 hover:border-gold hover:text-deep-green transition-colors leading-snug"
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        {/* Messages */}
        {(messages.length > 0 || pending) && (
          <div className="flex-1 space-y-4 mb-6 overflow-y-auto">
            {messages.map((msg, i) => (
              <div
                key={i}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] break-words rounded-2xl px-5 py-3.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-deep-green text-ivory"
                      : "bg-white border border-border text-ink"
                  }`}
                >
                  <p>{msg.content}</p>
                  {msg.sources?.length ? <ul aria-label="Web sources" className="mt-3 list-disc space-y-1 pl-4 text-xs">
                    {msg.sources.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer" className="underline">{source.title}</a></li>)}
                  </ul> : null}
                  {msg.webStatus === "unavailable" && <p className="mt-2 text-xs text-muted">Live search was unavailable. This answer has no verified web sources.</p>}

                </div>
              </div>
            ))}
            {pending && <>
              <p className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-deep-green px-5 py-3.5 text-sm text-ivory">{pending}</p>
              <p role="status" className="text-sm text-muted">Yande is thinking…</p>
            </>}
            <div ref={bottomRef} />
          </div>
        )}

        {/* Input */}
        <div className="mt-auto">
          {error && (
            <p role="alert" className="mb-3 text-sm text-ink">{error} {signInRequired && <Link className="underline" href="/login?next=/assistant">Sign in</Link>}</p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex gap-3"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={pending !== null}
              maxLength={YANDE_CHAT_MAX_MESSAGE}
              aria-label="Message Yande"
              placeholder="Ask Yande a question…"
              className="min-w-0 flex-1 bg-white border border-border rounded-xl px-4 py-3 text-sm text-ink placeholder:text-muted/60 focus:outline-none focus:border-gold disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!input.trim() || pending !== null}
              className="bg-deep-green text-ivory font-bold px-5 py-3 rounded-xl hover:bg-mid-green transition-colors disabled:opacity-40"
            >
              Send
            </button>
          </form>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span>Messages go to the AI provider. Chat history resets on reload. Web results are linked when available.</span>
            {messages.length > 0 && <button type="button" disabled={pending !== null} className="underline" onClick={() => { setMessages([]); setInput(""); setError(null); setSignInRequired(false); }}>New chat</button>}
            <Link href="/code" className="underline">Open Kebu Code</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
