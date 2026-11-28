// Hash router for the dashboard: #/overview (home), #/tv, #/movies,
// #/books, #/music, #/podcasts. Shows the matching <section class="view">, marks the nav item
// active, sets body[data-view] (drives the per-media accent color in CSS)
// and points the "+ Add" links at the matching add.html tab.

const VIEWS = {
  overview: { title: "Overview", add: "tv", icon: "home" },
  tv: { title: "TV", add: "tv" },
  movies: { title: "Movies", add: "movie" },
  books: { title: "Books", add: "book" },
  music: { title: "Music", add: null }, // read-only source (Last.fm)
  podcasts: { title: "Podcasts", add: null }, // read-only source (export)
};
const DEFAULT_VIEW = "overview";

function currentView() {
  const name = location.hash.replace(/^#\/?/, "").split(/[/?]/)[0];
  return VIEWS[name] ? name : DEFAULT_VIEW;
}

function applyRoute() {
  const name = currentView();
  const view = VIEWS[name];
  document.body.dataset.view = name;
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("hidden", s.dataset.view !== name));
  document.querySelectorAll(".nav-item").forEach((a) => {
    const active = a.dataset.view === name;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  });
  document.getElementById("view-title-text").textContent = view.title;
  const titleIcon = document.querySelector(".view-title .view-icon");
  titleIcon.dataset.icon = view.icon || name;
  titleIcon.innerHTML = "";
  fillIcons(titleIcon.parentElement);
  document.title = `${view.title} · zenobase`;
  document.querySelectorAll("[data-add-link]").forEach((a) => {
    a.href = `add.html#${view.add || "tv"}`;
  });
  document.getElementById("add-fab").classList.toggle("hidden", !view.add);
  if (typeof hideTooltip === "function") hideTooltip();
  window.scrollTo(0, 0);
}

function initRouter() {
  window.addEventListener("hashchange", applyRoute);
  applyRoute();
}
