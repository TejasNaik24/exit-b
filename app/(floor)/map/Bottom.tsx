import { Credit } from "@/components/Credit";
import type { Sample } from "@/lib/samples";
import { NOTICES } from "@/lib/words";

/** Words at the very bottom that always have to be there. */
export const Bottom = ({ sample }: { sample: Sample | null }) => (
  <div className="bottom">
    <p className="practice">{NOTICES.practice}</p>
    {sample && <p className="fine links"><Credit {...sample} /></p>}
  </div>
);
