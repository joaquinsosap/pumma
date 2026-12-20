import { Bar, Panel, PanelHead, Row } from "@/components/shell/skeleton";

export default function DailyLoading() {
  return (
    <div className="skeleton-hold @container min-h-0 flex-1 overflow-hidden">
      <div className="animate-pulse">
        <div className="mb-4 flex items-center justify-between border-y-2 border-border py-3">
          <div className="w-1/2">
            <Bar className="mb-2 h-3 w-24" />
            <Bar className="h-9 w-full max-w-60 sm:h-14" />
          </div>
          <Bar className="h-9 w-24" />
        </div>
        <div className="grid gap-4 @[660px]:grid-cols-[1.2fr_1fr] @[930px]:grid-cols-[1fr_1.5fr_1fr]">
          {[6, 4, 3].map((rows, i) => (
            <Panel key={rows} className={i === 2 ? "@[930px]:col-start-1 @[930px]:row-start-1" : ""}>
              <PanelHead wide />
              {Array.from({ length: rows }, (_, j) => (
                <Row key={j} width={`${72 - j * 6}%`} />
              ))}
            </Panel>
          ))}
        </div>
      </div>
    </div>
  );
}
