// Small parchment toasts at the bottom centre. The App removes each one after a few seconds.

export interface ToastItem {
  id: number;
  text: string;
}

export function Toasts({ toasts }: { toasts: readonly ToastItem[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast">
          {toast.text}
        </div>
      ))}
    </div>
  );
}
