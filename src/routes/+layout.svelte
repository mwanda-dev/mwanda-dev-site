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
    import { initGpuText } from "#lib/gpu-text/init.ts";
    import { getPageMeta } from "#lib/siteMeta.ts";
    import {
        initMaskedTextRevealAfterPreloader,
        PRELOADER_REVEAL_EVENT,
    } from "#lib/animations/splitReveal.ts";
    import type { LayoutProps } from "./$types";

    type ClockCharacter = {
        value: string;
        previous: string;
        changed: boolean;
    };

    const lusakaTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Africa/Lusaka",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    });

    let { children }: LayoutProps = $props();
    let meta = $derived(getPageMeta(page.url.pathname, page.url.origin));
    let isPreloading = $state(false);
    let clockTime = $state("--:--:--");
    let isNightTime = $state(false);
    let clockCharacters = $state<ClockCharacter[]>(
        Array.from("--:--:--", (value) => ({
            value,
            previous: value,
            changed: false,
        })),
    );
    let navEl: HTMLElement | undefined;
    let shellEl: HTMLElement | undefined;
    let footerWordmarkEl: HTMLElement | undefined;
    let preloaderEl: HTMLElement | undefined;
    let preloaderBackdropEl: HTMLElement | undefined;
    let preloaderPanelEl: HTMLElement | undefined;
    let preloaderCounterEl: HTMLElement | undefined;
    let gpuTextCanvasEl: HTMLCanvasElement | undefined;

    onMount(() => {
        let clockTimer: number | undefined;
        let clockAnimationFrame = 0;
        const reduceClockMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)",
        );
        const updateClock = () => {
            const now = new Date();
            const nextTime = lusakaTime.format(now);
            const timeParts = lusakaTime.formatToParts(now);
            const hour = Number(
                timeParts.find((part) => part.type === "hour")?.value,
            );
            const minute = Number(
                timeParts.find((part) => part.type === "minute")?.value,
            );
            const minutesSinceMidnight = hour * 60 + minute;
            isNightTime =
                minutesSinceMidnight >= 22 * 60 + 30 ||
                minutesSinceMidnight < 6 * 60;
            const previousCharacters = clockCharacters;
            const hasClockTime = clockTime !== "--:--:--";
            clockCharacters = Array.from(nextTime, (value, index) => {
                const previous = previousCharacters[index]?.value ?? value;
                return {
                    value,
                    previous,
                    changed: hasClockTime && value !== previous && value !== ":",
                };
            });
            clockTime = nextTime;

            if (
                !reduceClockMotion.matches &&
                clockCharacters.some((character) => character.changed)
            ) {
                const animationEndsAt = performance.now() + 500;
                const syncGpuClock = () => {
                    document.dispatchEvent(new Event("gpu-text-clock-frame"));
                    if (performance.now() < animationEndsAt) {
                        clockAnimationFrame = requestAnimationFrame(syncGpuClock);
                    }
                };
                clockAnimationFrame = requestAnimationFrame(syncGpuClock);
            }

            clockTimer = window.setTimeout(updateClock, 1000 - (Date.now() % 1000));
        };
        updateClock();

        gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
        if (!CustomEase.get("osmo-ease")) {
            CustomEase.create("osmo-ease", "0.625, 0.05, 0, 1");
        }
        if (!CustomEase.get("preloader-ease")) {
            CustomEase.create("preloader-ease", "0.85, 0, 0.15, 1");
        }

        let preloaderTimeline: gsap.core.Timeline | undefined;
        let footerSplit: SplitText | undefined;
        let footerTrigger: ScrollTrigger | undefined;
        let footerTween: gsap.core.Tween | undefined;
        const cleanupNavReveal = navEl
            ? initMaskedTextRevealAfterPreloader(navEl)
            : () => {};
        const startInitialReveals = () => {
            window.dispatchEvent(new Event(PRELOADER_REVEAL_EVENT));
        };
        let cleanupGpuText = () => {};
        let gpuTextDisposed = false;

        if (gpuTextCanvasEl) {
            const scheduleGpuFrame = (render: (time: number) => void) => {
                const tick = (time: number) => render(time * 1000);
                gsap.ticker.add(tick);
                return () => gsap.ticker.remove(tick);
            };
            void initGpuText(gpuTextCanvasEl, scheduleGpuFrame).then(
                (cleanup) => {
                    if (gpuTextDisposed) cleanup();
                    else cleanupGpuText = cleanup;
                },
            );
        }

        if (
            preloaderEl &&
            preloaderBackdropEl &&
            preloaderPanelEl &&
            preloaderCounterEl
        ) {
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
                gsap.set(preloaderEl, { display: "none" });
                startInitialReveals();
            } else {
                isPreloading = true;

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
                    .call(startInitialReveals, [], headerRevealAt)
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
            if (clockTimer !== undefined) window.clearTimeout(clockTimer);
            cancelAnimationFrame(clockAnimationFrame);
            gpuTextDisposed = true;
            cleanupGpuText();
            preloaderTimeline?.kill();
            footerTrigger?.kill();
            footerTween?.kill();
            footerSplit?.revert();
            cleanupNavReveal();
            gsap.ticker.remove(updateLenis);
            lenis.destroy();
        };
    });
</script>

{#snippet clockReadout(location: string, className: string)}
    <span
        class={`live-clock ${className}`}
        class:clock-night={isNightTime}
        data-gpu-text-ignore
        aria-label={`Time in Lusaka, Zambia: ${clockTime}`}
    >
        {#if location}<span class="clock-location">{location}</span>{/if}
        <span class="clock-time" aria-hidden="true">
            {#each clockCharacters as character, index (index)}
                {#if character.value === ":"}
                    <span class="clock-separator">{character.value}</span>
                {:else}
                    <span class="clock-digit">
                        {#key character.value}
                            {#if character.changed}
                                <span class="clock-roll clock-roll-old">{character.previous}</span>
                                <span class="clock-roll clock-roll-new">{character.value}</span>
                            {:else}
                                <span class="clock-roll">{character.value}</span>
                            {/if}
                        {/key}
                    </span>
                {/if}
            {/each}
        </span>
    </span>
{/snippet}

<svelte:head>
    <title>{meta.title}</title>
    <meta name="description" content={meta.description} />
    <link rel="canonical" href={meta.url} />
    <meta property="og:type" content={meta.type} />
    <meta property="og:site_name" content={meta.siteName} />
    <meta property="og:title" content={meta.title} />
    <meta property="og:description" content={meta.description} />
    <meta property="og:url" content={meta.url} />
    <meta property="og:locale" content={meta.locale} />
    <meta property="og:image" content={meta.image} />
    <meta property="og:image:width" content={String(meta.imageWidth)} />
    <meta property="og:image:height" content={String(meta.imageHeight)} />
    <meta property="og:image:alt" content={meta.imageAlt} />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content={meta.title} />
    <meta name="twitter:description" content={meta.description} />
    <meta name="twitter:image" content={meta.image} />
    <meta name="twitter:image:alt" content={meta.imageAlt} />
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

<div class="preloader page-grid" bind:this={preloaderEl} aria-hidden="true">
    <div class="preloader-backdrop" bind:this={preloaderBackdropEl}></div>
    <div class="preloader-content">
        <p class="preloader-wordmark">MWANDA.DEV</p>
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
            {@render clockReadout("LUSAKA", "live-clock-nav")}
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
            <p class="footer-right">
                Lusaka, Zambia — Remote &amp; local
                {@render clockReadout("", "live-clock-footer")}
            </p>
            <nav class="footer-socials" aria-label="Social media">
                <a
                    href="https://wa.me/260771327426"
                    target="_blank"
                    rel="noopener noreferrer">WhatsApp</a
                >
                <a
                    href="https://www.instagram.com/mwanda.dev"
                    target="_blank"
                    rel="noopener noreferrer">Instagram</a
                >
                <a
                    href="https://www.linkedin.com/in/mwanda-chipongo"
                    target="_blank"
                    rel="noopener noreferrer">LinkedIn</a
                >
                <a
                    href="https://github.com/mwanda-dev"
                    target="_blank"
                    rel="noopener noreferrer">GitHub</a
                >
            </nav>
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
<canvas class="gpu-text-layer" bind:this={gpuTextCanvasEl} aria-hidden="true"
></canvas>
