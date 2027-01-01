"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, use, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { addressOf, arrive } from "@/lib/reading/address";
import { createSession, isAsking, type Session, type SessionState } from "@/lib/reading/session";
import { findSample } from "@/lib/samples";

const SessionContext = createContext<Session | null>(null);

/** Holds the one open map for the landing page and the app. So it's still there after a visit to the other one. `session`: another one, to try things out. */
export function MapSession({ session: given, children }: { session?: Session; children: ReactNode }) {
  const [session] = useState(() => given ?? createSession());
  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("useSession needs a MapSession around it");
  return session;
}

/** What's open right now. */
export function useOpenMap(): SessionState {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, session.state, session.state);
}

/** For /map only: opens the sample its address names. Put it inside a <Suspense>, because it reads the address. */
export function useAddress(): { asked: string | null; newMap(): void } {
  const session = useSession();
  const router = useRouter();
  const asked = findSample(useSearchParams().get("sample"))?.id ?? null;
  useLayoutEffect(() => {
    const todo = arrive(asked, session.state());
    if (todo === "close") session.close();
    if (todo === "open" || todo === "stay") session.openSample(asked!); // With a live reading going on, it says why it can't.
    if (todo === "stay") router.replace(addressOf(session.state()), { scroll: false });
  }, [asked, session, router]);
  return {
    asked,
    newMap() {
      session.close();
      if (asked) router.push("/map");
    },
  };
}

/** Opens someone's photo, from any page. */
export function useOpenPhoto(): (photo: Blob) => void {
  const session = useSession();
  const router = useRouter();
  const isInApp = usePathname() === "/map";
  return async (photo) => {
    if (!isInApp) {
      if (!isAsking(session.state())) session.close(); // Or the last floor would show up again until the photo is ready.
      router.push(addressOf(session.state())); // A live reading of a sample goes on, and its address belongs to it.
    }
    const isOpen = await session.openPhoto(photo);
    if (isOpen && location.pathname === "/map" && location.search) router.push("/map"); // The sample is gone, so its name goes, too.
  };
}
