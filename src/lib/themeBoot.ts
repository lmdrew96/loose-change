// Server-safe half of the theme preference: the root layout (a Server
// Component) inlines the boot script, so it can't import theme.ts, which uses
// client-only React hooks.

export const THEME_KEY = "loose-change:theme";

/**
 * Runs in <head> before first paint, so a saved choice never flashes the
 * other palette. Kept as a string because it's inlined, not bundled.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(t==="dark"||t==="light")document.documentElement.dataset.theme=t}catch(e){}`;
