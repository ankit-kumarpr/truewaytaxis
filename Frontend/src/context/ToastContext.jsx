import { createContext, useCallback, useContext, useState } from 'react'
import { CheckCircle2, XCircle, Info, AlertTriangle, X } from 'lucide-react'

const ToastContext = createContext(null)

let toastId = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const addToast = useCallback((message, type = 'success') => {
    const id = ++toastId
    setToasts((prev) => [...prev, { id, message, type }])
    setTimeout(() => removeToast(id), 3500)
  }, [removeToast])

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onClose={() => removeToast(toast.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast, onClose }) {
  const icons = {
    success: <CheckCircle2 size={16} className="text-success shrink-0" />,
    error: <XCircle size={16} className="text-danger shrink-0" />,
    info: <Info size={16} className="text-info shrink-0" />,
    warning: <AlertTriangle size={16} className="text-warning shrink-0" />,
  }

  return (
    <div className="pointer-events-auto flex items-start gap-2.5 bg-white border border-border rounded-xl shadow-lg px-3.5 py-3 animate-[slideIn_0.2s_ease]">
      {icons[toast.type] || icons.info}
      <p className="flex-1 text-[13px] text-text font-medium leading-snug">{toast.message}</p>
      <button type="button" onClick={onClose} className="text-text-secondary hover:text-text shrink-0">
        <X size={14} />
      </button>
    </div>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
