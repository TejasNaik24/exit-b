import type { Picture } from "./floor/types";
import type { Sign } from "./sign/schema";

// Three real signs with saved readings, so anyone can try Exit B without a map and without using a reading.
// `npm run samples` builds the files in public/samples.

export type SampleId = "hotel" | "apartments" | "office";

type Image = { src: string; width: number; height: number };

export type Sample = {
  id: SampleId;
  name: string;
  photo: Image;
  thumb: Image;
  /** This share of the photo, at its top, only shows a title that was cut in half when it was taken. */
  cut: number;
  credit: {
    author: string;
    source: string;
    license: { name: string; url: string };
    /** What we changed about the picture. The licenses ask for this. */
    changes: string;
  };
};

const images = (id: SampleId, width: number, height: number) => ({
  photo: { src: `/samples/${id}/photo.jpg`, width, height },
  thumb: { src: `/samples/${id}/thumb.jpg`, width: 480, height: 320 },
});

export const SAMPLES: Sample[] = [
  {
    id: "hotel",
    name: "Hotel, Japan",
    ...images("hotel", 1600, 900),
    cut: 0.048,
    credit: {
      author: "David McKelvey",
      source: "https://commons.wikimedia.org/wiki/File:%E9%81%BF%E9%9B%A3%E7%B5%8C%E8%B7%AF_%283734667478%29.jpg",
      license: { name: "CC BY 2.0", url: "https://creativecommons.org/licenses/by/2.0/" },
      changes: "made smaller, and redrawn in 3D",
    },
  },
  {
    id: "apartments",
    name: "Apartments, US",
    ...images("apartments", 1024, 688),
    cut: 0.03,
    credit: {
      author: "Payton Chung",
      source: "https://www.flickr.com/photos/41813589@N00/54225498748",
      license: { name: "CC BY 2.0", url: "https://creativecommons.org/licenses/by/2.0/" },
      changes: "compressed, and redrawn in 3D",
    },
  },
  {
    id: "office",
    name: "Office, Sweden",
    ...images("office", 800, 416),
    cut: 0,
    credit: {
      author: "Ryark.se",
      source: "https://commons.wikimedia.org/wiki/File:Swedish_Evacuation_Plan_by_Ryark.png",
      license: { name: "CC BY-SA 3.0", url: "https://creativecommons.org/licenses/by-sa/3.0/" },
      changes: "bottom cut off, and redrawn in 3D",
    },
  },
];

export const findSample = (id: string | null): Sample | undefined => SAMPLES.find((sample) => sample.id === id);

/** The reading saved with a sample. It has already been checked. */
export const loadReading = (id: SampleId, signal?: AbortSignal) => load<Sign>(id, "reading.json", signal);

/** What our own code found in the photo of a sample. */
export const loadPicture = (id: SampleId, signal?: AbortSignal) => load<Picture>(id, "picture.json", signal);

/** The photo itself, to build the floor from or to have it read live. */
export const loadPhoto = (id: SampleId, signal?: AbortSignal) => get(id, "photo.jpg", signal).then((answer) => answer.blob());

const load = async <T>(id: SampleId, file: string, signal?: AbortSignal): Promise<T> => (await get(id, file, signal)).json();

async function get(id: SampleId, file: string, signal?: AbortSignal): Promise<Response> {
  const answer = await fetch(`/samples/${id}/${file}`, { signal });
  if (!answer.ok) throw new Error(`${file} is missing for the sample "${id}"`);
  return answer;
}
