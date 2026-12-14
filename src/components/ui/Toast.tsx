import { createPortal } from 'react-dom';
import { useGameStore } from '../../game/store';

export function Toast() {
  const toast = useGameStore((s) => s.toast);
  if (!toast) return null;
  return createPortal(
    <div className="ui-toast-layer" aria-live="polite">
      <div key={toast.id} className={`ui-toast ui-toast--${toast.tone}`}>
        <span className="ui-toast__dot" />
        <span>{toast.text}</span>
      </div>
    </div>,
    document.body,
  );
}
