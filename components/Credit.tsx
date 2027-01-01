import type { Sample } from "@/lib/samples";

/** Who took a sample's photo, and what we changed. The licenses ask for all of it. Opens in a new tab, so nobody loses their map. */
export function Credit({ credit: { author, source, license, changes } }: Pick<Sample, "credit">) {
  return (
    <>
      Photo by <a href={source} target="_blank" rel="noreferrer">{author}</a>, <a href={license.url} target="_blank" rel="noreferrer">{license.name}</a>, {changes}.
    </>
  );
}
