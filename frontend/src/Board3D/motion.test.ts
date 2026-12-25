// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { idleMotionReduced } from "./motion";

afterEach(() => {
  delete document.documentElement.dataset.motion;
  vi.unstubAllGlobals();
});

function systemPrefersReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches })));
}

describe("idleMotionReduced", () => {
  it("allows idle motion when neither the system nor the account asks for less", () => {
    systemPrefersReducedMotion(false);
    document.documentElement.dataset.motion = "full";

    expect(idleMotionReduced()).toBe(false);
  });

  it("follows the system setting", () => {
    systemPrefersReducedMotion(true);

    expect(idleMotionReduced()).toBe(true);
  });

  it("follows the account preference", () => {
    systemPrefersReducedMotion(false);
    document.documentElement.dataset.motion = "reduced";

    expect(idleMotionReduced()).toBe(true);
  });
});
