import { PhotoError, photoIn, type PhotoProblem } from "./take";

type Listeners = { onPhoto(photo: File): void; onProblem(problem: PhotoProblem): void };

/** Opens what was dropped or pasted, if it's a photo. */
function open(event: Event, data: DataTransfer, { onPhoto, onProblem }: Listeners) {
  try {
    const photo = photoIn(data);
    if (!photo) return;
    event.preventDefault();
    onPhoto(photo);
  } catch (error) {
    if (!(error instanceof PhotoError)) throw error;
    event.preventDefault();
    onProblem(error.code);
  }
}

/** Takes a pasted photo. Only for places that say what happens to it, because anyone can press the wrong keys. Returns how to stop. */
export function catchPaste(listeners: Listeners, page: EventTarget = window): () => void {
  const stopping = new AbortController();
  page.addEventListener("paste", (event) => open(event, (event as ClipboardEvent).clipboardData!, listeners), { signal: stopping.signal });
  return () => stopping.abort();
}

/** Takes photos that are dropped anywhere on the page. `onOver`: something that could be one is being dragged over it, or not anymore. Returns how to stop. */
export function catchDrops({ onOver, ...listeners }: Listeners & { onOver(isOver: boolean): void }, page: EventTarget = window): () => void {
  const stopping = new AbortController();
  let isOwn = false; // Someone drags a picture of this page.
  let under: EventTarget | null = null; // The last element the photo came over. To leave that one means to leave the page.

  const become = (next: EventTarget | null) => {
    const before = under;
    under = next;
    if ((next === null) !== (before === null)) onOver(next !== null);
  };
  const isOurs = ({ types }: DataTransfer) => !isOwn && (types.includes("Files") || types.includes("text/uri-list"));

  const on = <E extends Event>(type: string, listener: (event: E) => void) =>
    page.addEventListener(type, (event) => listener(event as E), { signal: stopping.signal });
  on("dragstart", () => (isOwn = true));
  on("dragend", () => (isOwn = false));
  on<DragEvent>("dragenter", (event) => {
    if (!isOurs(event.dataTransfer!)) return;
    event.preventDefault();
    become(event.target);
  });
  on<DragEvent>("dragover", (event) => {
    if (!isOurs(event.dataTransfer!)) return;
    event.preventDefault(); // Or the browser wouldn't let go of it here.
    event.dataTransfer!.dropEffect = "copy";
  });
  on("dragleave", ({ target }) => {
    if (target === under) become(null);
  });
  on<DragEvent>("drop", (event) => {
    become(null);
    if (isOurs(event.dataTransfer!)) open(event, event.dataTransfer!, listeners);
  });

  return () => {
    stopping.abort();
    become(null);
  };
}
