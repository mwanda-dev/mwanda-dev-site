import gsap from "gsap";
import { SplitText } from "gsap/SplitText";
import { CustomEase } from "gsap/CustomEase";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export type SplitType = "lines" | "words" | "letters";
export const PRELOADER_REVEAL_EVENT = "preloader:reveal";

const SPLIT_CONFIG: Record<SplitType, { duration: number; stagger: number }> = {
    lines: { duration: 0.8, stagger: 0.08 },
    words: { duration: 0.6, stagger: 0.06 },
    letters: { duration: 0.4, stagger: 0.008 },
};

let pluginsRegistered = false;

export function registerSplitPlugins() {
    if (pluginsRegistered) return;
    gsap.registerPlugin(SplitText, CustomEase, ScrollTrigger);
    CustomEase.create("osmo-ease", "0.625, 0.05, 0, 1");
    pluginsRegistered = true;
}

export function initMaskedTextReveal(
    root: { querySelectorAll: (selectors: string) => NodeListOf<HTMLElement> } = document,
    afterSetup?: () => void,
): () => void {
    registerSplitPlugins();

    let cancelled = false;
    const splits: SplitText[] = [];
    const ctx = gsap.context(() => {});

    const run = () => {
        if (cancelled) return;

        const elements = Array.from(root.querySelectorAll("[data-split]"));

        ctx.add(() => {
            elements.forEach((el) => {
                const rawType = el.dataset.split;
                if (
                    rawType !== "lines" &&
                    rawType !== "words" &&
                    rawType !== "letters"
                ) {
                    return;
                }

                const type: SplitType = rawType;
                const immediate = el.hasAttribute("data-split-immediate");
                const delay = Number(el.dataset.splitDelay ?? "0");
                const { duration, stagger } = SPLIT_CONFIG[type];

                const splitType =
                    type === "letters"
                        ? "lines, words, chars"
                        : type === "words"
                          ? "lines, words"
                          : "lines";

                const split = SplitText.create(el, {
                    type: splitType,
                    mask: "lines",
                    linesClass: "line",
                    wordsClass: "word",
                    charsClass: "letter",
                });

                splits.push(split);

                const targets =
                    type === "letters"
                        ? split.chars
                        : type === "words"
                          ? split.words
                          : split.lines;

                if (!targets.length) return;

                const hasUnderline = el.matches(
                    ".hero-title, .page-header-title, .section-title, .work-title"
                );

                if (immediate) {
                    gsap.fromTo(
                        targets,
                        { yPercent: 110 },
                        {
                            yPercent: 0,
                            duration,
                            stagger,
                            delay,
                            ease: "osmo-ease",
                            clearProps: "transform",
                        }
                    );

                    if (hasUnderline) {
                        gsap.fromTo(
                            el,
                            { "--underline-scale": 0 },
                            {
                                "--underline-scale": 1,
                                duration: 0.8,
                                delay: delay + 0.12,
                                ease: "osmo-ease",
                            }
                        );
                    }
                } else {
                    gsap.fromTo(
                        targets,
                        { yPercent: 110 },
                        {
                            yPercent: 0,
                            duration,
                            stagger,
                            delay,
                            ease: "osmo-ease",
                            clearProps: "transform",
                            scrollTrigger: {
                                trigger: el,
                                start: "top 88%",
                                once: true,
                            },
                        }
                    );

                    if (hasUnderline) {
                        gsap.fromTo(
                            el,
                            { "--underline-scale": 0 },
                            {
                                "--underline-scale": 1,
                                duration: 0.8,
                                delay: delay + 0.12,
                                ease: "osmo-ease",
                                scrollTrigger: {
                                    trigger: el,
                                    start: "top 88%",
                                    once: true,
                                },
                            }
                        );
                    }
                }
            });
        });

        ScrollTrigger.refresh();
        afterSetup?.();
    };

    if (typeof document !== "undefined" && document.fonts?.ready) {
        document.fonts.ready.then(run);
    } else {
        run();
    }

    return () => {
        cancelled = true;
        ctx.revert();
        splits.forEach((split) => split.revert());
    };
}

export function initMaskedTextRevealAfterPreloader(
    root: { querySelectorAll: (selectors: string) => NodeListOf<HTMLElement> }
): () => void {
    const preloader = document.querySelector(".preloader");
    if (!preloader || getComputedStyle(preloader).display === "none") {
        return initMaskedTextReveal(root);
    }

    let cancelled = false;
    let restored = false;
    let cleanup = () => {};
    const immediateElements = Array.from(
        root.querySelectorAll("[data-split-immediate]"),
    );
    const originalVisibility = immediateElements.map((element) => {
        const visibility = element.style.visibility;
        element.style.visibility = "hidden";
        return visibility;
    });
    const restoreVisibility = () => {
        if (restored) return;
        restored = true;
        immediateElements.forEach((element, index) => {
            element.style.visibility = originalVisibility[index];
        });
    };
    const start = () => {
        if (cancelled) return;
        cleanup = initMaskedTextReveal(root, restoreVisibility);
    };

    window.addEventListener(PRELOADER_REVEAL_EVENT, start, { once: true });

    return () => {
        cancelled = true;
        window.removeEventListener(PRELOADER_REVEAL_EVENT, start);
        restoreVisibility();
        cleanup();
    };
}
