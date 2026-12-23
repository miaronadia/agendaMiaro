import { useCallback, useEffect, useRef } from 'react';

interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
}

/**
 * Zone de texte auto-extensible : le texte revient toujours à la ligne,
 * aucun texte n'est jamais caché ni tronqué, et aucun défilement horizontal.
 */
export function AutoResizeTextarea({
  value,
  onChange,
  minRows = 1,
  className = '',
  rows,
  ...rest
}: AutoResizeTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    resize();
  }, [value, resize]);

  useEffect(() => {
    const onResize = () => resize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [resize]);

  return (
    <textarea
      ref={ref}
      rows={rows ?? minRows}
      value={value}
      onChange={(e) => {
        onChange?.(e);
        resize();
      }}
      className={`resize-none overflow-hidden whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${className}`}
      {...rest}
    />
  );
}
