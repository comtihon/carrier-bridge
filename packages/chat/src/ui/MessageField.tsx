import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

/** Keeps a message that is not sent yet: the chat forgets it when it is closed. */
export interface TextKeeper {
  initialText?: string | undefined;
  onTextChange?: ((text: string) => void) | undefined;
}

export function useText({ initialText = "", onTextChange }: TextKeeper): [string, (text: string) => void] {
  const [text, setText] = useState(initialText);
  const change = (next: string) => {
    setText(next);
    onTextChange?.(next);
  };
  return [text, change];
}

interface MessageFieldProps {
  text: string;
  onChange: (text: string) => void;
  /** Enter, or the button that submits. */
  onSend: () => void;
  /** Put the cursor there once. */
  hasFocus?: boolean | undefined;
  isLocked?: boolean;
  /** It is not for the AI. */
  isNote?: boolean;
  /** Who gets it, or what became of it. */
  hint?: string | false;
  /** For who wants to put the cursor there later. */
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  error: string | null;
  /** The buttons. */
  children?: ReactNode;
}

export function MessageField({ text, onChange, onSend, hasFocus = false, isLocked = false, ...props }: MessageFieldProps) {
  const { isNote = false, hint = false, fieldRef, error, children } = props;
  const hintId = useId();
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? ownRef;
  useEffect(() => {
    if (hasFocus) field.current?.focus();
  }, [field, hasFocus]);
  return (
    <form
      className="cc-composer"
      data-note={isNote || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
    >
      <textarea
        ref={field}
        aria-label="Message"
        aria-describedby={hint === false ? undefined : hintId}
        placeholder={`${isNote ? "Note (Enter adds it" : "Message (Enter sends"}, Shift+Enter starts a new line)`}
        rows={2}
        value={text}
        readOnly={isLocked}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onSend();
        }}
      />
      {hint !== false && (
        <p id={hintId} className="cc-meta">
          {hint}
        </p>
      )}
      {children !== undefined && <div className="cc-buttons">{children}</div>}
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}
