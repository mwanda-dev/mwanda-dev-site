<script lang="ts">
    import "./layout.css";
    import "lenis/dist/lenis.css";
    import favicon from "#lib/assets/favicon.svg";
    import { page } from "$app/state";
    import { onMount } from "svelte";
    import Lenis from "lenis";
    import gsap from "gsap";
    import { ScrollTrigger } from "gsap/ScrollTrigger";
    import { SplitText } from "gsap/SplitText";
    import { CustomEase } from "gsap/CustomEase";
    import {
        initMaskedTextRevealAfterPreloader,
        PRELOADER_REVEAL_EVENT,
    } from "#lib/animations/splitReveal.ts";
    import type { LayoutProps } from "./$types";

    let { children }: LayoutProps = $props();
    let isPreloading = $state(false);
    let navEl: HTMLElement | undefined;
    let shellEl: HTMLElement | undefined;
    let footerWordmarkEl: HTMLElement | undefined;
    let preloaderEl: HTMLElement | undefined;
    let preloaderBackdropEl: HTMLElement | undefined;
    let preloaderPanelEl: HTMLElement | undefined;
    let preloaderCounterEl: HTMLElement | undefined;
    let preloaderWordmarkEl: HTMLElement | undefined;

    onMount(() => {
        gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
        if (!CustomEase.get("osmo-ease")) {
            CustomEase.create("osmo-ease", "0.625, 0.05, 0, 1");
        }
        if (!CustomEase.get("preloader-ease")) {
            CustomEase.create("preloader-ease", "0.85, 0, 0.15, 1");
        }

        let preloaderTimeline: gsap.core.Timeline | undefined;
        let preloaderWordmarkSplit: SplitText | undefined;
        let preloaderWordmarkTween: gsap.core.Tween | undefined;
        const cleanupNavReveal = navEl
            ? initMaskedTextRevealAfterPreloader(navEl)
            : () => {};
        const startInitialReveals = () => {
            window.dispatchEvent(new Event(PRELOADER_REVEAL_EVENT));
        };

        if (
            preloaderEl &&
            preloaderBackdropEl &&
            preloaderPanelEl &&
            preloaderCounterEl &&
            preloaderWordmarkEl
        ) {
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                gsap.set(preloaderEl, { display: "none" });
                startInitialReveals();
            } else {
                isPreloading = true;
                preloaderWordmarkSplit = SplitText.create(preloaderWordmarkEl, {
                    type: "chars",
                    mask: "lines",
                    charsClass: "letter",
                });
                gsap.set(preloaderWordmarkSplit.chars, { yPercent: 110 });
                gsap.set(preloaderWordmarkEl, { visibility: "visible" });

                const panelBounds = preloaderPanelEl.getBoundingClientRect();
                preloaderBackdropEl.style.setProperty(
                    "--window-width",
                    `${panelBounds.width}px`,
                );
                preloaderBackdropEl.style.setProperty(
                    "--window-height",
                    `${panelBounds.height}px`,
                );

                const progress = { value: 0 };
                const updateCounter = () => {
                    if (preloaderCounterEl) {
                        preloaderCounterEl.textContent = `${Math.round(progress.value)}%`;
                    }
                };
                const wordmarkAtThirtyFivePercent =
                    0.2 + ((35 - 20) / (55 - 20)) * 0.25;
                const revealAt = 0.85 + 0.2;
                const headerRevealAt = revealAt + 0.4 + 0.2;
                const viewportHeight = CSS.supports("height", "100dvh")
                    ? "100dvh"
                    : "100vh";

                preloaderTimeline = gsap
                    .timeline({
                        onComplete: () => {
                            preloaderEl?.style.setProperty("display", "none");
                            isPreloading = false;
                        },
                    })
                    .to(
                        preloaderPanelEl,
                        {
                            clipPath: "inset(0)",
                            duration: 0.2,
                            ease: "preloader-ease",
                        },
                        0,
                    )
                    .to(
                        preloaderCounterEl,
                        {
                            clipPath: "inset(0)",
                            duration: 0.2,
                            ease: "preloader-ease",
                        },
                        0,
                    )
                    .to(
                        progress,
                        {
                            value: 20,
                            duration: 0.2,
                            ease: "none",
                            snap: { value: 1 },
                            onUpdate: updateCounter,
                        },
                        0,
                    )
                    .to(
                        progress,
                        {
                            value: 55,
                            duration: 0.25,
                            ease: "none",
                            snap: { value: 1 },
                            onUpdate: updateCounter,
                        },
                        0.2,
                    )
                    .to(
                        progress,
                        {
                            value: 95,
                            duration: 0.35,
                            ease: "none",
                            snap: { value: 1 },
                            onUpdate: updateCounter,
                        },
                        0.45,
                    )
                    .to(
                        progress,
                        {
                            value: 100,
                            duration: 0.05,
                            ease: "none",
                            snap: { value: 1 },
                            onUpdate: updateCounter,
                        },
                        0.8,
                    )
                    .call(
                        () => {
                            if (!preloaderWordmarkSplit) return;
                            preloaderWordmarkTween = gsap.fromTo(
                                preloaderWordmarkSplit.chars,
                                { yPercent: 110 },
                                {
                                    yPercent: 0,
                                    duration: 0.7,
                                    stagger: 0.025,
                                    ease: "osmo-ease",
                                },
                            );
                        },
                        [],
                        wordmarkAtThirtyFivePercent,
                    )
                    .set(preloaderCounterEl, { autoAlpha: 0 }, revealAt)
                    .call(startInitialReveals, [], headerRevealAt)
                    .call(
                        () => {
                            if (!preloaderWordmarkSplit) return;
                            preloaderWordmarkTween?.kill();
                            preloaderWordmarkTween = gsap.to(
                                preloaderWordmarkSplit.chars,
                                {
                                    yPercent: 110,
                                    duration: 0.2,
                                    stagger: 0.012,
                                    ease: "osmo-ease",
                                },
                            );
                        },
                        [],
                        revealAt + 0.4,
                    )
                    .to(
                        preloaderPanelEl,
                        {
                            width: "100vw",
                            duration: 0.4,
                            ease: "preloader-ease",
                        },
                        revealAt,
                    )
                    .to(
                        preloaderBackdropEl,
                        {
                            "--window-width": "100vw",
                            duration: 0.4,
                            ease: "preloader-ease",
                        },
                        revealAt,
                    )
                    .to(
                        preloaderPanelEl,
                        {
                            height: viewportHeight,
                            duration: 0.4,
                            ease: "preloader-ease",
                        },
                        revealAt + 0.4,
                    )
                    .to(
                        preloaderBackdropEl,
                        {
                            "--window-height": viewportHeight,
                            duration: 0.4,
                            ease: "preloader-ease",
                        },
                        revealAt + 0.4,
                    )
                    .to(
                        preloaderPanelEl,
                        {
                            backgroundColor: "transparent",
                            duration: 0.01,
                        },
                        revealAt,
                    )
                    .timeScale(0.5);
            }
        } else {
            startInitialReveals();
        }

        const lenis = new Lenis();

        lenis.on("scroll", ScrollTrigger.update);

        const updateLenis = (time: number) => {
            lenis.raf(time * 1000);
        };

        gsap.ticker.add(updateLenis);
        gsap.ticker.lagSmoothing(0);

        let footerSplit: SplitText | undefined;
        let footerTrigger: ScrollTrigger | undefined;
        let footerTween: gsap.core.Tween | undefined;

        if (footerWordmarkEl && shellEl) {
            footerSplit = SplitText.create(footerWordmarkEl, {
                type: "chars",
                mask: "lines",
                charsClass: "letter",
            });

            gsap.set(footerSplit.chars, { yPercent: 110 });

            footerTrigger = ScrollTrigger.create({
                trigger: shellEl,
                start: "bottom bottom",
                onEnter: () => {
                    footerTween?.kill();
                    if (!footerSplit) return;
                    footerTween = gsap.fromTo(
                        footerSplit.chars,
                        { yPercent: 110 },
                        {
                            yPercent: 0,
                            duration: 0.7,
                            stagger: 0.025,
                            ease: "osmo-ease",
                        },
                    );
                },
                onLeaveBack: () => {
                    footerTween?.kill();
                    if (!footerSplit) return;
                    gsap.set(footerSplit.chars, { yPercent: 110 });
                },
            });
        }

        return () => {
            preloaderTimeline?.kill();
            preloaderWordmarkTween?.kill();
            preloaderWordmarkSplit?.revert();
            footerTrigger?.kill();
            footerTween?.kill();
            footerSplit?.revert();
            cleanupNavReveal();
            gsap.ticker.remove(updateLenis);
            lenis.destroy();
        };
    });
</script>

<svelte:head>
    <link rel="icon" href={favicon} />
    <noscript>
        <style>
            .preloader {
                display: none !important;
            }
        </style>
    </noscript>
</svelte:head>

<svg class="grain" aria-hidden="true" width="100%" height="100%">
    <filter id="grain-filter">
        <feTurbulence
            type="fractalNoise"
            baseFrequency="0.8"
            numOctaves="4"
            stitchTiles="stitch"
        />
    </filter>
    <rect width="100%" height="100%" filter="url(#grain-filter)" />
</svg>

<div
    class="preloader page-grid"
    bind:this={preloaderEl}
    aria-hidden="true"
>
    <div class="preloader-backdrop" bind:this={preloaderBackdropEl}></div>
    <div class="preloader-content">
        <p class="preloader-wordmark" bind:this={preloaderWordmarkEl}>
            MWANDA.DEV
        </p>
    </div>
    <div class="preloader-panel" bind:this={preloaderPanelEl}>
        <p class="preloader-counter" bind:this={preloaderCounterEl}>0%</p>
    </div>
</div>

<div class="page-shell" bind:this={shellEl} inert={isPreloading}>
    <header class="site-nav page-grid" bind:this={navEl}>
        <div class="site-nav-inner">
            <a href="/" class="site-brand">
                <span data-split="letters" data-split-immediate>MWANDA.DEV</span
                >
            </a>
            <nav class="site-links" aria-label="Primary">
                <a
                    href="/"
                    aria-current={page.url.pathname === "/"
                        ? "page"
                        : undefined}
                >
                    <span
                        data-split="letters"
                        data-split-immediate
                        data-split-delay="0.06">Index</span
                    >
                </a>
                <a
                    href="/contact"
                    aria-current={page.url.pathname === "/contact"
                        ? "page"
                        : undefined}
                >
                    <span
                        data-split="letters"
                        data-split-immediate
                        data-split-delay="0.1">Work &amp; Contact</span
                    >
                </a>
            </nav>
        </div>
    </header>

    <main>
        {@render children()}
    </main>
</div>

<footer class="site-footer-reveal page-grid" inert={isPreloading}>
    <div class="site-footer-inner">
        <div class="footer-meta">
            <p class="footer-left">Mwanda.dev</p>
            <p class="footer-right">Lusaka, Zambia — Remote &amp; local</p>
        </div>
        <p
            class="footer-wordmark"
            aria-hidden="true"
            bind:this={footerWordmarkEl}
        >
            MWANDA.DEV
        </p>
    </div>
</footer>
