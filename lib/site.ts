const GLYPHS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789$#/._";

const randGlyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

const sleep = (ms: number) =>
  new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });

function scrambleSlice(text: string, start: number, end: number) {
  let out = "";
  for (let i = start; i < end; i += 1) {
    const ch = text[i];
    out += ch === " " ? " " : randGlyph();
  }
  return out;
}

function linkify(el: HTMLElement, text: string) {
  const href = el.dataset.href;
  if (!href) return;
  const label = el.dataset.link;
  let needle = label || href;
  let idx = text.indexOf(needle);
  if (idx === -1 && !label && href.startsWith("mailto:")) {
    needle = href.slice("mailto:".length);
    idx = text.indexOf(needle);
  }
  if (idx === -1) return;
  el.replaceChildren();
  if (idx > 0) el.append(text.slice(0, idx));
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = needle;
  el.append(a);
  if (idx + needle.length < text.length) {
    el.append(text.slice(idx + needle.length));
  }
}

async function printLine(
  el: HTMLElement,
  text: string,
  cancelled: () => boolean,
  tick = 16,
  step = 1,
) {
  const len = text.length;
  if (len === 0) {
    el.textContent = "";
    return;
  }
  const maxWindow = Math.min(6, len);
  let resolved = 0;
  let span = 1;

  while (resolved < len) {
    if (cancelled()) return;
    const scrambleCount = Math.min(span, len - resolved);
    el.textContent =
      text.slice(0, resolved) +
      scrambleSlice(text, resolved, resolved + scrambleCount);
    await sleep(tick);
    resolved += step;
    if (span < maxWindow) span += step;
  }

  if (cancelled()) return;
  el.textContent = text;
  linkify(el, text);
  // Flush the dim style onto any new link so it fades with the line.
  void el.offsetWidth;
  el.classList.add("is-inked");
}

function clearLine(el: HTMLElement) {
  el.classList.remove("is-inked");
  el.textContent = "";
}

async function printPane(
  root: Element,
  cancelled: () => boolean,
  tick: number,
  step: number,
) {
  const lines = root.querySelectorAll<HTMLElement>(".ln");
  for (const line of lines) {
    if (cancelled()) return;
    const text = line.dataset.k ?? "";
    if (text === "") {
      clearLine(line);
      continue;
    }
    await printLine(line, text, cancelled, tick, step);
  }
}

function cancelPrint(term: HTMLElement) {
  const gen = Number(term.dataset.gen || "0") + 1;
  term.dataset.gen = String(gen);
  delete term.dataset.printing;
}

function clearTermLines(term: HTMLElement) {
  term.querySelectorAll<HTMLElement>(".ln").forEach(clearLine);
}

async function printTerm(term: HTMLElement) {
  const gen = Number(term.dataset.gen || "0") + 1;
  term.dataset.gen = String(gen);
  const cancelled = () => term.dataset.gen !== String(gen);
  term.dataset.printing = "1";
  term.classList.remove("is-printed");
  term.classList.add("is-pictured");
  const pane =
    term.querySelector(".pane.is-on") || term.querySelector(".term-body");
  if (!pane) return;
  pane.querySelectorAll<HTMLElement>(".ln").forEach(clearLine);
  // Decks hold long README lines, so they resolve two glyphs per tick.
  const deck = term.classList.contains("deck");
  await printPane(pane, cancelled, deck ? 10 : 15, deck ? 2 : 1);
  if (cancelled()) return;
  delete term.dataset.printing;
  term.classList.add("is-printed");
}

export function startSite(): () => void {
  let stopped = false;
  const abort = new AbortController();
  const { signal } = abort;
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  function bindTabs() {
    document.querySelectorAll<HTMLElement>(".term.deck").forEach((term) => {
      const tabs = term.querySelectorAll<HTMLElement>(".term-tabs .tab");
      tabs.forEach((tab) => {
        tab.addEventListener(
          "click",
          async () => {
            if (stopped) return;
            const id = tab.dataset.tab;
            tabs.forEach((item) => {
              item.classList.toggle("is-on", item === tab);
              item.setAttribute(
                "aria-selected",
                item === tab ? "true" : "false",
              );
            });
            term.querySelectorAll<HTMLElement>(".pane").forEach((pane) => {
              const on = pane.id === id;
              pane.classList.toggle("is-on", on);
              pane.hidden = !on;
              pane.querySelectorAll<HTMLElement>(".ln").forEach(clearLine);
            });
            term.classList.remove("is-printed");
            await printTerm(term);
          },
          { signal },
        );
      });
    });
  }

  function bindChromeTabs() {
    const links = document.querySelectorAll<HTMLAnchorElement>(
      '.tabstrip a[href^="#"], .hero-ls a[href^="#"]',
    );
    const tabs = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(".tabstrip .tab"),
    );
    const mark = (hash: string) => {
      tabs.forEach((link) => {
        link.classList.toggle("is-on", link.getAttribute("href") === hash);
      });
    };
    const sync = () => mark(location.hash || "#home");
    // Follow the scroll so the lit tab matches the section on screen.
    const sections = tabs
      .map((link) => document.querySelector<HTMLElement>(link.getAttribute("href") ?? ""))
      .filter((el): el is HTMLElement => el != null);
    let spyFrame = 0;
    const spy = () => {
      spyFrame = 0;
      const line = chromeBottom() + window.innerHeight * 0.3;
      const atEnd =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 4;
      let current = sections[0];
      if (atEnd) current = sections[sections.length - 1];
      else {
        sections.forEach((section) => {
          if (section.getBoundingClientRect().top <= line) current = section;
        });
      }
      if (current) mark(`#${current.id}`);
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!spyFrame) spyFrame = requestAnimationFrame(spy);
      },
      { passive: true, signal },
    );
    signal.addEventListener("abort", () => cancelAnimationFrame(spyFrame));
    links.forEach((link) => {
      link.addEventListener(
        "click",
        (event) => {
          const id = link.getAttribute("href");
          if (!id) return;
          const target = document.querySelector(id);
          if (!target) return;
          event.preventDefault();
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          history.pushState(null, "", id);
          sync();
        },
        { signal },
      );
    });
    window.addEventListener("hashchange", sync, { signal });
    sync();
  }

  const revealToken = new WeakMap<HTMLElement, number>();
  let revealSeq = 0;

  function bumpReveal(el: HTMLElement) {
    const token = (revealSeq += 1);
    revealToken.set(el, token);
    return token;
  }

  function isCurrentReveal(el: HTMLElement, token: number) {
    return revealToken.get(el) === token;
  }

  function isReplayable(el: HTMLElement) {
    return el.hasAttribute("data-print");
  }

  function settleReveal(el: HTMLElement) {
    el.classList.remove("is-revealing", "is-unloading");
    el.classList.add("is-revealed");
  }

  function resetTerm(el: HTMLElement) {
    cancelPrint(el);
    el.classList.remove(
      "is-revealing",
      "is-revealed",
      "is-unloading",
      "is-printed",
      "is-pictured",
    );
    clearTermLines(el);
    el.style.removeProperty("--wipe-from");
  }

  function revealEl(el: HTMLElement) {
    if (
      el.classList.contains("is-revealing") ||
      el.classList.contains("is-revealed")
    ) {
      return;
    }
    const token = bumpReveal(el);
    el.classList.remove("is-unloading");
    if (reduceMotion) {
      settleReveal(el);
      if (shouldPrintOnReveal(el)) void printTerm(el);
      return;
    }
    void el.offsetWidth;
    el.classList.add("is-revealing");
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== el || event.animationName !== "boot-diag") return;
      el.removeEventListener("animationend", onEnd);
      if (!el.classList.contains("is-revealing")) return;
      if (!isCurrentReveal(el, token)) return;
      const tail = el.classList.contains("term") ? 350 : 87;
      window.setTimeout(() => {
        if (!isCurrentReveal(el, token)) return;
        settleReveal(el);
      }, tail);
    };
    el.addEventListener("animationend", onEnd, { signal });
    const revealLimit = el.classList.contains("term") ? 1740 : 626;
    window.setTimeout(() => {
      if (!isCurrentReveal(el, token)) return;
      if (el.classList.contains("is-revealing")) settleReveal(el);
    }, revealLimit);
    if (shouldPrintOnReveal(el)) void printTerm(el);
  }

  // Boxes boot once; only a window closed with its x button unloads.
  function concealEl(el: HTMLElement) {
    if (!isReplayable(el) || !isClosed(el)) return;
    if (el.classList.contains("is-unloading")) return;
    if (
      !el.classList.contains("is-revealing") &&
      !el.classList.contains("is-revealed")
    ) {
      return;
    }
    const token = bumpReveal(el);
    cancelPrint(el);
    const revealed = el.classList.contains("is-revealed");
    const current = getComputedStyle(el).getPropertyValue("--wipe").trim();
    const from = revealed ? "150%" : current || "150%";
    el.style.setProperty("--wipe-from", from);
    el.classList.remove("is-revealing", "is-revealed");
    el.classList.add("is-unloading");
    if (reduceMotion) {
      resetTerm(el);
      return;
    }
    void el.offsetWidth;
    const finish = () => {
      if (!isCurrentReveal(el, token)) return;
      resetTerm(el);
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== el || event.animationName !== "boot-diag-out") return;
      el.removeEventListener("animationend", onEnd);
      if (!el.classList.contains("is-unloading")) return;
      finish();
    };
    el.addEventListener("animationend", onEnd, { signal });
    const concealLimit = el.classList.contains("term") ? 1200 : 720;
    window.setTimeout(finish, concealLimit);
  }

  function chromeBottom() {
    const chrome = document.querySelector<HTMLElement>(".chrome");
    return chrome ? chrome.getBoundingClientRect().bottom : 0;
  }

  function isInView(el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    const viewH = window.innerHeight;
    if (rect.height <= 0 || rect.bottom <= 0 || rect.top >= viewH) return false;
    const visible = Math.min(rect.bottom, viewH) - Math.max(rect.top, 0);
    return visible / rect.height >= 0.12;
  }

  function isFullyOnScreen(el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    const viewH = window.innerHeight;
    const viewW = window.innerWidth;
    if (rect.height <= 0 || rect.width <= 0) return false;
    const topPad = chromeBottom();
    const availH = viewH - topPad;
    const fullyHoriz = rect.left >= -2 && rect.right <= viewW + 2;
    if (rect.width <= viewW + 4 && !fullyHoriz) return false;
    if (rect.height <= availH + 4) {
      return rect.top >= topPad - 2 && rect.bottom <= viewH + 2;
    }
    return rect.top <= topPad + 2 && rect.bottom >= viewH - 2;
  }

  // Boot a box once most of it is below the chrome, not only when all of it is.
  function isMostlyOnScreen(el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return false;
    const top = Math.max(rect.top, chromeBottom());
    const bottom = Math.min(rect.bottom, window.innerHeight);
    return (bottom - top) / rect.height >= 0.6;
  }

  function shouldPrintOnReveal(el: HTMLElement) {
    return el.hasAttribute("data-print");
  }

  function isClosed(el: HTMLElement) {
    return el.hasAttribute("data-closed");
  }

  function shouldReveal(el: HTMLElement) {
    if (isClosed(el)) return false;
    if (el.matches(".hero-term")) return isInView(el);
    if (el.matches(".term[data-print]")) {
      return isMostlyOnScreen(el) || isFullyOnScreen(el);
    }
    return isInView(el);
  }


  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>("[data-reveal]"),
  );
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const el = entry.target as HTMLElement;
        if (isReplayable(el)) {
          if (shouldReveal(el)) revealEl(el);
          else if (isClosed(el)) concealEl(el);
          return;
        }
        if (!entry.isIntersecting) return;
        if (!shouldReveal(el)) return;
        revealEl(el);
        io.unobserve(el);
      });
    },
    { threshold: [0, 0.12, 1], rootMargin: "25% 0px" },
  );
  // Windows closed/reopened from React toggle data-closed.
  const closeWatch = new MutationObserver((records) => {
    records.forEach((record) => syncReveal(record.target as HTMLElement));
  });

  function syncReveal(el: HTMLElement) {
    if (isReplayable(el)) {
      if (shouldReveal(el)) revealEl(el);
      else if (isClosed(el)) concealEl(el);
      return;
    }
    if (
      el.classList.contains("is-revealing") ||
      el.classList.contains("is-revealed")
    ) {
      return;
    }
    if (shouldReveal(el)) {
      revealEl(el);
      io.unobserve(el);
    }
  }

  function watchReveal() {
    nodes.forEach((el) => {
      io.observe(el);
      closeWatch.observe(el, { attributeFilter: ["data-closed"] });
      syncReveal(el);
    });
    window.addEventListener(
      "scroll",
      () => {
        nodes.forEach(syncReveal);
      },
      { passive: true, signal },
    );
    window.addEventListener(
      "resize",
      () => {
        nodes.forEach(syncReveal);
      },
      { signal },
    );
  }

  async function printHero() {
    const heroNodes = document.querySelectorAll<HTMLElement>(
      ".hero-copy [data-k]",
    );
    for (const el of heroNodes) {
      if (stopped) return;
      await printLine(el, el.dataset.k ?? "", () => stopped, 14);
    }
  }

  bindTabs();
  bindChromeTabs();
  void printHero();
  watchReveal();

  return () => {
    stopped = true;
    abort.abort();
    io.disconnect();
    closeWatch.disconnect();
  };
}
