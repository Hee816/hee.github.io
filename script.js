const navigationLinks = document.querySelectorAll(".site-nav a");

function syncCurrentNavigation() {
  const currentTarget = window.location.hash || "#home";

  navigationLinks.forEach((link) => {
    const isCurrent = link.getAttribute("href") === currentTarget;

    if (isCurrent) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

window.addEventListener("hashchange", syncCurrentNavigation);
syncCurrentNavigation();
