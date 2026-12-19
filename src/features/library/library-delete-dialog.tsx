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
import { formatBytes } from "@/domain/bytes";
import { partialName } from "@/domain/library";
import { isHeld } from "@/domain/model-status";
import { modelTitle } from "@/domain/models";
import { isRouter } from "@/domain/server";
import { useDeleteModel, useDeletePartial } from "@/queries/models";
import { useServer } from "@/state/server";
import { useLibrary } from "./library";

/** Confirms a delete, saying exactly what goes and how much space it frees. */
export function LibraryDeleteDialog() {
  const { pending, closeDelete, setNotice, gridRef, statusOf } = useLibrary();
  const deleteModel = useDeleteModel();
  const deletePartial = useDeletePartial();
  const busy = deleteModel.isPending || deletePartial.isPending;
  const error = deleteModel.error ?? deletePartial.error;

  const name =
    pending?.kind === "model"
      ? modelTitle(pending.model)
      : pending?.kind === "partial"
        ? partialName(pending.partial)
        : "";
  const size =
    pending?.kind === "model"
      ? pending.model.size
      : pending?.kind === "partial"
        ? pending.partial.size
        : 0;
  const fileCount = pending?.kind === "model" ? pending.model.files.length : 1;
  const held = pending?.kind === "model" && isHeld(statusOf(pending.model));
  // The router unloads a model before it is deleted; a server that serves
  // only this model has to be stopped first.
  const router = isRouter(useServer((s) => s.status));
  const blockedByServer = held && !router;

  const confirm = async () => {
    if (!pending) return;
    try {
      const result =
        pending.kind === "model"
          ? await deleteModel.mutateAsync(pending.model)
          : await deletePartial.mutateAsync(pending.partial.path);
      setNotice(`Removed ${name}. ${formatBytes(result.bytesFreed)} freed.`);
      closeDelete();
    } catch {
      // The error is shown in the dialog from the mutation state.
    }
  };

  return (
    <AlertDialog
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open && !busy) {
          closeDelete();
          deleteModel.reset();
          deletePartial.reset();
        }
      }}
    >
      <AlertDialogContent finalFocus={gridRef}>
        <AlertDialogHeader>
          <AlertDialogTitle className="font-extrabold tracking-tight">
            {pending?.kind === "partial"
              ? "Discard this partial download?"
              : `Remove ${name}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            This deletes {fileCount} {fileCount === 1 ? "file" : "files"} from
            your models folder and frees {formatBytes(size)}. They are deleted,
            not moved to the trash.
            {held && router
              ? " The model is loaded, so it is unloaded first."
              : ""}
            {blockedByServer
              ? " The server is serving this model: stop the server before removing it."
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error.message}
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={confirm}
            disabled={busy || blockedByServer}
          >
            {busy ? "Removing…" : `Remove, free ${formatBytes(size)}`}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
