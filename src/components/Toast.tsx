import { Check, X, AlertTriangle, Info } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export interface ToastItem {
  id: string;
  message: string;
  type: "success" | "info" | "warning";
}

interface ToastProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export default function Toast({ toasts, onDismiss }: ToastProps) {
  return (
    <div
      id="toast-wrapper"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-6 sm:right-6 z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none"
    >
      <AnimatePresence>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            id={`toast-${toast.id}`}
            initial={{ opacity: 0, y: 30, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.9 }}
            role={toast.type === "warning" ? "alert" : "status"}
            className={`pointer-events-auto flex items-center justify-between gap-3 p-4 rounded-xl bg-white text-slate-900 shadow-xl border border-slate-200`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`p-1.5 rounded-full ${toast.type === "success" ? "bg-brand-50 text-brand-700" : toast.type === "warning" ? "bg-amber-50 text-amber-700" : "bg-sky-50 text-sky-700"}`}
              >
                {toast.type === "success" ? (
                  <Check size={16} />
                ) : toast.type === "warning" ? (
                  <AlertTriangle size={16} />
                ) : (
                  <Info size={16} />
                )}
              </span>
              <p className="text-sm font-sans tracking-tight font-medium text-slate-900">
                {toast.message}
              </p>
            </div>
            <button
              aria-label="Dismiss notification"
              onClick={() => onDismiss(toast.id)}
              className="p-1 hover:bg-slate-100 rounded text-slate-600 hover:text-slate-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
