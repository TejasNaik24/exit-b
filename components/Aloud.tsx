"use client";

import { createContext, type ReactNode, use, useCallback, useEffect, useState } from "react";

/** news: what has changed on the page. aside: something short that shouldn't make it say the news again. */
type Channel = "news" | "aside";

const AloudContext = createContext<((channel: Channel, text: string) => void) | null>(null);

/** What a screen reader says by itself. Both places are there from the start, because many only notice new text in one they already know. */
export function Aloud({ children }: { children: ReactNode }) {
  const [texts, setTexts] = useState({ news: "", aside: "" });
  const say = useCallback((channel: Channel, text: string) => setTexts((now) => (now[channel] === text ? now : { ...now, [channel]: text })), []);
  return (
    <AloudContext value={say}>
      {children}
      <p role="status" className="sr-only">{texts.news}</p>
      <p role="status" className="sr-only">{texts.aside}</p>
    </AloudContext>
  );
}

/** Says a text, and every new one after it. Nothing for an empty one. */
export function useAloud(text: string, channel: Channel = "news") {
  const say = use(AloudContext);
  useEffect(() => {
    say?.(channel, text);
    return () => say?.(channel, "");
  }, [say, channel, text]);
}
