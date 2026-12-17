'use client';

import type { FloatingComment as FloatingCommentType } from '@/hooks/useKasparovGame';

interface FloatingCommentProps {
  comment: FloatingCommentType | null;
  onDismiss: () => void;
}

export function FloatingComment({ comment, onDismiss }: FloatingCommentProps) {
  if (!comment) return null;
  return (
    <div
      className={`floating-comment tone-${comment.tone}`}
      key={comment.id}
      role="status"
      aria-live="polite"
      onClick={onDismiss}
    >
      <span className="comment-mark" aria-hidden />
      <p>{comment.text}</p>
      <button
        type="button"
        className="comment-close"
        aria-label="Zavřít komentář"
        onClick={(event) => {
          event.stopPropagation();
          onDismiss();
        }}
      >
        ×
      </button>
    </div>
  );
}
