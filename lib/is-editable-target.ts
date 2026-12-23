export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.closest('[contenteditable="true"], [contenteditable=""]'))
    return true;
  return false;
}

/** The empty note takes the focus as Notes opens. Until it is clicked or written in, the number keys and Tab still belong to the app. */
export function isUntouchedNote(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement &&
    target.dataset.untouched !== undefined &&
    !target.value
  );
}
