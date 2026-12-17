import { useEffect, useState } from 'react';

/** Document title in the top bar; click to rename. */
export function TitleField({
  title,
  onRename,
}: {
  title: string;
  onRename: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  useEffect(() => setValue(title), [title]);

  if (!editing) {
    return (
      <button className="title-field" onClick={() => setEditing(true)} title="Rename document">
        {title}
      </button>
    );
  }
  const commit = () => {
    setEditing(false);
    const next = value.trim();
    if (next && next !== title) onRename(next);
    else setValue(title);
  };
  return (
    <input
      className="input title-input"
      value={value}
      autoFocus
      aria-label="Document title"
      maxLength={200}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          setValue(title);
          setEditing(false);
        }
      }}
    />
  );
}
