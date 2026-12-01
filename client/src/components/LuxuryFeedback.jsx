import { useEffect } from 'react';
import { CheckCircle2, X, Dumbbell } from 'lucide-react';

export function LuxuryLoader({ show, title = 'Processing...', subtitle = 'Please wait a moment' }) {
  if (!show) return null;

  return (
    <div className="luxury-loader-overlay" role="status" aria-live="polite">
      <div className="luxury-loader-card">
        <div className="luxury-spinner-wrap">
          <div className="luxury-spinner-ring outer" />
          <div className="luxury-spinner-ring inner" />
          <div className="luxury-spinner-core">
            <Dumbbell size={18} />
          </div>
        </div>
        <div className="luxury-loader-text">
          <strong>{title}</strong>
          {subtitle && <span>{subtitle}</span>}
        </div>
      </div>
    </div>
  );
}

export function LuxuryToast({ toast, onClose }) {
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => {
      onClose?.();
    }, toast.duration || 3600);
    return () => clearTimeout(timer);
  }, [toast, onClose]);

  if (!toast) return null;

  return (
    <div className="luxury-toast-container" role="status" aria-live="polite">
      <div className="luxury-toast-card" key={toast.id || toast.message}>
        <div className="luxury-toast-icon">
          <CheckCircle2 size={18} />
        </div>
        <div className="luxury-toast-body">
          <strong>{toast.title || 'Success'}</strong>
          <span>{toast.message}</span>
        </div>
        <button
          type="button"
          className="luxury-toast-close"
          onClick={onClose}
          aria-label="Close notification"
        >
          <X size={14} />
        </button>
        <div className="luxury-toast-progress" />
      </div>
    </div>
  );
}
