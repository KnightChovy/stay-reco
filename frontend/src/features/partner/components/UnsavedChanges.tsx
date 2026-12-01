"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Save } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * Saves a form the way its own save button does. Resolves true once stored; false when it could not be (the form then
 * shows its own field errors), so leaving is cancelled.
 */
export type SaveChanges = () => Promise<boolean>;

type UnsavedChangesContextValue = {
  setDirty: (id: string, dirty: boolean, getSave?: () => SaveChanges | undefined) => void;
  /**
   * Resolves true when nothing is pending, or once the partner saved or dropped it in the dialog; false when they stay.
   * Await it before a tab, hotel or page switch.
   */
  confirmDiscard: () => Promise<boolean>;
};

const UnsavedChangesContext = createContext<UnsavedChangesContextValue | null>(null);

type Pending = { resolve: (proceed: boolean) => void };

/**
 * Guards the partner's unsaved form edits. Closing or reloading the browser tab asks the browser's own question; a tab
 * switch, a hotel switch or an in-app link opens a dialog: "Lưu và tiếp tục" (when every dirty form can save itself),
 * "Bỏ thay đổi" or "Ở lại". Forms register with `useUnsavedChanges(isDirty, save)`.
 */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const dirty = useRef(new Map<string, () => SaveChanges | undefined>());
  const [hasDirty, setHasDirty] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [saving, setSaving] = useState(false);
  // Snapshot of whether every dirty form can save, taken when the dialog opens.
  const [canSave, setCanSave] = useState(false);

  const setDirty = useCallback((id: string, isDirty: boolean, getSave?: () => SaveChanges | undefined) => {
    if (isDirty) dirty.current.set(id, getSave ?? (() => undefined));
    else dirty.current.delete(id);
    setHasDirty(dirty.current.size > 0);
  }, []);

  const confirmDiscard = useCallback(() => {
    if (dirty.current.size === 0) return Promise.resolve(true);
    setCanSave([...dirty.current.values()].every((getSave) => getSave() !== undefined));
    return new Promise<boolean>((resolve) =>
      setPending((previous) => {
        // A second request while the dialog is open (a double click) replaces the first, which stays put.
        previous?.resolve(false);
        return { resolve };
      }),
    );
  }, []);

  const finish = useCallback(
    (proceed: boolean) => {
      pending?.resolve(proceed);
      setPending(null);
    },
    [pending],
  );

  async function saveAndContinue() {
    setSaving(true);
    try {
      for (const getSave of [...dirty.current.values()]) {
        const save = getSave();
        if (!save || !(await save())) {
          finish(false);
          return;
        }
      }
      finish(true);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!hasDirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers show the prompt only when returnValue is set.
      event.returnValue = "";
    };

    // Next.js links navigate in their own click handler, which runs after this capture listener on the document: the
    // click is stopped here and the navigation replayed once the partner decides.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]");
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      // Other sites go through beforeunload; a hash on the same page keeps the form.
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmDiscard().then((proceed) => {
        if (proceed) router.push(`${url.pathname}${url.search}${url.hash}`);
      });
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [hasDirty, confirmDiscard, router]);

  const value = useMemo(() => ({ setDirty, confirmDiscard }), [setDirty, confirmDiscard]);
  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !saving) finish(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bạn có thay đổi chưa lưu</AlertDialogTitle>
            <AlertDialogDescription>
              {canSave
                ? "Lưu lại trước khi tiếp tục, hoặc bỏ các thay đổi này."
                : "Nếu tiếp tục, các thay đổi chưa lưu sẽ mất. Hãy ở lại để kiểm tra và lưu."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => finish(false)}>
              Ở lại
            </Button>
            <Button
              variant={canSave ? "ghost" : "destructive"}
              className={canSave ? "text-danger hover:text-danger" : undefined}
              disabled={saving}
              onClick={() => finish(true)}
            >
              Bỏ thay đổi
            </Button>
            {canSave && (
              <Button disabled={saving} onClick={() => void saveAndContinue()}>
                {saving ? <Spinner /> : <Save />}
                Lưu và tiếp tục
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </UnsavedChangesContext.Provider>
  );
}

function useUnsavedChangesContext() {
  const context = useContext(UnsavedChangesContext);
  if (!context) throw new Error("Unsaved changes hooks must be used within UnsavedChangesProvider");
  return context;
}

/**
 * Registers a form's dirty state for the leave guard; unmounting the form clears it. With `save`, the leave dialog
 * offers "Lưu và tiếp tục" and runs it.
 */
export function useUnsavedChanges(isDirty: boolean, save?: SaveChanges) {
  const id = useId();
  const { setDirty } = useUnsavedChangesContext();
  // The latest save, read when the dialog runs: it closes over the form's current values.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    setDirty(id, isDirty, () => saveRef.current);
    return () => setDirty(id, false);
  }, [id, isDirty, setDirty]);
}

export function useConfirmDiscard() {
  return useUnsavedChangesContext().confirmDiscard;
}
