import { useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { growthText, km2, plain, yearText } from "./growth";

/** The headline of the Time Machine: one year, one number, one sentence. */
export function GrowthCard({ compact = false }: { compact?: boolean }) {
  const { data } = useTimeline();
  const tl = useMapStore((s) => s.timeline);
  const series = data?.series.find((s) => s.id === tl.seriesId && s.available);
  const epoch = series?.epochs.find((e) => e.id === tl.epochId);
  const words = series
    ? plain(series)
    : { title: "Hyderabad today", text: "Today's roads, lakes and parks from OpenStreetMap." };
  const projected = epoch?.method === "simulated";
  const growth = series && epoch ? growthText(series, epoch) : null;
  const colour = projected ? "text-simulated" : "text-historical";

  return (
    <section aria-labelledby="module-title" className={compact ? "space-y-1" : "space-y-3"}>
      <h1 id="module-title" className="text-[17px] leading-snug font-semibold text-ink-1">
        {words.title}
      </h1>
      {epoch && tl.compare === "off" && (
        <div className={compact ? "flex items-end gap-3" : ""}>
          <p
            className={`leading-none font-semibold tracking-tight ${colour} ${
              compact ? "text-[34px]" : "text-[56px]"
            }`}
          >
            {yearText(epoch)}
          </p>
          {epoch.built_up_m2 != null && (
            <p
              className={`leading-snug text-ink-1 ${compact ? "text-[13px]" : "mt-2 text-[15px]"}`}
            >
              About <strong>{km2(epoch.built_up_m2)}</strong> built on
              {growth && <span className="block text-[13px] text-ink-2">{growth}</span>}
            </p>
          )}
        </div>
      )}
      {projected && (
        <p className="text-[13px] font-medium text-simulated">A projection, not something seen.</p>
      )}
      {!compact && (
        <>
          <p className="text-[14px] leading-relaxed text-ink-2">
            {projected ? words.text.replace("Gold", "Violet") : words.text}
          </p>
          {series?.id === "worldcover" && (
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]" aria-label="Colour key">
              {series.legend.map((item) => (
                <li key={item.label} className="flex items-center gap-2 text-ink-1">
                  <span
                    className="h-3 w-3 shrink-0 rounded-sm"
                    style={{ background: item.color }}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          )}
          {series && (
            <p className="text-[12.5px] leading-relaxed text-ink-3">
              The roads and lakes drawn on top are today&apos;s, to help you find your way.
            </p>
          )}
        </>
      )}
    </section>
  );
}
