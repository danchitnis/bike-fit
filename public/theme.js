// Run before first paint so a saved override never flashes the system palette.
(() => {
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  const key = "bike-fit-theme";
  let preference = "system";
  try {
    const saved = localStorage.getItem(key);
    if (saved === "light" || saved === "dark") preference = saved;
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  function apply() {
    document.documentElement.dataset.theme =
      preference === "system"
        ? system.matches
          ? "dark"
          : "light"
        : preference;
  }
  apply();
  system.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    const menu = document.getElementById("theme");
    menu.value = preference;
    menu.onchange = () => {
      preference = menu.value;
      apply();
      try {
        if (preference === "system") localStorage.removeItem(key);
        else localStorage.setItem(key, preference);
      } catch {
        /* The selected theme still works for this session. */
      }
    };
  });
})();
