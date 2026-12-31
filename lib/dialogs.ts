import { create } from "zustand";

export type Dialog =
  | { kind: "password"; fileName: string; incorrect: boolean; resolve: (value: string | null) => void }
  | {
      kind: "confirm";
      title: string;
      message: string;
      confirmLabel: string;
      danger?: boolean;
      resolve: (value: boolean) => void;
    };

interface DialogState {
  dialog: Dialog | null;
  open: (d: Dialog) => void;
  close: () => void;
}

export const useDialogStore = create<DialogState>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

export function askPassword(fileName: string, incorrect: boolean): Promise<string | null> {
  return new Promise((resolve) => useDialogStore.getState().open({ kind: "password", fileName, incorrect, resolve }));
}

export function confirmDialog(opts: { title: string; message: string; confirmLabel?: string; danger?: boolean }): Promise<boolean> {
  return new Promise((resolve) =>
    useDialogStore.getState().open({ kind: "confirm", confirmLabel: "Continue", ...opts, resolve })
  );
}
