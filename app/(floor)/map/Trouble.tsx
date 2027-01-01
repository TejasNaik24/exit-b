import { Logo, Quiet } from "@/components/daylight/parts";
import { useSession } from "@/components/MapSession";
import { Samples } from "@/components/Samples";
import { TakePhoto } from "@/components/TakePhoto";
import type { OpenMap } from "@/lib/reading/session";
import { type Help, readingProblem } from "@/lib/words";
import { Bottom } from "./Bottom";
import { photoAlt } from "./Reading";

/** The reading didn't work. No light comes from anywhere, but it's calm: what happened, and what to do. */
export function Trouble({ map, newMap }: { map: OpenMap; newMap(): void }) {
  const { title, text, help } = readingProblem(map.reading.error!);
  const { src, size } = map.photo;
  const ways = help.filter((each) => each !== "samples");
  return (
    <>
      <header className="header">
        <div className="name">
          <Logo />
          {map.sample && <p>{map.sample.name}</p>}
        </div>
        <Quiet onClick={newMap}>New map</Quiet>
      </header>
      <section className="trouble">
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="help">{ways.map((each, i) => <Way key={each} help={each} className={i === 0 ? "slab" : "plate"} />)}</div>
        {help.includes("samples") && <div className="samples"><h2>{ways.length > 0 ? "Or open a sample" : "Open a sample"}</h2><Samples /></div>}
      </section>
      <figure className="rejected">
        {/* eslint-disable-next-line @next/next/no-img-element -- It can be a photo that only this browser has. */}
        <img src={src} alt={photoAlt(map)} width={size.width} height={size.height} className="photo" />
      </figure>
      <Bottom sample={map.sample} />
    </>
  );
}

function Way({ help, className }: { help: Help; className: string }) {
  const session = useSession();
  if (help === "again") return <button type="button" className={className} onClick={session.again}>Try again</button>;
  return <TakePhoto className={className}>Take another photo</TakePhoto>;
}
