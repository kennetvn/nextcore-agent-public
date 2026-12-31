interface Props {
  label: string;
  question: string;
  confirmText: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Hỏi lại tại chỗ trước khi xoá. Focus vào «Giữ lại» để Enter lỡ tay không xoá. */
export function ConfirmBox({ label, question, confirmText, onConfirm, onCancel }: Props) {
  return (
    <div className="cn-hoi" role="group" aria-label={label}>
      <p>{question}</p>
      <div className="p3-nut">
        <button type="button" className="ms-btn ms-btn--sm ms-btn--danger" onClick={onConfirm}>
          {confirmText}
        </button>
        <button type="button" className="ms-btn ms-btn--sm ms-btn--ghost" autoFocus onClick={onCancel}>
          Giữ lại
        </button>
      </div>
    </div>
  );
}
