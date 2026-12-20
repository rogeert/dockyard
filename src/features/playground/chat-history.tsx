import {
  EllipsisIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  SplitViewListBody,
  SplitViewListHeader,
} from "@/components/split-view";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  type ChatGroup,
  type ChatSummary,
  cleanTitle,
  filterChats,
  formatChatTime,
  groupChats,
} from "@/domain/chats";
import { formatShortcut } from "@/domain/shortcuts";
import { isMac } from "@/lib/platform";
import {
  useChats,
  useDeleteAllChats,
  useDeleteChat,
  useOpenChat,
  useRenameChat,
} from "@/queries/chats";
import { usePlayground } from "@/state/playground";

const NEW_CHAT_KEYS = ["Mod", "N"] as const;
const FIND_KEYS = ["Mod", "F"] as const;

type ChatHistoryContextValue = {
  chats: ChatSummary[];
  groups: ChatGroup[];
  loading: boolean;
  error: string | null;
  reload: () => void;
  currentId: string | null;
  query: string;
  setQuery: (query: string) => void;
  open: (id: string) => void;
  newChat: () => void;
  renamingId: string | null;
  startRename: (id: string) => void;
  commitRename: (id: string, title: string) => void;
  cancelRename: () => void;
  askDelete: (chat: ChatSummary) => void;
  askDeleteAll: () => void;
  /** A failed open, rename or delete, shown once above the list. */
  notice: string | null;
  /** Where focus goes when a dialog or rename ends. */
  listRef: RefObject<HTMLDivElement | null>;
  filterRef: RefObject<HTMLInputElement | null>;
};

const ChatHistoryContext = createContext<ChatHistoryContextValue | null>(null);

function useChatHistory(): ChatHistoryContextValue {
  const context = use(ChatHistoryContext);
  if (!context) {
    throw new Error("ChatHistory parts must be inside <ChatHistory>.");
  }
  return context;
}

/**
 * The saved chats beside the conversation. The root owns the filter, the
 * rename in progress and the delete confirmations; the caller arranges the
 * header and the list.
 */
export function ChatHistory({ children }: { children: ReactNode }) {
  const list = useChats();
  const currentId = usePlayground((s) => s.chat?.id ?? null);
  const open = useOpenChat();
  const rename = useRenameChat();
  const remove = useDeleteChat();
  const removeAll = useDeleteAllChats();
  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [pending, setPending] = useState<ChatSummary | null>(null);
  const [pendingAll, setPendingAll] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);

  const chats = list.data ?? [];
  const groups = groupChats(filterChats(chats, query), Date.now());
  const failure = open.error ?? rename.error ?? remove.error ?? null;

  const newChat = () => usePlayground.getState().newChat();

  // Ctrl or Cmd N starts a chat and Ctrl or Cmd F finds one, while this
  // screen is open.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod || event.shiftKey || event.altKey) return;
      if (event.key === "n") {
        event.preventDefault();
        usePlayground.getState().newChat();
      } else if (event.key === "f") {
        event.preventDefault();
        filterRef.current?.focus();
        filterRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const focusRow = (id: string) =>
    requestAnimationFrame(() =>
      listRef.current
        ?.querySelector<HTMLElement>(`[data-chat-id="${CSS.escape(id)}"]`)
        ?.focus(),
    );

  const value: ChatHistoryContextValue = {
    chats,
    groups,
    loading: list.isPending,
    error: list.error?.message ?? null,
    reload: () => void list.refetch(),
    currentId,
    query,
    setQuery,
    open: (id) => {
      if (id !== usePlayground.getState().chat?.id) open.mutate(id);
    },
    newChat,
    renamingId,
    startRename: (id) => {
      rename.reset();
      setRenamingId(id);
    },
    commitRename: (id, title) => {
      const clean = cleanTitle(title);
      const current = chats.find((chat) => chat.id === id);
      setRenamingId(null);
      focusRow(id);
      if (clean && clean !== current?.title)
        rename.mutate({ id, title: clean });
    },
    cancelRename: () => {
      const id = renamingId;
      setRenamingId(null);
      if (id) focusRow(id);
    },
    askDelete: (chat) => {
      remove.reset();
      setPending(chat);
    },
    askDeleteAll: () => {
      removeAll.reset();
      setPendingAll(true);
    },
    notice: failure ? failure.message : null,
    listRef,
    filterRef,
  };

  return (
    <ChatHistoryContext value={value}>
      {children}
      <AlertDialog
        open={pending !== null}
        onOpenChange={(next) => {
          if (!next && !remove.isPending) setPending(null);
        }}
      >
        <AlertDialogContent finalFocus={listRef}>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-extrabold tracking-tight">
              Delete this chat?
            </AlertDialogTitle>
            <AlertDialogDescription>
              “{pending?.title}” is deleted from this computer. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.error ? (
            <p role="alert" className="text-destructive text-sm">
              {remove.error.message}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (!pending) return;
                remove.mutate(pending.id, {
                  onSuccess: () => setPending(null),
                });
              }}
            >
              {remove.isPending ? "Deleting…" : "Delete chat"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={pendingAll}
        onOpenChange={(next) => {
          if (!next && !removeAll.isPending) setPendingAll(false);
        }}
      >
        <AlertDialogContent finalFocus={filterRef}>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-extrabold tracking-tight">
              Delete all chats?
            </AlertDialogTitle>
            <AlertDialogDescription>
              All {chats.length} {chats.length === 1 ? "chat is" : "chats are"}{" "}
              deleted from this computer. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeAll.error ? (
            <p role="alert" className="text-destructive text-sm">
              {removeAll.error.message}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeAll.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={removeAll.isPending}
              onClick={() =>
                removeAll.mutate(undefined, {
                  onSuccess: () => setPendingAll(false),
                })
              }
            >
              {removeAll.isPending ? "Deleting…" : "Delete all chats"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ChatHistoryContext>
  );
}

/** The title, New chat, the options menu and the filter. */
export function ChatHistoryHeader() {
  const { chats, query, setQuery, newChat, askDeleteAll, filterRef } =
    useChatHistory();
  return (
    <SplitViewListHeader title="Playground" count={chats.length || undefined}>
      <div className="flex items-center gap-1.5">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                className="h-[34px] flex-1 rounded-md"
                aria-keyshortcuts={isMac ? "Meta+N" : "Control+N"}
                onClick={newChat}
              />
            }
          >
            <MessageSquarePlusIcon />
            New chat
          </TooltipTrigger>
          <TooltipContent>
            Start a new chat
            <Kbd>{formatShortcut(NEW_CHAT_KEYS, isMac)}</Kbd>
          </TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="icon"
                aria-label="Chat options"
                className="size-[34px] rounded-md"
              />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            <DropdownMenuItem
              variant="destructive"
              disabled={chats.length === 0}
              onClick={askDeleteAll}
            >
              <Trash2Icon />
              Delete all chats
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="relative">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 size-[15px] -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={filterRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter chats"
          aria-label="Filter chats"
          aria-keyshortcuts={isMac ? "Meta+F" : "Control+F"}
          className="h-[34px] bg-pane pr-14 pl-8"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
          {formatShortcut(FIND_KEYS, isMac)}
        </kbd>
      </div>
    </SplitViewListHeader>
  );
}

/** The chats, grouped by day, with their empty, loading and error states. */
export function ChatHistoryList() {
  const {
    chats,
    groups,
    loading,
    error,
    reload,
    query,
    notice,
    listRef,
    currentId,
  } = useChatHistory();
  const now = Date.now();
  // Only one row is a tab stop; arrows move between the rest.
  const firstId = groups[0]?.chats[0]?.id ?? null;
  const stopId = groups.some((g) => g.chats.some((c) => c.id === currentId))
    ? currentId
    : firstId;

  const onKeyDown = (event: KeyboardEvent) => {
    const rows = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-chat-id]") ??
        []),
    ];
    const at = rows.findIndex((row) => row === document.activeElement);
    if (at === -1) return;
    let next = -1;
    if (event.key === "ArrowDown") next = Math.min(rows.length - 1, at + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    if (next === -1) return;
    event.preventDefault();
    rows[next]?.focus();
  };

  return (
    <SplitViewListBody>
      {notice ? (
        <p
          role="alert"
          className="border-b bg-destructive-soft px-4 py-2 text-destructive text-xs"
        >
          {notice}
        </p>
      ) : null}
      {loading ? (
        <div aria-busy="true" className="flex flex-col gap-3 px-4 py-3">
          {[0, 1, 2, 3, 4].map((n) => (
            <div key={n} className="flex flex-col gap-1.5">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-start gap-2 px-4 py-[18px]">
          <p role="alert" className="text-destructive text-sm leading-normal">
            Could not read your chats. {error}
          </p>
          <Button size="sm" variant="outline" onClick={reload}>
            Try again
          </Button>
        </div>
      ) : chats.length === 0 ? (
        <p className="px-4 py-[18px] text-muted-foreground leading-normal">
          No chats yet. A chat is saved on this computer once you send a
          message, and you can read it here even when the server is stopped.
        </p>
      ) : groups.length === 0 ? (
        <p className="px-4 py-[18px] text-muted-foreground leading-normal">
          No chats match “{query}”.
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: forwards arrow keys from the rows inside it */}
      <div ref={listRef} onKeyDown={onKeyDown}>
        {groups.map((group) => (
          <section key={group.label} aria-label={group.label}>
            <h2 className="sticky top-0 z-10 border-b bg-background px-4 pt-2.5 pb-1.5 font-medium text-muted-foreground text-xs">
              {group.label}
            </h2>
            <ul>
              {group.chats.map((chat) => (
                <ChatRow
                  key={chat.id}
                  chat={chat}
                  now={now}
                  tabStop={chat.id === stopId}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SplitViewListBody>
  );
}

function ChatRow({
  chat,
  now,
  tabStop,
}: {
  chat: ChatSummary;
  now: number;
  tabStop: boolean;
}) {
  const { currentId, open, renamingId, startRename, askDelete } =
    useChatHistory();
  const current = chat.id === currentId;

  if (renamingId === chat.id) {
    return (
      <li className="border-b bg-accent-soft px-3 py-2">
        <RenameField chat={chat} />
      </li>
    );
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "F2") {
      event.preventDefault();
      startRename(chat.id);
    } else if (event.key === "Delete" || (isMac && event.key === "Backspace")) {
      event.preventDefault();
      askDelete(chat);
    }
  };

  return (
    <li className="group/row relative border-b [contain-intrinsic-size:auto_56px] [content-visibility:auto]">
      <button
        type="button"
        data-chat-id={chat.id}
        aria-current={current ? "true" : undefined}
        tabIndex={tabStop ? 0 : -1}
        onClick={() => open(chat.id)}
        onKeyDown={onKeyDown}
        className="flex w-full flex-col gap-0.5 px-4 py-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current=true]:bg-accent-soft"
      >
        <span className="truncate pr-7 font-semibold">{chat.title}</span>
        <span className="flex items-center gap-2 text-muted-foreground text-xs">
          <span className="min-w-0 flex-1 truncate">
            {chat.model ?? "No reply yet"}
          </span>
          <span className="shrink-0 tabular-nums">
            {formatChatTime(chat.updatedAt, now)}
          </span>
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Options for ${chat.title}`}
              tabIndex={tabStop ? 0 : -1}
              className="absolute top-2 right-2.5 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => startRename(chat.id)}>
            <PencilIcon />
            Rename
            <DropdownMenuShortcut>F2</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => askDelete(chat)}
          >
            <Trash2Icon />
            Delete
            <DropdownMenuShortcut>{isMac ? "⌫" : "Del"}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/** Renames in place: Enter or leaving the field saves, Esc cancels. */
function RenameField({ chat }: { chat: ChatSummary }) {
  const { commitRename, cancelRename } = useChatHistory();
  const [value, setValue] = useState(chat.title);
  // Set once the person ends the edit, so leaving the field does not repeat it.
  const done = useRef(false);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save) commitRename(chat.id, value);
    else cancelRename();
  };

  return (
    <Input
      autoFocus
      value={value}
      maxLength={200}
      aria-label="Chat title"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(true);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(false);
        }
      }}
      className="h-8 bg-background"
    />
  );
}
