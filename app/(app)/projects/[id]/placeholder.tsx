import { Bar } from "@/components/shell/skeleton";

/** A project's own page: its name and controls, boxes of cards, and the days along the bottom. */
export default function ProjectLoading() {
  return (
    <div className="map-page flex min-h-0 flex-1 flex-col px-0.5">
      <div className="mb-2 flex h-[42px] shrink-0 items-center gap-3.5">
        <Bar className="h-6 w-44" />
        <Bar className="ml-auto h-8 w-72 max-lg:hidden" />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[7, 4, 6, 3, 5, 2, 4, 3].map((cards, i) => (
          <div
            key={i}
            className="flex flex-col gap-1.5 overflow-hidden rounded-[14px] bg-surface2/50 p-2.5"
          >
            <Bar className="mb-1 h-4 w-20" />
            {Array.from({ length: cards }, (_, n) => (
              <Bar key={n} className="h-7 shrink-0 rounded-lg" />
            ))}
          </div>
        ))}
      </div>
      <div className="flex h-[74px] shrink-0 items-center gap-1.5">
        {Array.from({ length: 10 }, (_, i) => (
          <Bar
            key={i}
            className="h-[58px] flex-1 rounded-xl max-lg:[&:nth-child(n+6)]:hidden"
          />
        ))}
      </div>
    </div>
  );
}
