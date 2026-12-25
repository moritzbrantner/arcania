/** Whether idle board motion must stay still: the account preference or the system setting asks for it. */
export function idleMotionReduced(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  return (
    document.documentElement.dataset.motion === "reduced" ||
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
  );
}
