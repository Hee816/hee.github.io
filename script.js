const navigationLinks = [...document.querySelectorAll(".site-nav a")];
const sections = navigationLinks
  .map((link) => document.querySelector(link.getAttribute("href")))
  .filter(Boolean);

function setCurrentNavigation(targetId) {
  navigationLinks.forEach((link) => {
    const isCurrent = link.getAttribute("href") === `#${targetId}`;

    if (isCurrent) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

function syncNavigationFromHash() {
  const targetId = window.location.hash.slice(1) || "home";
  setCurrentNavigation(targetId);
}

const sectionObserver = new IntersectionObserver(
  (entries) => {
    const visibleSection = entries
      .filter((entry) => entry.isIntersecting)
      .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];

    if (visibleSection) {
      setCurrentNavigation(visibleSection.target.id);
    }
  },
  { rootMargin: "-20% 0px -65%", threshold: [0.05, 0.25, 0.5] },
);

sections.forEach((section) => sectionObserver.observe(section));
window.addEventListener("hashchange", syncNavigationFromHash);
syncNavigationFromHash();
