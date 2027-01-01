/**
 * Whether this browser can draw in 3D. "slow" means it would have to do it without a graphics chip.
 * Asking first keeps three from writing errors into the console.
 */
export function probe(): "fine" | "slow" | "none" {
  const ask = (isStrict: boolean) => document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: isStrict });
  const strict = ask(true);
  const gl = strict ?? ask(false);
  if (!gl) return "none";
  const chip = String(gl.getParameter(gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !strict || /swiftshader|llvmpipe|software|basic render/i.test(chip) ? "slow" : "fine";
}
