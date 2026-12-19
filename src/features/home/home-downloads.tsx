import { DownloadRow } from "@/components/download-row";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/domain/bytes";
import { isActive } from "@/domain/downloads";
import { useDownloads } from "@/state/downloads";
import { useLayout } from "@/state/layout";
import { Card, CardHead } from "./card";

/** The newest downloads, with the combined speed; the rest is on its page. */
export function HomeDownloads() {
  const downloads = useDownloads((s) => s.downloads);
  const speed = downloads.reduce(
    (sum, d) =>
      sum + (d.state.state === "running" ? d.state.bytesPerSecond : 0),
    0,
  );
  const shown = [...downloads].reverse().slice(0, 4);
  return (
    <Card label="Downloads">
      <CardHead
        title="Downloads"
        note={
          downloads.some((d) => isActive(d.state)) && speed > 0
            ? `${formatBytes(speed)}/s`
            : undefined
        }
      >
        <Button
          variant="ghost"
          className="h-6 px-2 text-foreground-2"
          onClick={() => useLayout.getState().showSection("downloads")}
        >
          {downloads.length > shown.length ? `All ${downloads.length}` : "Open"}
        </Button>
      </CardHead>
      {shown.length === 0 ? (
        <p className="m-0 px-3.5 py-3.5 text-muted-foreground">
          Nothing downloading. Models you get in Discover show up here.
        </p>
      ) : (
        <ul className="m-0 list-none p-0">
          {shown.map((download) => (
            <li
              key={download.id}
              className="border-t px-3.5 py-2.5 first:border-t-0"
            >
              <DownloadRow download={download} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
