import { afterEach, expect, test, vi } from "vitest";
import { probe } from "./probe";

// A pretend browser. Only what probe asks it.
function browser({ strict = true, loose = true, name = "WebKit WebGL", real = "" }) {
  const gl = {
    RENDERER: "RENDERER",
    getExtension: (which: string) => (which === "WEBGL_debug_renderer_info" && real ? { UNMASKED_RENDERER_WEBGL: "REAL" } : null),
    getParameter: (what: string) => (what === "REAL" ? real : name),
  };
  const getContext = (_kind: string, { failIfMajorPerformanceCaveat }: { failIfMajorPerformanceCaveat: boolean }) =>
    (failIfMajorPerformanceCaveat ? strict : loose) ? gl : null;
  vi.stubGlobal("document", { createElement: () => ({ getContext }) });
}
afterEach(() => void vi.unstubAllGlobals());

test.each([
  ["fine", "a real chip in Chrome", { real: "ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)" }],
  ["fine", "a browser that keeps the name to itself", {}],
  ["slow", "Chrome without a chip", { real: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)" }],
  ["slow", "Firefox without a chip, where the plain name says it", { name: "llvmpipe (LLVM 15.0.7, 256 bits), or similar" }],
  ["slow", "Windows without a driver", { real: "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)" }],
  ["slow", "a browser that says it would be slow", { strict: false }],
  ["none", "no WebGL 2", { strict: false, loose: false }],
])("%s: %s", (answer, _name, what) => {
  browser(what);
  expect(probe()).toBe(answer);
});
