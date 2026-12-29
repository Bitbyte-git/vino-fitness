import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export default function AvatarLightbox({ src, alt = 'Profile photo', title, subtitle, onClose }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (src) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [src]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      onClose?.();
    };
    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss for browsers without <dialog closedby="any">
    let cleanupFallback = null;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  if (!src) return null;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      className="dp-lightbox-dialog"
      aria-label={title ? `${title} profile photo` : 'Profile photo preview'}
    >
      <div className="dp-lightbox-card">
        <div className="dp-lightbox-header">
          <div className="dp-lightbox-title-wrap">
            <strong>{title || alt}</strong>
            {subtitle && <span>{subtitle}</span>}
          </div>
          <button
            type="button"
            className="dp-lightbox-close"
            onClick={() => dialogRef.current?.close()}
            aria-label="Close profile photo"
          >
            <X size={20} />
          </button>
        </div>
        <div className="dp-lightbox-media">
          <img src={src} alt={alt} />
        </div>
      </div>
    </dialog>
  );
}
