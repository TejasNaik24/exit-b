/**
 * Whether this browser can draw in 3D. "slow" means it would have to do it without a graphics chip.
 * Asking first keeps three from writing errors into the console.
 */
export function probe(): "fine" | "slow" | "none" {
  const ask = (isStrict: boolean) => document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: isStrict });
  const strict = ask(true);
  const gl = strict ?? ask(false);
  if (!gl) return "none";
  const chip = nameOf(gl);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !strict || /swiftshader|llvmpipe|software|basic render/i.test(chip) ? "slow" : "fine";
}

/** Chrome and Safari always answer "WebKit WebGL" and have the real name elsewhere. Firefox says it right away and complains if we ask twice. */
function nameOf(gl: WebGL2RenderingContext): string {
  const name = String(gl.getParameter(gl.RENDERER));
  const more = name === "WebKit WebGL" ? gl.getExtension("WEBGL_debug_renderer_info") : null;
  return more ? String(gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) : name;
}
