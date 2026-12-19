import {
  DownloadIcon,
  HardDriveIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react";
import type { ComponentType } from "react";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SettingsPanel } from "@/features/settings/settings-panel";
import { isSection, type Section, useLayout } from "@/state/layout";

type SectionInfo = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
};

const SECTION_INFO: Record<Section, SectionInfo> = {
  browse: {
    label: "Browse",
    icon: DownloadIcon,
    title: "Browse and download",
    description:
      "Public GGUF models from the curated list or Hugging Face, downloaded with progress, cancel and integrity checks.",
  },
  library: {
    label: "Local models",
    icon: HardDriveIcon,
    title: "Local models",
    description:
      "The weights in your models folder, their sizes, and a way to delete the ones you no longer use.",
  },
  server: {
    label: "Server",
    icon: ServerIcon,
    title: "Inference server",
    description:
      "Start llama-server with a model and flags, follow its logs, and stop it to free RAM and VRAM.",
  },
  settings: {
    label: "Settings",
    icon: SettingsIcon,
    title: "Settings",
    description: "Where models are stored and how the server listens.",
  },
};

export function App() {
  const section = useLayout((s) => s.section);
  const showSection = useLayout((s) => s.showSection);

  return (
    <main className="flex h-screen flex-col bg-background text-foreground">
      <Tabs
        value={section}
        onValueChange={(value) => {
          if (isSection(value)) showSection(value);
        }}
        className="flex flex-1 flex-col gap-0"
      >
        <header className="flex items-center gap-4 border-b px-4 py-2">
          <h1 className="font-medium">Dockyard</h1>
          <TabsList>
            {Object.entries(SECTION_INFO).map(([key, info]) => (
              <TabsTrigger key={key} value={key}>
                <info.icon className="size-4" />
                {info.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </header>
        {Object.entries(SECTION_INFO).map(([key, info]) => (
          <TabsContent key={key} value={key} className="p-6">
            {key === "settings" ? (
              <SettingsPanel />
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle>{info.title}</CardTitle>
                  <CardDescription>{info.description}</CardDescription>
                </CardHeader>
              </Card>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </main>
  );
}
