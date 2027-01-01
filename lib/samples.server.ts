import apartments from "../public/samples/apartments/reading.json";
import apartmentsPicture from "../public/samples/apartments/picture.json";
import hotel from "../public/samples/hotel/reading.json";
import hotelPicture from "../public/samples/hotel/picture.json";
import office from "../public/samples/office/reading.json";
import officePicture from "../public/samples/office/picture.json";
import { type Directions, directionsOf } from "./directions";
import type { Picture } from "./floor/types";
import { planOf } from "./motion/ways";
import { SAMPLES, type SampleId } from "./samples";
import type { Sign } from "./sign/schema";

// Only for the server, because of the big files. The browser gets the words and nothing else.

export type Answers = { normal: Directions | null; blocked: Directions | null; noStairs: Directions | null };

const FILES = { hotel: [hotel, hotelPicture], apartments: [apartments, apartmentsPicture], office: [office, officePicture] };

/** The directions of each sample, so the landing page has them before its floor is there. */
export const SAMPLE_ANSWERS = Object.fromEntries(SAMPLES.map(({ id, photo }) => {
  const [sign, picture] = FILES[id] as unknown as [Sign, Picture];
  const plan = planOf({ sign, size: photo, picture });
  return [id, {
    normal: directionsOf(plan, { isBlocked: false, noStairs: false }),
    blocked: directionsOf(plan, { isBlocked: true, noStairs: false }),
    noStairs: directionsOf(plan, { isBlocked: false, noStairs: true }),
  }];
})) as Record<SampleId, Answers>;
