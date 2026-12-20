import { FlaskConicalIcon } from "lucide-react";
import {
  ServerStartStop,
  useServerControl,
} from "@/components/server-controls";
import { SplitView, SplitViewList } from "@/components/split-view";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { AppShellPanel } from "@/features/shell/app-shell";
import { usePlayground } from "@/state/playground";
import { useServer } from "@/state/server";
import {
  ChatHistory,
  ChatHistoryHeader,
  ChatHistoryList,
} from "./chat-history";
import {
  Playground,
  PlaygroundHeader,
  PlaygroundModelSelect,
  PlaygroundOffline,
  PlaygroundOnline,
  PlaygroundTitle,
  usePlaygroundContext,
} from "./playground";
import { PlaygroundResume, PlaygroundSaveNotice } from "./playground-bars";
import { PlaygroundComposer } from "./playground-composer";
import { PlaygroundMessages } from "./playground-messages";

export function PlaygroundScreen() {
  return (
    <SplitView>
      <ChatHistory>
        <SplitViewList label="Chat history">
          <ChatHistoryHeader />
          <ChatHistoryList />
        </SplitViewList>
      </ChatHistory>
      <AppShellPanel label="Playground">
        <Playground>
          <PlaygroundHeader>
            <PlaygroundTitle />
            <PlaygroundOnline>
              <PlaygroundModelSelect />
            </PlaygroundOnline>
          </PlaygroundHeader>
          <PlaygroundSaveNotice />
          <PlaygroundOnline>
            <PlaygroundMessages />
            <PlaygroundComposer />
          </PlaygroundOnline>
          <PlaygroundOffline>
            <PlaygroundOfflineBody />
          </PlaygroundOffline>
        </Playground>
      </AppShellPanel>
    </SplitView>
  );
}

/** A saved chat stays readable; an empty one explains what to do. */
function PlaygroundOfflineBody() {
  const { hasMessages } = usePlaygroundContext();
  if (!hasMessages) return <PlaygroundStopped />;
  return (
    <>
      <PlaygroundMessages />
      <PlaygroundResume />
    </>
  );
}

const WORDS = {
  stopped: {
    title: "The server is not running",
    text: "Start it to try a model here. Your chats are saved on this computer, and you can read them from the list.",
  },
  starting: {
    title: "The server is starting",
    text: "The Playground opens as soon as the model is ready.",
  },
  stopping: {
    title: "The server is stopping",
    text: "Start it again once it has stopped.",
  },
  crashed: {
    title: "The server stopped unexpectedly",
    text: "Check the logs on the Server page, then start it again.",
  },
  running: { title: "", text: "" },
} as const;

/** Shown in place of the conversation while the server cannot answer. */
function PlaygroundStopped() {
  const status = useServer((s) => s.status);
  // A model sent here from Models is the one Start serves in one-model mode.
  const modelId = usePlayground((s) => s.modelId);
  const control = useServerControl(modelId);
  const words = WORDS[status.state];
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FlaskConicalIcon />
        </EmptyMedia>
        <EmptyTitle>{words.title}</EmptyTitle>
        <EmptyDescription>
          {status.state === "crashed" ? status.message : words.text}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <ServerStartStop control={control} />
        {control.error ? (
          <p role="alert" className="text-destructive text-sm">
            {control.error}
          </p>
        ) : null}
      </EmptyContent>
    </Empty>
  );
}
