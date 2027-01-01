import { PhotoError, photoIn, type PhotoProblem } from "./take";

type Listeners = {
  /** Something that could be a photo is being dragged over the page, or not anymore. */
  onOver(isOver: boolean): void;
  onPhoto(photo: File): void;
  onProblem(problem: PhotoProblem): void;
};

/** Takes photos that are dropped anywhere on the page, or pasted. Returns how to stop. */
export function catchPhotos({ onOver, onPhoto, onProblem }: Listeners, page: EventTarget = window): () => void {
  const stopping = new AbortController();
  let isOwn = false; // Someone drags a picture of this page.
  let under: EventTarget | null = null; // The last element the photo came over. To leave that one means to leave the page.

  const become = (next: EventTarget | null) => {
    const before = under;
    under = next;
    if ((next === null) !== (before === null)) onOver(next !== null);
  };
  const isOurs = ({ types }: DataTransfer) => !isOwn && (types.includes("Files") || types.includes("text/uri-list"));
  const open = (event: Event, data: DataTransfer) => {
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
  };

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
    if (isOurs(event.dataTransfer!)) open(event, event.dataTransfer!);
  });
  on<ClipboardEvent>("paste", (event) => open(event, event.clipboardData!));

  return () => {
    stopping.abort();
    become(null);
  };
}
